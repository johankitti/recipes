import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { importRecipeFromSource } from "./import-recipe.server";

const importInput = z.union([
  z.object({ url: z.url({ protocol: /^https?$/u }) }),
  z.object({ text: z.string().trim().min(40).max(100_000) }),
]);

export const importRecipe = createServerFn({ method: "POST" })
  .validator(importInput)
  .handler(({ data }) => importRecipeFromSource(data));
