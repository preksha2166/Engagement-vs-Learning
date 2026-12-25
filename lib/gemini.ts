/**
 * Shared Gemini client used by every AI route.
 *
 * - Model is configurable: GEMINI_MODEL (default "gemini-flash-latest", an
 *   alias Google keeps pointed at the current Flash model) plus optional
 *   comma-separated GEMINI_FALLBACK_MODELS tried in order.
 * - An overloaded/rate-limited model (429/5xx) is skipped for the next one
 *   rather than retried, since waiting on a busy model is slower than
 *   falling back. If every model fails, the list is tried once more.
 * - A retired model (404) is remembered and skipped for the process lifetime.
 * - Sends the API key in a header, never in the URL, so it stays out of logs.
 */

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_MODEL = "gemini-flash-latest";
const DEFAULT_FALLBACKS = [
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
];

const PASSES = 2;
const RETRY_BASE_MS = 800;
const REQUEST_TIMEOUT_MS = 60_000;
const STREAM_TIMEOUT_MS = 120_000;

const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

export class GeminiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = "GeminiError";
  }
}

export type GeminiMessage = {
  role: "user" | "model";
  parts: { text: string }[];
};

type GeminiPart = { text?: string; thought?: boolean };
type GeminiResponseChunk = {
  candidates?: { content?: { parts?: GeminiPart[] } }[];
};

export function geminiModels(): string[] {
  const primary = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const fallbacks = process.env.GEMINI_FALLBACK_MODELS
    ? process.env.GEMINI_FALLBACK_MODELS.split(",").map((m) => m.trim())
    : DEFAULT_FALLBACKS;
  return [...new Set([primary, ...fallbacks].filter(Boolean))];
}

/** Joins the answer text, skipping "thinking" parts some models return. */
export function extractText(chunk: GeminiResponseChunk): string {
  const parts = chunk.candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const retiredModels = new Set<string>();

/**
 * POSTs to Gemini, walking the model list with retries. Returns the first
 * successful response; throws GeminiError if every model fails.
 */
async function requestGemini(
  method: "generateContent" | "streamGenerateContent",
  body: unknown,
): Promise<Response> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new GeminiError("GEMINI_API_KEY is not configured");
  }

  const query = method === "streamGenerateContent" ? "?alt=sse" : "";
  const timeoutMs =
    method === "streamGenerateContent" ? STREAM_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
  let lastStatus: number | undefined;

  for (let pass = 0; pass < PASSES; pass++) {
    if (pass > 0) await sleep(RETRY_BASE_MS + Math.random() * 400);

    for (const model of geminiModels()) {
      if (retiredModels.has(model)) continue;

      let response: Response;
      try {
        response = await fetch(`${API_BASE}/${model}:${method}${query}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        // Network error or timeout: treat like an overloaded model.
        console.warn(`[gemini] ${model} request failed:`, err);
        lastStatus = undefined;
        continue;
      }

      if (response.ok) return response;

      lastStatus = response.status;
      const detail = (await response.text()).slice(0, 300);

      if (response.status === 404) {
        retiredModels.add(model);
        console.error(
          `[gemini] Model "${model}" is unavailable (404) — update GEMINI_MODEL. ${detail}`,
        );
        continue;
      }
      if (!RETRYABLE_STATUSES.has(response.status)) {
        throw new GeminiError(
          `Gemini API error (${response.status}): ${detail}`,
          response.status,
        );
      }

      console.warn(`[gemini] ${model} returned ${response.status}, trying next model`);
    }
  }

  throw new GeminiError(
    `All Gemini models failed (last status: ${lastStatus ?? "network error"})`,
    lastStatus,
  );
}

/** One-shot request in JSON mode. Returns the raw JSON text for validation. */
export async function generateJson(params: {
  systemPrompt: string;
  userText: string;
}): Promise<string> {
  const response = await requestGemini("generateContent", {
    generationConfig: { responseMimeType: "application/json" },
    systemInstruction: { parts: [{ text: params.systemPrompt }] },
    contents: [{ role: "user", parts: [{ text: params.userText }] }],
  });

  const text = extractText((await response.json()) as GeminiResponseChunk);
  if (!text) {
    throw new GeminiError("Gemini returned an empty response");
  }
  return text;
}

/**
 * Parses Gemini's SSE stream into plain text chunks. Exported for testing;
 * routes should use `streamText`.
 */
export function sseToTextStream(
  body: ReadableStream<Uint8Array>,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";

  const emitLine = (
    line: string,
    controller: TransformStreamDefaultController<Uint8Array>,
  ) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    try {
      const text = extractText(JSON.parse(payload) as GeminiResponseChunk);
      if (text) controller.enqueue(encoder.encode(text));
    } catch {
      // Ignore malformed chunks.
    }
  };

  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) emitLine(line, controller);
      },
      flush(controller) {
        buffer += decoder.decode();
        emitLine(buffer, controller);
      },
    }),
  );
}

/** Streaming chat request. Resolves to a stream of plain UTF-8 text. */
export async function streamText(params: {
  systemPrompt: string;
  contents: GeminiMessage[];
}): Promise<ReadableStream<Uint8Array>> {
  const response = await requestGemini("streamGenerateContent", {
    systemInstruction: { parts: [{ text: params.systemPrompt }] },
    contents: params.contents,
  });
  if (!response.body) {
    throw new GeminiError("Gemini returned no response body");
  }
  return sseToTextStream(response.body);
}
