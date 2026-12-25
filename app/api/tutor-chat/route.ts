import { NextRequest } from "next/server";
import { prisma, DifficultyTier } from "@/lib/prisma";
import { requireUser, AuthError } from "@/lib/auth";
import { internalError } from "@/lib/api-errors";
import { canAccessSubject } from "@/lib/access";
import { checkRateLimit, tooManyRequests } from "@/lib/rate-limit";
import { streamText, type GeminiMessage } from "@/lib/gemini";
import { MAX_MESSAGE_CHARS, trimHistory } from "@/lib/chat-history";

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

// ─── Route handler ───────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  try {
    // ── 1. Parse & validate request body ───────────────────────────────
    const body = await req.json();
    const { subjectId, message, conversationHistory } = body as {
      subjectId?: string;
      message?: string;
      conversationHistory?: GeminiMessage[];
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

    if (message.length > MAX_MESSAGE_CHARS) {
      return jsonError(
        `Message is too long (max ${MAX_MESSAGE_CHARS} characters).`,
        400,
      );
    }

    const retryAfter = checkRateLimit("tutorChat", userId);
    if (retryAfter !== null) {
      return tooManyRequests(retryAfter);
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
    const contents: GeminiMessage[] = trimHistory(conversationHistory);

    // Append the current user message
    contents.push({
      role: "user",
      parts: [{ text: message }],
    });

    let stream: ReadableStream<Uint8Array>;
    try {
      stream = await streamText({ systemPrompt, contents });
    } catch (err) {
      console.error("[tutor-chat] Gemini request failed:", err);
      return jsonError(
        "The AI tutor is unavailable right now. Please try again.",
        502,
      );
    }

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache",
      },
    });
  } catch (err: unknown) {
    return internalError("tutor-chat", err);
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
