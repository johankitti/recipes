import type { HTMLElement, Node } from "node-html-parser";
import { parse } from "node-html-parser";
import type { Response } from "undici";
import { fetchPublic, PrivateAddressError } from "./public-fetch.server";

export class ImportError extends Error {
  /** True when the site answered but refused us (bot protection, paywall…). */
  readonly blocked: boolean;

  constructor(message: string, options?: ErrorOptions & { blocked?: boolean }) {
    super(message, options);
    this.blocked = options?.blocked ?? false;
  }
}

const MAX_HTML_BYTES = 3_000_000;
// Real recipe pages have a few thousand tags.
const MAX_TAGS = 20_000;
const MAX_TEXT_CHARS = 60_000;
const MAX_LD_CHARS = 60_000;
const MAX_IMAGE_URL_CHARS = 1000;
const MAX_IMAGE_CANDIDATES = 12;

const SKIPPED_IMAGE = /\.(?:svg|gif)(?:\?|$)/iu;
const HORIZONTAL_SPACE = /[ \t]+/gu;
const EXTRA_NEWLINES = /\n{3,}/gu;
const OPENING_TAG = /<[a-z]/giu;

const RECIPE_FIELDS = [
  "name",
  "description",
  "recipeYield",
  "yield",
  "prepTime",
  "cookTime",
  "totalTime",
  "recipeIngredient",
  "ingredients",
  "recipeInstructions",
];

const NOISE_SELECTORS = [
  "script",
  "style",
  "noscript",
  "svg",
  "iframe",
  "form",
  "nav",
  "header",
  "footer",
  "aside",
  "button",
  "[role=navigation]",
  "[role=banner]",
  "[role=complementary]",
  "[class*=advert]",
  "[class*=newsletter]",
  "[class*=comment]",
  "[class*=related]",
  "[class*=share]",
  "[id*=comment]",
].join(",");

export interface PageData {
  finalUrl: URL;
  imageCandidates: string[];
  jsonLdRecipe: Record<string, unknown> | null;
  text: string;
}

/** Keep only the JSON-LD fields extraction needs; comments etc. can be huge. */
const pickRecipeFields = (
  ld: Record<string, unknown>
): Record<string, unknown> =>
  Object.fromEntries(
    RECIPE_FIELDS.filter((field) => field in ld).map((field) => [
      field,
      ld[field],
    ])
  );

/** Cuts the page at the tag limit, since parsing time grows quadratically. */
const limitTags = (html: string): string => {
  let count = 0;
  for (const match of html.matchAll(OPENING_TAG)) {
    count += 1;
    if (count > MAX_TAGS) {
      return html.slice(0, match.index);
    }
  }
  return html;
};

/** Stops downloading at the limit, so a huge page can't fill up memory. */
const readHtml = async (res: Response): Promise<string> => {
  if (!res.body) {
    return "";
  }
  const decoder = new TextDecoder();
  let html = "";
  let bytes = 0;
  for await (const chunk of res.body) {
    bytes += chunk.byteLength;
    html += decoder.decode(chunk, { stream: true });
    if (bytes >= MAX_HTML_BYTES) {
      break;
    }
  }
  return html + decoder.decode();
};

export async function fetchPage(url: URL): Promise<PageData> {
  let res: Response;
  try {
    res = await fetchPublic(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
      headers: {
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
        accept: "text/html,application/xhtml+xml",
        "accept-language": "en-US,en;q=0.9,sv;q=0.8",
      },
    });
  } catch (error) {
    if (error instanceof PrivateAddressError) {
      throw new ImportError("That address isn't allowed.", { cause: error });
    }
    throw new ImportError(
      "Couldn't reach that page. Check the link, or paste the recipe text instead.",
      { cause: error }
    );
  }

  if (!res.ok) {
    throw new ImportError(
      `The site refused the request (HTTP ${res.status}). Try pasting the recipe text instead.`,
      { blocked: true }
    );
  }
  if (!(res.headers.get("content-type") ?? "").includes("html")) {
    throw new ImportError("That link doesn't point to a web page.");
  }

  const html = await readHtml(res);
  const finalUrl = new URL(res.url || url.href);
  const root = parse(limitTags(html));

  const fullRecipe = findJsonLdRecipe(root);
  // Collect images before stripping noise, since we remove lots of markup.
  const imageCandidates = collectImages(root, fullRecipe, finalUrl);
  const recipe = fullRecipe && pickRecipeFields(fullRecipe);
  // Oversized JSON-LD is dropped, and the page text is used instead.
  const jsonLdRecipe =
    JSON.stringify(recipe).length <= MAX_LD_CHARS ? recipe : null;
  const text = extractText(root);

  return { finalUrl, jsonLdRecipe, imageCandidates, text };
}

