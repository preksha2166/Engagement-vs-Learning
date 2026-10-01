import { NextResponse } from "next/server";

/**
 * Fixed-window rate limiter kept in server memory.
 *
 * Limits are per server process: they reset on restart and are not shared
 * between instances. That is enough for a single server or local dev; on a
 * multi-instance/serverless deploy, back this with a shared store (Redis,
 * Upstash, or a Postgres table) to make the limits global.
 */

type Window = { limit: number; windowMs: number };
type Bucket = { count: number; resetAt: number };

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Per-user limits for routes that call paid external APIs. */
export const RATE_LIMITS = {
  tutorChat: [
    { limit: 20, windowMs: MINUTE },
    { limit: 300, windowMs: DAY },
  ],
  // Applied only when a quiz has to be generated (not for cached quizzes).
  generateQuiz: [
    { limit: 10, windowMs: MINUTE },
    { limit: 100, windowMs: DAY },
  ],
  // Applied only on a cache miss that calls YouTube/Gemini.
  curateResources: [
    { limit: 30, windowMs: MINUTE },
    { limit: 500, windowMs: DAY },
  ],
} satisfies Record<string, Window[]>;

const buckets = new Map<string, Bucket>();

function pruneExpired(now: number) {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

/**
 * Counts one request against every window. Returns the seconds until the
 * caller may retry, or `null` if the request is allowed.
 */
export function checkRateLimit(
  name: keyof typeof RATE_LIMITS,
  userId: string,
): number | null {
  const now = Date.now();
  if (buckets.size > 10_000) pruneExpired(now);

  const windows = RATE_LIMITS[name];
  const keys = windows.map((w) => `${name}:${w.windowMs}:${userId}`);

  // Check every window before counting, so a rejected request uses no quota.
  for (let i = 0; i < windows.length; i++) {
    const bucket = buckets.get(keys[i]);
    if (bucket && bucket.resetAt > now && bucket.count >= windows[i].limit) {
      return Math.ceil((bucket.resetAt - now) / 1000);
    }
  }

  for (let i = 0; i < windows.length; i++) {
    const bucket = buckets.get(keys[i]);
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(keys[i], { count: 1, resetAt: now + windows[i].windowMs });
    } else {
      bucket.count++;
    }
  }
  return null;
}

export function tooManyRequests(retryAfterSeconds: number) {
  return NextResponse.json(
    { error: "You're doing that too often. Please wait a bit and try again." },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
  );
}
