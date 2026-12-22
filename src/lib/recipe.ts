import { z } from "zod";

/** Longest recipe text that can be pasted in. */
export const MAX_PASTED_CHARS = 100_000;

/**
 * Canonical units. Claude maps every synonym ("Tbsp", "tablespoons", "T")
 * onto one of these so the client can scale and convert deterministically.
 */
export const UNITS = [
  // US / imperial volume
  "cup",
  "tbsp",
  "tsp",
  "fl_oz",
  "pint",
  "quart",
  "gallon",
  // metric volume
  "ml",
  "cl",
  "dl",
  "l",
  // Swedish spoon measures
  "krm",
  "tsk",
  "msk",
  // weight
  "oz",
  "lb",
  "g",
  "kg",
  // countable
  "stick",
  "pinch",
  "dash",
  "clove",
  "can",
  "package",
  "slice",
  "piece",
  "bunch",
  "sprig",
  "handful",
] as const;

export type Unit = (typeof UNITS)[number];

export const ingredientSchema = z.object({
  quantity: z
    .number()
    .nullable()
    .describe("Amount as a decimal (1 1/2 -> 1.5). Null for 'to taste'."),
  quantityMax: z
    .number()
    .nullable()
    .describe("Upper bound when a range is given (2-3 -> 3), else null."),
  unit: z.enum(UNITS).nullable(),
  name: z
    .string()
    .describe("Ingredient name incl. size words, e.g. 'large eggs'."),
  note: z
    .string()
    .nullable()
    .describe("Preparation or extra info, e.g. 'finely chopped'."),
});

export const extractedRecipeSchema = z.object({
  isRecipe: z.boolean(),
  title: z.string(),
  description: z.string().nullable(),
  servings: z.number().nullable(),
  yieldText: z.string().nullable(),
  prepMinutes: z.number().nullable(),
  cookMinutes: z.number().nullable(),
  totalMinutes: z.number().nullable(),
  ingredientGroups: z.array(
    z.object({
      title: z.string().nullable(),
      ingredients: z.array(ingredientSchema),
    })
  ),
  instructionGroups: z.array(
    z.object({
      title: z.string().nullable(),
      steps: z.array(z.string()),
    })
  ),
  notes: z.array(z.string()),
  imageUrls: z.array(z.string()),
});

export type Ingredient = z.infer<typeof ingredientSchema>;
export type ExtractedRecipe = z.infer<typeof extractedRecipeSchema>;

export const recipeSchema = extractedRecipeSchema
  .omit({ isRecipe: true, imageUrls: true })
  .extend({
    id: z.string(),
    sourceUrl: z.string().nullable(),
    sourceName: z.string().nullable(),
    images: z.array(z.string()),
    createdAt: z.string(),
  });

export type Recipe = z.infer<typeof recipeSchema>;

/** What the server returns; the client adds id + createdAt when saving. */
export type ImportedRecipe = Omit<Recipe, "id" | "createdAt">;
