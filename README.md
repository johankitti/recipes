# Recipes

Paste a recipe link and get only the recipe: ingredients, steps and one or two photos, without ads or life stories.

- **Import**: the server fetches the page and reads the `schema.org/Recipe` JSON-LD most sites embed (falling back to cleaned page text). Claude (`claude-opus-5-5`, structured output) turns it into a strict format: `{ quantity, quantityMax, unit, name, note }` per ingredient.
- **Blocked sites**: if a site refuses the server's request, Claude reads it with Anthropic's `web_fetch` tool instead. As a last resort, use **Paste text instead**.
- **Scaling & units**: done client-side and instantly from the structured data. "Svenska mått" converts cups/oz/°F/inches to dl, msk, tsk, krm, g and °C. Butter, cheese and chocolate always go to grams; flour and sugar can be shown in dl or grams.
- **Storage**: `localStorage` in the browser (key `recipes:v1`). No database, so recipes stay on one device.
- **Limits**: 10 import attempts per visitor per clock hour, and `DAILY_IMPORT_LIMIT` (default 100) AI imports for everyone per 24 hours. Counts live in memory, so they reset on restart and aren't shared between instances. Behind reverse proxies, set `TRUSTED_PROXY_COUNT` to how many there are. If the host provides no visitor IP, only the daily limit applies.

## Setup

```sh
pnpm install
cp .env.example .env   # add your ANTHROPIC_API_KEY
pnpm dev
```

## Scripts

- `pnpm dev`: dev server
- `pnpm build`: production build
- `pnpm check` / `pnpm fix`: Ultracite (Biome) lint + format

## Layout

```
src/lib/recipe.ts                   Zod schema shared by server + client
src/lib/units.ts                    scaling, Swedish conversion, °F/inch in text
src/lib/storage.ts                  localStorage store (useSyncExternalStore)
src/server/page.server.ts           fetch page, find JSON-LD, images, clean text
src/start.ts                        request middleware: CSRF check, body size limit
src/server/public-fetch.server.ts   only connects to public IP addresses
src/server/rate-limit.server.ts     import limits per visitor and per day
src/server/import-recipe.server.ts  Claude extraction (+ web_fetch fallback)
src/server/recipes.functions.ts     createServerFn wrapper
src/routes/index.tsx                import form + saved list
src/routes/recipe.$id.tsx           recipe view
```
