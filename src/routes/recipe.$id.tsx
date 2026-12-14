import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Segmented } from "#/components/segmented";
import { formatMinutes, hideBrokenImage } from "#/lib/format";
import type { Recipe } from "#/lib/recipe";
import {
  deleteRecipe,
  updateSettings,
  useHydrated,
  useRecipes,
  useSettings,
} from "#/lib/storage";
import type { ConvertOptions } from "#/lib/units";
import { convertText, displayIngredient } from "#/lib/units";

export const Route = createFileRoute("/recipe/$id")({
  component: RecipePage,
});

function RecipePage() {
  const { id } = Route.useParams();
  const hydrated = useHydrated();
  const recipe = useRecipes().find((r) => r.id === id);

  if (!hydrated) {
    return <div className="bg-line/40 h-96 animate-pulse rounded-2xl" />;
  }
  if (!recipe) {
    return (
      <div className="py-24 text-center">
        <p className="text-muted">That recipe isn't saved on this device.</p>
        <Link className="text-accent mt-4 inline-block underline" to="/">
          Back to recipes
        </Link>
      </div>
    );
  }
  // key: reset local state (servings, checkmarks) when switching recipes
  return <RecipeView key={recipe.id} recipe={recipe} />;
}

const MULTIPLIERS = [0.5, 1, 2, 3];

function RecipeView({ recipe }: { recipe: Recipe }) {
  const settings = useSettings();
  const baseServings =
    recipe.servings && recipe.servings > 0 ? recipe.servings : null;
  const [factor, setFactor] = useState(1);
  const options: ConvertOptions = {
    system: settings.units,
    dryInGrams: settings.dryInGrams,
  };

  const servings = baseServings === null ? null : baseServings * factor;
  const setServings = (next: number) => {
    if (baseServings !== null && next >= 1) {
      setFactor(next / baseServings);
    }
  };

  return (
    <article>
      <RecipeHeader recipe={recipe} />

      <div className="border-line bg-paper/95 sticky top-0 z-10 -mx-5 mt-8 flex flex-wrap items-center gap-3 border-y px-5 py-3 backdrop-blur">
        {servings === null ? (
          <span className="text-muted text-sm">Scale</span>
        ) : (
          <div className="flex items-center gap-2">
            <StepButton
              disabled={servings <= 1}
              label="Fewer servings"
              onClick={() => setServings(Math.ceil(servings) - 1)}
            >
              −
            </StepButton>
            <span className="min-w-24 text-center text-sm tabular-nums">
              {Number.isInteger(servings) ? servings : servings.toFixed(1)}{" "}
              {servings === 1 ? "serving" : "servings"}
            </span>
            <StepButton
              label="More servings"
              onClick={() => setServings(Math.floor(servings) + 1)}
            >
              +
            </StepButton>
          </div>
        )}
        <div className="flex gap-1">
          {MULTIPLIERS.map((m) => (
            <button
              aria-pressed={factor === m}
              className={`rounded-full px-2.5 py-1 text-sm tabular-nums transition-colors ${
                factor === m
                  ? "bg-accent text-white"
                  : "bg-accent-soft text-accent hover:bg-accent/20"
              }`}
              key={m}
              onClick={() => setFactor(m)}
              type="button"
            >
              {m === 0.5 ? "½" : String(m)}×
            </button>
          ))}
        </div>
        {settings.units === "swedish" && (
          <div className="ml-auto">
            <Segmented
              label="Dry ingredients"
              onChange={(v) => updateSettings({ dryInGrams: v === "g" })}
              options={[
                { value: "dl", label: "Mjöl i dl" },
                { value: "g", label: "i gram" },
              ]}
              value={settings.dryInGrams ? "g" : "dl"}
            />
          </div>
        )}
      </div>

      <div className="mt-8 grid gap-10 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Ingredients factor={factor} options={options} recipe={recipe} />
        <Instructions recipe={recipe} system={settings.units} />
      </div>

      {recipe.notes.length > 0 && (
        <section className="bg-accent-soft/60 mt-12 rounded-2xl p-6">
          <h2 className="font-serif text-xl">Notes</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed">
            {recipe.notes.map((note) => (
              <li key={note}>{convertText(note, settings.units)}</li>
            ))}
          </ul>
        </section>
      )}

      <Footer recipe={recipe} />
    </article>
  );
}

function RecipeHeader({ recipe }: { recipe: Recipe }) {
  const meta = [
    recipe.prepMinutes ? `Prep ${formatMinutes(recipe.prepMinutes)}` : null,
    recipe.cookMinutes ? `Cook ${formatMinutes(recipe.cookMinutes)}` : null,
    recipe.totalMinutes ? `Total ${formatMinutes(recipe.totalMinutes)}` : null,
    recipe.yieldText,
  ].filter(Boolean);

  return (
    <header>
      {recipe.images.length > 0 && (
        <div
          className={`grid gap-2 ${recipe.images.length > 1 ? "sm:grid-cols-[2fr_1fr]" : ""}`}
        >
          {recipe.images.map((src, i) => (
            <img
              alt={i === 0 ? recipe.title : ""}
              className={`w-full rounded-2xl object-cover ${
                i === 0
                  ? "aspect-16/10"
                  : "hidden aspect-16/10 sm:block sm:aspect-auto sm:h-full"
              }`}
              height={500}
              key={src}
              onError={hideBrokenImage}
              referrerPolicy="no-referrer"
              src={src}
              width={800}
            />
          ))}
        </div>
      )}
      <h1 className="mt-6 font-serif text-3xl leading-tight tracking-tight text-balance sm:text-4xl">
        {recipe.title}
      </h1>
      {Boolean(recipe.description) && (
        <p className="text-muted mt-3 max-w-2xl leading-relaxed">
          {recipe.description}
        </p>
      )}
      {meta.length > 0 && (
        <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {meta.map((m) => (
            <span key={m}>{m}</span>
          ))}
        </p>
      )}
    </header>
  );
}

