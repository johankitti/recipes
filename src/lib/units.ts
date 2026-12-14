import type { Ingredient, Unit } from "./recipe";

export type UnitSystem = "original" | "swedish";

export interface ConvertOptions {
  /** Express dry baking goods (flour, sugar…) in grams instead of dl. */
  dryInGrams: boolean;
  system: UnitSystem;
}

export interface DisplayAmount {
  /** e.g. "1 ½", "2–3", "250" — empty when there's no quantity. */
  quantity: string;
  unit: string;
}

// ---------------------------------------------------------------------------
// Base factors
// ---------------------------------------------------------------------------

const ML_PER_UNIT: Partial<Record<Unit, number>> = {
  cup: 236.59,
  tbsp: 14.79,
  tsp: 4.93,
  fl_oz: 29.57,
  pint: 473.18,
  quart: 946.35,
  gallon: 3785.41,
  ml: 1,
  cl: 10,
  dl: 100,
  l: 1000,
  krm: 1,
  tsk: 5,
  msk: 15,
};

const G_PER_UNIT: Partial<Record<Unit, number>> = {
  oz: 28.35,
  lb: 453.59,
  g: 1,
  kg: 1000,
};

const SWEDISH_NATIVE = new Set<Unit>(["krm", "tsk", "msk", "dl"]);

/**
 * Grams per millilitre for ingredients that are more natural to weigh.
 * Order matters: the first match wins ("brown sugar" before "sugar").
 * `always` = convert to grams even when dryInGrams is off (Swedish recipes
 * always weigh butter, cheese and chocolate).
 */
