import { NextRequest } from "next/server";
import { prisma, DifficultyTier } from "@/lib/prisma";
import { requireUser, AuthError } from "@/lib/auth";
import { canAccessSubject } from "@/lib/access";

// ─── Constants ───────────────────────────────────────────────────────────────

const GEMINI_MODEL = "gemini-2.0-flash";
const GEMINI_API_BASE =
  "https://generativelanguage.googleapis.com/v1beta/models";

// ─── Tier teaching guidance ──────────────────────────────────────────────────

const TIER_GUIDANCE: Record<DifficultyTier, string> = {
  POOR: "use simple language, more examples, ask a follow-up question after explaining",
  AVERAGE: "balance clarity with depth",
  ADVANCED: "go deeper, mention edge cases and topic connections",
};

// ─── Build system prompt ─────────────────────────────────────────────────────

function buildSystemPrompt(params: {
  yearOfStudy: string;
  branch: string;
  subjectName: string;
  syllabusJson: string;
  tier: DifficultyTier;
}): string {
  const { yearOfStudy, branch, subjectName, syllabusJson, tier } = params;

  return `You are a patient, encouraging study tutor helping a ${yearOfStudy} ${branch} student with ${subjectName}.

The student's syllabus for this subject:
${syllabusJson}

Student's current tier: ${tier}
- POOR: ${TIER_GUIDANCE.POOR}
- AVERAGE: ${TIER_GUIDANCE.AVERAGE}
- ADVANCED: ${TIER_GUIDANCE.ADVANCED}

If asked something outside this syllabus, answer briefly but note it is outside scope.
Be conversational, not lecture-length unless explicitly asked.`;
}

// ─── Types ───────────────────────────────────────────────────────────────────

interface ConversationMessage {
  role: "user" | "model";
  parts: { text: string }[];
}

