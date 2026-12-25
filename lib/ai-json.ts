import type { z } from "zod";
import { generateJson } from "@/lib/gemini";

/** The model's output never matched the schema, even after the retry. */
export class AiOutputError extends Error {
  constructor(
    message: string,
    public details: string,
  ) {
    super(message);
    this.name = "AiOutputError";
  }
}

export function parseWithSchema<T>(
  raw: string,
  schema: z.ZodType<T>,
): { success: true; data: T } | { success: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { success: false, error: `Invalid JSON: ${raw.slice(0, 200)}` };
  }

  const result = schema.safeParse(json);
  if (result.success) {
    return { success: true, data: result.data };
  }

  const issues = result.error.issues
    .map((i) => `${i.path.join(".")}: ${i.message}`)
    .join("; ");
  return { success: false, error: issues };
}

/**
 * Asks Gemini for JSON and validates it with Zod. On a bad response it
 * retries once with a stricter system prompt, then throws AiOutputError.
 */
export async function generateValidatedJson<T>(
  schema: z.ZodType<T>,
  params: { systemPrompt: string; retrySystemPrompt: string; userText: string },
): Promise<T> {
  const first = parseWithSchema(
    await generateJson({
      systemPrompt: params.systemPrompt,
      userText: params.userText,
    }),
    schema,
  );
  if (first.success) return first.data;

  const second = parseWithSchema(
    await generateJson({
      systemPrompt: params.retrySystemPrompt,
      userText: params.userText,
    }),
    schema,
  );
  if (second.success) return second.data;

  throw new AiOutputError(
    "Gemini output failed validation after retry",
    second.error,
  );
}