function Ingredients({
  recipe,
  factor,
  options,
}: {
  recipe: Recipe;
  factor: number;
  options: ConvertOptions;
}) {
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const toggle = (key: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });

  return (
    <section className="md:sticky md:top-20 md:self-start">
      <h2 className="font-serif text-2xl">Ingredients</h2>
      {recipe.ingredientGroups.map((group, g) => (
        <div className="mt-5" key={group.title ?? g}>
          {Boolean(group.title) && (
            <h3 className="text-muted mb-2 text-sm font-medium tracking-wide uppercase">
              {group.title}
            </h3>
          )}
          <ul className="divide-line divide-y">
            {group.ingredients.map((ingredient, i) => {
              const key = `${g}-${i}`;
              const done = checked.has(key);
              const amount = displayIngredient(ingredient, factor, options);
              return (
                <li key={key}>
                  <label className="flex cursor-pointer items-baseline gap-3 py-2.5">
                    <input
                      checked={done}
                      className="accent-accent translate-y-0.5"
                      onChange={() => toggle(key)}
                      type="checkbox"
                    />
                    <span
                      className={`leading-snug transition-opacity ${done ? "line-through opacity-40" : ""}`}
                    >
                      {Boolean(amount.quantity || amount.unit) && (
                        <span className="font-semibold tabular-nums">
                          {[amount.quantity, amount.unit]
                            .filter(Boolean)
                            .join(" ")}{" "}
                        </span>
                      )}
                      {ingredient.name}
                      {Boolean(ingredient.note) && (
                        <span className="text-muted">, {ingredient.note}</span>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

function Instructions({
  recipe,
  system,
}: {
  recipe: Recipe;
  system: ConvertOptions["system"];
}) {
  const [active, setActive] = useState<string | null>(null);
  let number = 0;

  return (
    <section>
      <h2 className="font-serif text-2xl">Steps</h2>
      {recipe.instructionGroups.map((group, g) => (
        <div className="mt-5" key={group.title ?? g}>
          {Boolean(group.title) && (
            <h3 className="text-muted mb-2 text-sm font-medium tracking-wide uppercase">
              {group.title}
            </h3>
          )}
          <ol className="space-y-2">
            {group.steps.map((step, i) => {
              number += 1;
              const key = `${g}-${i}`;
              const isActive = active === key;
              return (
                <li key={key}>
                  <button
                    className={`flex w-full gap-4 rounded-xl p-3 text-left leading-relaxed transition-colors ${
                      isActive ? "bg-accent-soft" : "hover:bg-line/40"
                    }`}
                    onClick={() => setActive(isActive ? null : key)}
                    type="button"
                  >
                    <span
                      className={`flex size-7 shrink-0 items-center justify-center rounded-full text-sm tabular-nums ${
                        isActive ? "bg-accent text-white" : "bg-line text-ink"
                      }`}
                    >
                      {number}
                    </span>
                    <span className="pt-0.5">{convertText(step, system)}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </section>
  );
}

function Footer({ recipe }: { recipe: Recipe }) {
  const navigate = useNavigate();
  return (
    <footer className="border-line mt-16 flex flex-wrap items-center justify-between gap-4 border-t pt-6 text-sm">
      <div className="flex items-center gap-4">
        {Boolean(recipe.sourceUrl) && (
          <a
            className="text-muted hover:text-ink underline-offset-4 hover:underline"
            href={recipe.sourceUrl ?? undefined}
            rel="noopener noreferrer"
            target="_blank"
          >
            Original on {recipe.sourceName}
          </a>
        )}
        <WakeLockToggle />
      </div>
      <button
        className="text-muted hover:text-accent"
        onClick={async () => {
          // biome-ignore lint/suspicious/noAlert: a native confirm is enough here
          if (window.confirm(`Delete "${recipe.title}"?`)) {
            deleteRecipe(recipe.id);
            await navigate({ to: "/" });
          }
        }}
        type="button"
      >
        Delete recipe
      </button>
    </footer>
  );
}

/** Keeps the screen on while cooking (where the browser supports it). */
function WakeLockToggle() {
  const [enabled, setEnabled] = useState(false);
  const supported = typeof navigator !== "undefined" && "wakeLock" in navigator;

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let lock: WakeLockSentinel | null = null;
    const acquire = async () => {
      try {
        lock = await navigator.wakeLock.request("screen");
      } catch {
        setEnabled(false);
      }
    };
    // The lock is dropped when the tab is hidden; re-acquire on return.
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        acquire();
      }
    };
    acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      lock?.release();
    };
  }, [enabled]);

  if (!supported) {
    return null;
  }
  return (
    <label className="text-muted flex cursor-pointer items-center gap-2">
      <input
        checked={enabled}
        className="accent-accent"
        onChange={(e) => setEnabled(e.target.checked)}
        type="checkbox"
      />
      Keep screen on
    </label>
  );
}

function StepButton({
  children,
  label,
  disabled,
  onClick,
}: {
  children: string;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      aria-label={label}
      className="border-line flex size-8 items-center justify-center rounded-full border bg-white text-lg leading-none disabled:opacity-40"
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}
