import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { MAX_PASTED_CHARS } from "#/lib/recipe";
import { importRecipeFromSource } from "./import-recipe.server";

const importInput = z.union([
  z.object({ url: z.url({ protocol: /^https?$/u }).max(2048) }),
  z.object({ text: z.string().trim().min(40).max(MAX_PASTED_CHARS) }),
]);

export const importRecipe = createServerFn({ method: "POST" })
  .validator(importInput)
  .handler(({ data }) => importRecipeFromSource(data));
