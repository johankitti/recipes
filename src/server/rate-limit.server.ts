import { getRequestHeader, getRequestIP } from "@tanstack/react-start/server";
import { ImportError } from "./page.server";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MAX_PER_CLIENT_PER_HOUR = 10;
const DEFAULT_MAX_PER_DAY = 100;

interface ImportEntry {
  at: number;
  client: string;
}

// Kept in memory, so it resets on restart and isn't shared between instances.
// Only allowed imports are recorded, which bounds it to the daily limit.
let recentImports: ImportEntry[] = [];

const getDailyLimit = (): number => {
  const parsed = Number.parseInt(process.env.DAILY_IMPORT_LIMIT ?? "", 10);
  return Number.isNaN(parsed) ? DEFAULT_MAX_PER_DAY : parsed;
};

const getClient = (): string => {
  if (process.env.TRUST_PROXY === "true") {
    // Clients can prepend anything here; only the last entry is our proxy's.
    const forwarded = getRequestHeader("x-forwarded-for")
      ?.split(",")
      .at(-1)
      ?.trim();
    if (forwarded) {
      return forwarded;
    }
  }
  return getRequestIP() ?? "unknown";
};

/** Records an import, or throws when this one is over a limit. */
export const takeImportSlot = (): void => {
  const now = Date.now();
  const client = getClient();
  recentImports = recentImports.filter((entry) => now - entry.at < DAY_MS);

  const usedByClient = recentImports.filter(
    (entry) => entry.client === client && now - entry.at < HOUR_MS
  ).length;
  if (usedByClient >= MAX_PER_CLIENT_PER_HOUR) {
    throw new ImportError(
      "You've imported a lot of recipes. Try again in an hour."
    );
  }
  if (recentImports.length >= getDailyLimit()) {
    throw new ImportError(
      "The daily import limit has been reached. Try again tomorrow."
    );
  }

  recentImports.push({ at: now, client });
};
