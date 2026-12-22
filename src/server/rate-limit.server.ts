import { isIP } from "node:net";
import { getRequestHeader, getRequestIP } from "@tanstack/react-start/server";
import { ImportError } from "./page.server";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MAX_PER_VISITOR_PER_HOUR = 10;
const DEFAULT_MAX_PER_DAY = 100;
const IPV4_MAPPED = /^::ffff:(?<ipv4>[\d.]+)$/iu;

export class LimitError extends ImportError {}

// Kept in memory, so limits reset on restart and aren't shared between instances.
let currentHour = 0;
let attemptsByVisitor = new Map<string, number>();
let dailyImports: number[] = [];
let hasWarnedMissingIp = false;

const readCount = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isNaN(parsed) ? fallback : parsed;
};

const getVisitorIp = (): string | undefined => {
  const proxies = readCount(process.env.TRUSTED_PROXY_COUNT, 0);
  if (proxies > 0) {
    // Each proxy appends the address it saw, and visitors can prepend anything,
    // so only entries counted from the right can be trusted.
    const forwarded = getRequestHeader("x-forwarded-for")
      ?.split(",")
      .at(-proxies)
      ?.trim();
    if (forwarded) {
      return forwarded;
    }
  }
  return getRequestIP();
};

/** IPv6 visitors usually control a whole /64, so count that as one visitor. */
const getNetwork = (ip: string): string => {
  const mapped = IPV4_MAPPED.exec(ip)?.groups?.ipv4;
  if (mapped) {
    return mapped;
  }
  if (isIP(ip) !== 6) {
    return ip;
  }
  const [head = "", tail] = ip.split("::");
  const start = head.split(":").filter(Boolean);
  const end = tail?.split(":").filter(Boolean) ?? [];
  const zeros = new Array<string>(8 - start.length - end.length).fill("0");
  return [...start, ...zeros, ...end]
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(":");
};

/** Counts every attempt, so the server can't be used to fetch pages in bulk. */
export const takeVisitorSlot = (): void => {
  const ip = getVisitorIp();
  if (!ip) {
    // Sharing one count would let ten imports lock everyone out.
    if (!hasWarnedMissingIp) {
      hasWarnedMissingIp = true;
      console.warn(
        "No visitor IP available: only the daily import limit applies. Set TRUSTED_PROXY_COUNT if the app is behind a proxy."
      );
    }
    return;
  }

  const hour = Math.floor(Date.now() / HOUR_MS);
  if (hour !== currentHour) {
    currentHour = hour;
    attemptsByVisitor = new Map();
  }
  const visitor = getNetwork(ip);
  const attempts = attemptsByVisitor.get(visitor) ?? 0;
  if (attempts >= MAX_PER_VISITOR_PER_HOUR) {
    throw new LimitError(
      "You've imported a lot of recipes. Try again in an hour."
    );
  }
  attemptsByVisitor.set(visitor, attempts + 1);
};

/** Call right before the paid AI request, so failed page loads don't count. */
export const takeDailySlot = (): void => {
  const now = Date.now();
  dailyImports = dailyImports.filter((at) => now - at < DAY_MS);
  if (
    dailyImports.length >=
    readCount(process.env.DAILY_IMPORT_LIMIT, DEFAULT_MAX_PER_DAY)
  ) {
    throw new LimitError(
      "The daily import limit has been reached. Try again tomorrow."
    );
  }
  dailyImports.push(now);
};