function findJsonLdRecipe(root: HTMLElement): Record<string, unknown> | null {
  for (const script of root.querySelectorAll(
    'script[type="application/ld+json"]'
  )) {
    try {
      const found = findRecipeNode(JSON.parse(script.rawText));
      if (found) {
        return found;
      }
    } catch {
      // Malformed JSON-LD is common; skip it.
    }
  }
  return null;
}

function findRecipeNode(
  node: unknown,
  depth = 0
): Record<string, unknown> | null {
  if (depth > 6 || !node || typeof node !== "object") {
    return null;
  }
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findRecipeNode(child, depth + 1);
      if (found) {
        return found;
      }
    }
    return null;
  }
  const obj = node as Record<string, unknown>;
  const type = obj["@type"];
  const types = Array.isArray(type) ? type : [type];
  if (types.includes("Recipe")) {
    return obj;
  }
  for (const key of ["@graph", "mainEntity", "itemListElement", "item"]) {
    const found = findRecipeNode(obj[key], depth + 1);
    if (found) {
      return found;
    }
  }
  return null;
}

function collectImages(
  root: HTMLElement,
  recipe: Record<string, unknown> | null,
  base: URL
): string[] {
  const out = new Set<string>();

  const add = (value: unknown): void => {
    if (typeof value === "string") {
      const src = value.trim();
      if (!src || src.startsWith("data:") || SKIPPED_IMAGE.test(src)) {
        return;
      }
      try {
        const { href } = new URL(src, base);
        if (href.length <= MAX_IMAGE_URL_CHARS) {
          out.add(href);
        }
      } catch {
        // ignore unparsable URLs
      }
    } else if (Array.isArray(value)) {
      for (const v of value) {
        add(v);
      }
    } else if (value && typeof value === "object") {
      add((value as Record<string, unknown>).url);
    }
  };

  add(recipe?.image);
  for (const prop of ["og:image", "twitter:image"]) {
    add(
      root
        .querySelector(`meta[property="${prop}"], meta[name="${prop}"]`)
        ?.getAttribute("content")
    );
  }

  const scope =
    root.querySelector("article") ?? root.querySelector("main") ?? root;
  for (const img of scope.querySelectorAll("img").slice(0, 40)) {
    add(
      img.getAttribute("data-lazy-src") ??
        img.getAttribute("data-src") ??
        img.getAttribute("src")
    );
  }

  return [...out].slice(0, MAX_IMAGE_CANDIDATES);
}

function extractText(root: HTMLElement): string {
  // One pass per parent: calling remove() on each element is quadratic.
  const noise = new Set<Node>(root.querySelectorAll(NOISE_SELECTORS));
  for (const parent of new Set([...noise].map((el) => el.parentNode))) {
    if (parent) {
      parent.childNodes = parent.childNodes.filter((node) => !noise.has(node));
    }
  }
  const scope =
    root.querySelector("article") ??
    root.querySelector("main") ??
    root.querySelector("body") ??
    root;
  return scope.structuredText
    .replace(HORIZONTAL_SPACE, " ")
    .replace(EXTRA_NEWLINES, "\n\n")
    .trim()
    .slice(0, MAX_TEXT_CHARS);
}
