import { NextResponse } from "next/server";

/**
 * Logs the real error server-side and returns a generic 500, so internal
 * details (database errors, upstream API responses) never reach the client.
 */
export function internalError(tag: string, err: unknown) {
  console.error(`[${tag}] Unhandled error:`, err);
  return NextResponse.json(
    { error: "Something went wrong. Please try again." },
    { status: 500 },
  );
}
