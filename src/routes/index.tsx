import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import type { FormEvent } from "react";
import { useState } from "react";
import { formatMinutes, hideBrokenImage } from "#/lib/format";
import type { Recipe } from "#/lib/recipe";
import { findRecipeBySource, saveRecipe, useRecipes } from "#/lib/storage";
import { importRecipe } from "#/server/recipes.functions";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return (
    <div className="space-y-12">
      <ImportForm />
      <RecipeList />
    </div>
  );
}

const LOADING_MESSAGES = [
  "Fetching the page…",
  "Skipping the life story…",
  "Ignoring the ads…",
  "Tidying up the ingredients…",
];

function ImportForm() {
  const navigate = useNavigate();
  const runImport = useServerFn(importRecipe);
  const [mode, setMode] = useState<"url" | "text">("url");
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const input = value.trim();
    if (!input) {
      return;
    }

    if (mode === "url") {
      const existing = findRecipeBySource(input);
      if (existing) {
        await navigate({ to: "/recipe/$id", params: { id: existing.id } });
        return;
      }
    }

    setPending(true);
    setError(null);
    const timer = setInterval(() => setTick((t) => t + 1), 2500);
    try {
      const result = await runImport({
        data: mode === "url" ? { url: input } : { text: input },
      });
      if (result.ok) {
        const saved = saveRecipe(result.recipe);
        await navigate({ to: "/recipe/$id", params: { id: saved.id } });
      } else {
        setError(result.error);
      }
    } catch {
      setError(
        mode === "url"
          ? "That doesn't look like a valid link."
          : "Paste a bit more of the recipe text."
      );
    } finally {
      clearInterval(timer);
      setPending(false);
      setTick(0);
    }
  };

  return (
    <section className="mx-auto max-w-2xl pt-6 text-center sm:pt-12">
      <h1 className="font-serif text-3xl tracking-tight sm:text-4xl">
        Just the recipe.
      </h1>
      <p className="text-muted mt-2">
        Paste a link and get the ingredients and steps without the ads and
        stories.
      </p>

      <form className="mt-8 text-left" onSubmit={onSubmit}>
        {mode === "url" ? (
          <div className="flex gap-2">
            <input
              aria-label="Recipe link"
              autoComplete="off"
              className="border-line focus:border-accent min-w-0 flex-1 rounded-xl border bg-white px-4 py-3 shadow-sm outline-none"
              disabled={pending}
              inputMode="url"
              onChange={(e) => setValue(e.target.value)}
              placeholder="https://…"
              type="url"
              value={value}
            />
            <SubmitButton pending={pending} />
          </div>
        ) : (
          <div className="space-y-2">
            <textarea
              aria-label="Recipe text"
              className="border-line focus:border-accent h-48 w-full rounded-xl border bg-white px-4 py-3 shadow-sm outline-none"
              disabled={pending}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Paste the whole recipe here…"
              value={value}
            />
            <div className="flex justify-end">
              <SubmitButton pending={pending} />
            </div>
          </div>
        )}

        <div className="mt-3 flex min-h-6 items-center justify-between gap-4 text-sm">
          <p
            aria-live="polite"
            className={error ? "text-accent" : "text-muted"}
          >
            {pending
              ? LOADING_MESSAGES[Math.min(tick, LOADING_MESSAGES.length - 1)]
              : (error ?? "")}
          </p>
          <button
            className="text-muted hover:text-ink shrink-0 underline-offset-4 hover:underline"
            disabled={pending}
            onClick={() => {
              setMode(mode === "url" ? "text" : "url");
              setValue("");
              setError(null);
            }}
            type="button"
          >
            {mode === "url" ? "Paste text instead" : "Use a link instead"}
          </button>
        </div>
      </form>
    </section>
  );
}

function SubmitButton({ pending }: { pending: boolean }) {
  return (
    <button
      className="bg-ink text-paper rounded-xl px-5 py-3 font-medium transition-opacity disabled:opacity-60"
      disabled={pending}
      type="submit"
    >
      {pending ? "Reading…" : "Save"}
    </button>
  );
}

function RecipeList() {
  const recipes = useRecipes();
  const [query, setQuery] = useState("");

  if (recipes.length === 0) {
    return null;
  }

  const q = query.trim().toLowerCase();
  const visible = q
    ? recipes.filter((r) =>
        [r.title, r.sourceName ?? ""].some((s) => s.toLowerCase().includes(q))
      )
    : recipes;

  return (
    <section>
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="font-serif text-xl">Saved</h2>
        {recipes.length > 5 && (
          <input
            aria-label="Search recipes"
            className="border-line focus:border-accent w-48 rounded-lg border bg-white px-3 py-1.5 text-sm outline-none"
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search…"
            type="search"
            value={query}
          />
        )}
      </div>
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {visible.map((recipe) => (
          <li key={recipe.id}>
            <RecipeCard recipe={recipe} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function RecipeCard({ recipe }: { recipe: Recipe }) {
  const [image] = recipe.images;
  const minutes =
    recipe.totalMinutes ??
    ((recipe.prepMinutes ?? 0) + (recipe.cookMinutes ?? 0) || null);
  return (
    <Link className="group block" params={{ id: recipe.id }} to="/recipe/$id">
      <div className="bg-accent-soft aspect-4/3 overflow-hidden rounded-xl">
        {image ? (
          <img
            alt=""
            className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            height={300}
            loading="lazy"
            onError={hideBrokenImage}
            referrerPolicy="no-referrer"
            src={image}
            width={400}
          />
        ) : (
          <div className="text-accent/40 flex size-full items-center justify-center font-serif text-4xl">
            {recipe.title.charAt(0)}
          </div>
        )}
      </div>
      <h3 className="mt-2 line-clamp-2 leading-snug font-medium">
        {recipe.title}
      </h3>
      <p className="text-muted text-sm">
        {[recipe.sourceName, minutes ? formatMinutes(minutes) : null]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </Link>
  );
}
