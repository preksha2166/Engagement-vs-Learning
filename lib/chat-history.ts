import type { GeminiMessage } from "@/lib/gemini";

// ─── Request size limits for the tutor chat ─────────────────────────────────

export const MAX_MESSAGE_CHARS = 4_000;
export const MAX_HISTORY_MESSAGES = 20;
export const MAX_HISTORY_CHARS = 24_000;

/**
 * Keeps only well-formed messages, then the most recent ones that fit the
 * message and character budgets, so the client can't inflate the prompt.
 */
export function trimHistory(history: unknown): GeminiMessage[] {
  if (!Array.isArray(history)) return [];

  const valid: GeminiMessage[] = [];
  for (const msg of history as Partial<GeminiMessage>[]) {
    if (
      (msg?.role === "user" || msg?.role === "model") &&
      Array.isArray(msg.parts) &&
      msg.parts.length > 0
    ) {
      const text = msg.parts
        .map((p) => (typeof p?.text === "string" ? p.text : ""))
        .join("")
        .slice(0, MAX_MESSAGE_CHARS);
      valid.push({ role: msg.role, parts: [{ text }] });
    }
  }

  const kept: GeminiMessage[] = [];
  let chars = 0;
  for (let i = valid.length - 1; i >= 0; i--) {
    chars += valid[i].parts[0].text.length;
    if (kept.length >= MAX_HISTORY_MESSAGES || chars > MAX_HISTORY_CHARS) break;
    kept.unshift(valid[i]);
  }
  // Trimming can cut a turn in half; the conversation should open with the user.
  while (kept[0]?.role === "model") kept.shift();
  return kept;
}