// ─── Route handler ───────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  try {
    // ── 1. Parse & validate request body ───────────────────────────────
    const body = await req.json();
    const { subjectId, message, conversationHistory } = body as {
      subjectId?: string;
      message?: string;
      conversationHistory?: ConversationMessage[];
    };

    let currentUser;
    try {
      currentUser = await requireUser();
    } catch (err) {
      if (err instanceof AuthError) {
        return jsonError(err.message, 401);
      }
      throw err;
    }
    const userId = currentUser.id;

    if (!subjectId || typeof subjectId !== "string" || !subjectId.trim()) {
      return jsonError("Missing or invalid 'subjectId'.", 400);
    }

    if (!message || typeof message !== "string" || !message.trim()) {
      return jsonError("Missing or empty 'message'.", 400);
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return jsonError("GEMINI_API_KEY is not configured.", 500);
    }

    // ── 2. Fetch subject with full chapter → subtopic tree from DB ─────
    const subject = await prisma.subject.findUnique({
      where: { id: subjectId },
      include: {
        chapters: {
          orderBy: { orderIndex: "asc" },
          include: {
            subtopics: {
              orderBy: { orderIndex: "asc" },
              select: { title: true, orderIndex: true },
            },
          },
        },
      },
    });

    if (!subject) {
      return jsonError(`Subject '${subjectId}' not found.`, 404);
    }

    if (!(await canAccessSubject(currentUser.id, subject))) {
      return jsonError("You do not have access to this subject.", 403);
    }

    // Fetch user profile for yearOfStudy and branch
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { yearOfStudy: true, branch: true },
    });

    if (!user) {
      return jsonError(`User '${userId}' not found.`, 404);
    }

    // ── 3. Fetch student's current tier from StudentProgress ───────────
    const progress = await prisma.studentProgress.findUnique({
      where: { userId_subjectId: { userId, subjectId } },
      select: { currentTier: true },
    });

    const tier: DifficultyTier = progress?.currentTier ?? DifficultyTier.AVERAGE;

    // Build syllabus JSON for the system prompt
    const syllabusJson = JSON.stringify(
      subject.chapters.map((ch) => ({
        chapter: ch.title,
        subtopics: ch.subtopics.map((s) => s.title),
      })),
      null,
      2,
    );

    // ── 4. Build system prompt and call Gemini with streaming ──────────
    const systemPrompt = buildSystemPrompt({
      yearOfStudy: user.yearOfStudy ?? "college",
      branch: user.branch ?? "general studies",
      subjectName: subject.name,
      syllabusJson,
      tier,
    });

    // Build the conversation contents for Gemini
    const contents: ConversationMessage[] = [];

    // Include prior conversation history if provided
    if (Array.isArray(conversationHistory)) {
      for (const msg of conversationHistory) {
        if (
          msg.role &&
          (msg.role === "user" || msg.role === "model") &&
          Array.isArray(msg.parts) &&
          msg.parts.length > 0
        ) {
          contents.push({
            role: msg.role,
            parts: msg.parts.map((p) => ({ text: p.text ?? "" })),
          });
        }
      }
    }

    // Append the current user message
    contents.push({
      role: "user",
      parts: [{ text: message }],
    });

    const geminiUrl = `${GEMINI_API_BASE}/${GEMINI_MODEL}:streamGenerateContent?alt=sse&key=${apiKey}`;

    const geminiResponse = await fetch(geminiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents,
      }),
    });

    if (!geminiResponse.ok) {
      const errorBody = await geminiResponse.text();
      console.error("[tutor-chat] Gemini API error:", errorBody.slice(0, 500));
      return jsonError(
        `Gemini API error (${geminiResponse.status}): ${errorBody.slice(0, 200)}`,
        502,
      );
    }

    if (!geminiResponse.body) {
      return jsonError("Gemini returned no response body.", 502);
    }

    // ── 5. Stream the response back to the client ──────────────────────
    const geminiBody = geminiResponse.body;
    const decoder = new TextDecoder();

    const stream = new ReadableStream({
      async start(controller) {
        const reader = geminiBody.getReader();

        try {
          let buffer = "";

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });

            // Process complete SSE lines from the buffer
            const lines = buffer.split("\n");
            // Keep the last (potentially incomplete) line in the buffer
            buffer = lines.pop() ?? "";

            for (const line of lines) {
              const trimmed = line.trim();

              // Skip empty lines and SSE comments
              if (!trimmed || trimmed.startsWith(":")) continue;

              // Parse SSE data lines
              if (trimmed.startsWith("data: ")) {
                const jsonStr = trimmed.slice(6);

                // Gemini sends [DONE] or empty data at end
                if (jsonStr === "[DONE]" || !jsonStr) continue;

                try {
                  const parsed = JSON.parse(jsonStr);
                  const text =
                    parsed?.candidates?.[0]?.content?.parts?.[0]?.text;

                  if (text) {
                    controller.enqueue(new TextEncoder().encode(text));
                  }
                } catch {
                  // Skip malformed JSON chunks — partial SSE data is expected
                }
              }
            }
          }

          // Flush any remaining buffer content
          if (buffer.trim().startsWith("data: ")) {
            const jsonStr = buffer.trim().slice(6);
            if (jsonStr && jsonStr !== "[DONE]") {
              try {
                const parsed = JSON.parse(jsonStr);
                const text =
                  parsed?.candidates?.[0]?.content?.parts?.[0]?.text;
                if (text) {
                  controller.enqueue(new TextEncoder().encode(text));
                }
              } catch {
                // Ignore trailing partial data
              }
            }
          }
        } catch (err) {
          console.error("[tutor-chat] Stream read error:", err);
          controller.error(err);
        } finally {
          controller.close();
          reader.releaseLock();
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache",
        "Transfer-Encoding": "chunked",
      },
    });
  } catch (err: unknown) {
    console.error("[tutor-chat] Unhandled error:", err);
    const message =
      err instanceof Error ? err.message : "Internal server error";
    return jsonError(message, 500);
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
