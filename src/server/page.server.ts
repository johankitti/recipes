import type { HTMLElement } from "node-html-parser";
import { parse } from "node-html-parser";

export class ImportError extends Error {
  /** True when the site answered but refused us (bot protection, paywall…). */
  readonly blocked: boolean;

  constructor(message: string, options?: ErrorOptions & { blocked?: boolean }) {
    super(message, options);
    this.blocked = options?.blocked ?? false;
  }
}

const MAX_HTML_CHARS = 3_000_000;
const MAX_TEXT_CHARS = 60_000;
const MAX_IMAGE_CANDIDATES = 12;

// Cheap SSRF guard: refuse obvious local / private-network hosts.
const BLOCKED_HOST =
  /^(?:localhost|0\.|127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|\[?::1\]?$|\[?f[cd][0-9a-f]{2}:)/iu;
const SKIPPED_IMAGE = /\.(?:svg|gif)(?:\?|$)/iu;
const HORIZONTAL_SPACE = /[ \t]+/gu;
const EXTRA_NEWLINES = /\n{3,}/gu;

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

export async function fetchPage(url: URL): Promise<PageData> {
  if (BLOCKED_HOST.test(url.hostname)) {
    throw new ImportError("That address isn't allowed.");
  }

  let res: Response;
  try {
    res = await fetch(url, {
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

  const html = (await res.text()).slice(0, MAX_HTML_CHARS);
  const finalUrl = new URL(res.url || url.href);
  const root = parse(html);

  const jsonLdRecipe = findJsonLdRecipe(root);
  // Collect images before stripping noise, since we remove lots of markup.
  const imageCandidates = collectImages(root, jsonLdRecipe, finalUrl);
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
        out.add(new URL(src, base).href);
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
  for (const el of root.querySelectorAll(NOISE_SELECTORS)) {
    el.remove();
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
