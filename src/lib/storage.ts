import { useSyncExternalStore } from "react";
import { z } from "zod";
import type { ImportedRecipe, Recipe } from "./recipe";
import { recipeSchema } from "./recipe";
import type { UnitSystem } from "./units";

/**
 * Tiny localStorage-backed store usable from React via useSyncExternalStore.
 * Snapshots are cached by their raw string so React sees stable references.
 */
function createLocalStore<T>(key: string, schema: z.ZodType<T>, fallback: T) {
  const listeners = new Set<() => void>();
  let cachedRaw: string | null | undefined;
  let cachedValue: T = fallback;

  const read = (): T => {
    const raw = localStorage.getItem(key);
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      try {
        const parsed = schema.safeParse(raw ? JSON.parse(raw) : fallback);
        cachedValue = parsed.success ? parsed.data : fallback;
      } catch {
        cachedValue = fallback;
      }
    }
    return cachedValue;
  };

  const write = (value: T) => {
    localStorage.setItem(key, JSON.stringify(value));
    for (const listener of listeners) {
      listener();
    }
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    // Keep other tabs in sync.
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) {
        listener();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  };

  const use = () => useSyncExternalStore(subscribe, read, () => fallback);

  return { read, write, use };
}

// ---------------------------------------------------------------------------
// Recipes
// ---------------------------------------------------------------------------

// Parse items one by one so a single corrupt entry can't wipe the list.
const recipeListSchema = z.array(z.unknown()).transform((items) =>
  items.flatMap((item) => {
    const parsed = recipeSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  })
) as unknown as z.ZodType<Recipe[]>;

const EMPTY: Recipe[] = [];
const recipesStore = createLocalStore("recipes:v1", recipeListSchema, EMPTY);

export const useRecipes = recipesStore.use;

export function findRecipeBySource(sourceUrl: string): Recipe | undefined {
  return recipesStore.read().find((r) => r.sourceUrl === sourceUrl);
}

export function saveRecipe(imported: ImportedRecipe): Recipe {
  const recipe: Recipe = {
    ...imported,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  recipesStore.write([recipe, ...recipesStore.read()]);
  return recipe;
}

export function deleteRecipe(id: string) {
  recipesStore.write(recipesStore.read().filter((r) => r.id !== id));
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const settingsSchema = z.object({
  units: z.enum(["original", "swedish"]).catch("original"),
  dryInGrams: z.boolean().catch(true),
});

export type Settings = z.infer<typeof settingsSchema> & { units: UnitSystem };

const DEFAULT_SETTINGS: Settings = { units: "original", dryInGrams: true };
const settingsStore = createLocalStore(
  "recipes:settings",
  settingsSchema,
  DEFAULT_SETTINGS
);

export const useSettings = settingsStore.use;

export function updateSettings(patch: Partial<Settings>) {
  settingsStore.write({ ...settingsStore.read(), ...patch });
}

// ---------------------------------------------------------------------------

const noopSubscribe = () => () => undefined;

/** False during SSR and hydration, true afterwards. */
export function useHydrated() {
  return useSyncExternalStore<boolean>(
    noopSubscribe,
    () => true,
    () => false
  );
}