const DENSITIES: { match: RegExp; gPerMl: number; always: boolean }[] = [
  {
    match: /\b(?:butter|smör)\b(?!\s*milk)/iu,
    gPerMl: 0.95,
    always: true,
  },
  {
    match: /\b(?:cheese|parmesan|cheddar|mozzarella|ost)\b/iu,
    gPerMl: 0.42,
    always: true,
  },
  {
    match: /\b(?:chocolate|choklad)\b/iu,
    gPerMl: 0.72,
    always: true,
  },
  {
    match: /\b(?:almond|nut|coconut)\s+flour\b|mandelmjöl/iu,
    gPerMl: 0.4,
    always: false,
  },
  {
    match: /\b(?:cornstarch|corn\s*starch|potatismjöl|maizena)\b/iu,
    gPerMl: 0.54,
    always: false,
  },
  {
    match: /\bflour\b|vetemjöl|mjöl\b/iu,
    gPerMl: 0.53,
    always: false,
  },
  {
    match: /\b(?:powdered|icing|confectioners'?)\s+sugar\b|florsocker/iu,
    gPerMl: 0.5,
    always: false,
  },
  {
    match: /\bbrown\s+sugar\b|farinsocker|muscovado/iu,
    gPerMl: 0.9,
    always: false,
  },
  { match: /\bsugar\b|socker/iu, gPerMl: 0.85, always: false },
  { match: /\bcocoa\b|kakao/iu, gPerMl: 0.42, always: false },
  {
    match: /\b(?:rolled\s+)?oats\b|havregryn/iu,
    gPerMl: 0.38,
    always: false,
  },
];

const NON_WEIGHABLE =
  /\b(?:peanut|nut|almond)\s+butter\b|buttermilk|kärnmjölk/iu;
const BUTTER_STICK_G = 113;

function densityFor(name: string, dryInGrams: boolean): number | null {
  if (NON_WEIGHABLE.test(name)) {
    return null;
  }
  for (const d of DENSITIES) {
    if (d.match.test(name) && (d.always || dryInGrams)) {
      return d.gPerMl;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Conversion
// ---------------------------------------------------------------------------

interface Amount {
  max: number | null;
  unit: Unit | null;
  value: number;
}

function roundTo(value: number, step: number): number {
  return Math.max(step, Math.round(value / step) * step);
}

function gramsToSwedish(g: number, gMax: number | null): Amount {
  if (g >= 1000) {
    return {
      value: roundTo(g / 1000, 0.1),
      max: gMax === null ? null : roundTo(gMax / 1000, 0.1),
      unit: "kg",
    };
  }
  let step = 10;
  if (g < 20) {
    step = 1;
  } else if (g < 100) {
    step = 5;
  }
  return {
    value: roundTo(g, step),
    max: gMax === null ? null : roundTo(gMax, step),
    unit: "g",
  };
}

/** Pick the Swedish volume unit that gives the most natural number. */
function mlToSwedish(ml: number, mlMax: number | null): Amount {
  const pick = (unit: Unit, factor: number, step: number): Amount => ({
    value: roundTo(ml / factor, step),
    max: mlMax === null ? null : roundTo(mlMax / factor, step),
    unit,
  });
  if (ml >= 1000) {
    return pick("l", 1000, 0.1);
  }
  if (ml >= 200) {
    return pick("dl", 100, 0.5);
  }
  if (ml >= 75) {
    return pick("dl", 100, 0.25);
  }
  if (ml >= 14) {
    return pick("msk", 15, 0.5);
  }
  if (ml >= 2.4) {
    return pick("tsk", 5, ml < 4.5 ? 0.25 : 0.5);
  }
  return pick("krm", 1, 0.5);
}

function toSwedish(amount: Amount, name: string, dryInGrams: boolean): Amount {
  const { value, max, unit } = amount;
  if (unit === null) {
    return amount;
  }

  if (unit === "stick") {
    return gramsToSwedish(
      value * BUTTER_STICK_G,
      max === null ? null : max * BUTTER_STICK_G
    );
  }

  const gFactor = G_PER_UNIT[unit];
  if (gFactor !== undefined) {
    return gramsToSwedish(value * gFactor, max === null ? null : max * gFactor);
  }

  const mlFactor = ML_PER_UNIT[unit];
  if (mlFactor === undefined) {
    return amount; // countable units (clove, can…) stay as-is
  }

  const ml = value * mlFactor;
  const mlMax = max === null ? null : max * mlFactor;
  const density = densityFor(name, dryInGrams);
  if (density !== null && ml >= 14) {
    return gramsToSwedish(
      ml * density,
      mlMax === null ? null : mlMax * density
    );
  }
  // Already a Swedish measure and not scaled to an awkward number: keep it.
  if (SWEDISH_NATIVE.has(unit) && Number.isInteger(value * 4)) {
    return amount;
  }
  return mlToSwedish(ml, mlMax);
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

const FRACTIONS: [number, string][] = [
  [1 / 4, "¼"],
  [1 / 3, "⅓"],
  [1 / 2, "½"],
  [2 / 3, "⅔"],
  [3 / 4, "¾"],
];

const DECIMAL_UNITS = new Set<Unit>(["g", "kg", "ml", "cl", "l"]);

function formatNumber(
  n: number,
  unit: Unit | null,
  decimalComma: boolean
): string {
  const useFractions = unit === null || !DECIMAL_UNITS.has(unit);
  if (useFractions) {
    let whole = Math.floor(n);
    let frac = n - whole;
    if (frac > 0.94) {
      whole += 1;
      frac = 0;
    }
    if (frac < 0.06) {
      return String(whole);
    }
    const glyph = FRACTIONS.find(([v]) => Math.abs(v - frac) < 0.06)?.[1];
    if (glyph) {
      return whole === 0 ? glyph : `${whole} ${glyph}`;
    }
  }
  const rounded = n >= 10 ? Math.round(n) : Math.round(n * 10) / 10;
  const text = String(rounded);
  return decimalComma ? text.replace(".", ",") : text;
}

const UNIT_LABELS: Record<Unit, [singular: string, plural: string]> = {
  cup: ["cup", "cups"],
  tbsp: ["tbsp", "tbsp"],
  tsp: ["tsp", "tsp"],
  fl_oz: ["fl oz", "fl oz"],
  pint: ["pint", "pints"],
  quart: ["quart", "quarts"],
  gallon: ["gallon", "gallons"],
  ml: ["ml", "ml"],
  cl: ["cl", "cl"],
  dl: ["dl", "dl"],
  l: ["l", "l"],
  krm: ["krm", "krm"],
  tsk: ["tsk", "tsk"],
  msk: ["msk", "msk"],
  oz: ["oz", "oz"],
  lb: ["lb", "lb"],
  g: ["g", "g"],
  kg: ["kg", "kg"],
  stick: ["stick", "sticks"],
  pinch: ["pinch", "pinches"],
  dash: ["dash", "dashes"],
  clove: ["clove", "cloves"],
  can: ["can", "cans"],
  package: ["package", "packages"],
  slice: ["slice", "slices"],
  piece: ["piece", "pieces"],
  bunch: ["bunch", "bunches"],
  sprig: ["sprig", "sprigs"],
  handful: ["handful", "handfuls"],
};

/** Scale and (optionally) convert one ingredient for display. */
export function displayIngredient(
  ingredient: Ingredient,
  factor: number,
  options: ConvertOptions
): DisplayAmount {
  if (ingredient.quantity === null) {
    return {
      quantity: "",
      unit: ingredient.unit ? UNIT_LABELS[ingredient.unit][0] : "",
    };
  }

  let amount: Amount = {
    value: ingredient.quantity * factor,
    max:
      ingredient.quantityMax === null ? null : ingredient.quantityMax * factor,
    unit: ingredient.unit,
  };
  if (options.system === "swedish") {
    amount = toSwedish(amount, ingredient.name, options.dryInGrams);
  }

  const comma = options.system === "swedish";
  const low = formatNumber(amount.value, amount.unit, comma);
  const quantity =
    amount.max === null || amount.max === amount.value
      ? low
      : `${low}–${formatNumber(amount.max, amount.unit, comma)}`;

  const top = amount.max ?? amount.value;
  const unit = amount.unit ? UNIT_LABELS[amount.unit][top > 1 ? 1 : 0] : "";
  return { quantity, unit };
}

// ---------------------------------------------------------------------------
// Free text (instructions): °F -> °C, inches -> cm
// ---------------------------------------------------------------------------

const F_PATTERN = String.raw`(?<f>\d{2,3})\s*(?:°|º|˚)?\s*(?:degrees?\s*)?F(?:ahrenheit)?\b`;
// "350°F (175°C)" -> keep only the Celsius part.
const F_WITH_C = new RegExp(
  String.raw`${F_PATTERN}\s*[(/]\s*(?<c>\d{2,3})\s*(?:°|º|˚)?\s*C\s*\)?`,
  "giu"
);
const FAHRENHEIT = new RegExp(F_PATTERN, "giu");
const INCH_PAIR =
  /(?<a>\d+(?:\.\d+)?)\s*(?:x|×|by)\s*(?<b>\d+(?:\.\d+)?)[\s-]*(?:inch(?:es)?|in\.|"|”)/giu;
const INCH_SINGLE = /(?<a>\d+(?:\.\d+)?)[\s-]*(?:inch(?:es)?|”|")/giu;

const toCelsius = (f: number) => Math.round(((f - 32) * 5) / 9 / 5) * 5;
const toCm = (inches: number) => Math.round(inches * 2.54);

export function convertText(text: string, system: UnitSystem): string {
  if (system === "original") {
    return text;
  }
  return text
    .replace(F_WITH_C, (...args) => {
      const groups = args.at(-1) as { c: string };
      return `${groups.c} °C`;
    })
    .replace(FAHRENHEIT, (...args) => {
      const groups = args.at(-1) as { f: string };
      return `${toCelsius(Number(groups.f))} °C`;
    })
    .replace(INCH_PAIR, (...args) => {
      const groups = args.at(-1) as { a: string; b: string };
      return `${toCm(Number(groups.a))} × ${toCm(Number(groups.b))} cm`;
    })
    .replace(INCH_SINGLE, (...args) => {
      const groups = args.at(-1) as { a: string };
      return `${toCm(Number(groups.a))} cm`;
    });
}
