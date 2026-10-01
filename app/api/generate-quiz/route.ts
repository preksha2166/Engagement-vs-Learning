import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, AuthError } from "@/lib/auth";
import { internalError } from "@/lib/api-errors";
import { canAccessSubject } from "@/lib/access";
import { checkRateLimit, tooManyRequests } from "@/lib/rate-limit";
import {
  QuizGenerationResultSchema,
  type QuizGenerationResult,
} from "@/lib/schemas/quiz";

// ─── Constants ───────────────────────────────────────────────────────────────

const GEMINI_MODEL = "gemini-2.0-flash";
const GEMINI_API_BASE =
  "https://generativelanguage.googleapis.com/v1beta/models";

function buildSystemPrompt(subtopicTitles: string, subjectName: string) {
  return `You are generating a 5-question multiple-choice quiz for college students on these subtopics: ${subtopicTitles} from the subject ${subjectName}.
Output ONLY valid JSON, no markdown:
{ "questions": [{ "questionText": "string", "options": ["A","B","C","D"], "correctIndex": 0, "difficultyTier": "POOR"|"AVERAGE"|"ADVANCED" }] }
Exactly 5 questions. Mix: 2 easy (POOR), 2 medium (AVERAGE), 1 hard (ADVANCED). Test understanding not recall.`;
}

function buildRetrySystemPrompt(subtopicTitles: string, subjectName: string) {
  return `${buildSystemPrompt(subtopicTitles, subjectName)}

IMPORTANT: Your previous response was not valid JSON or did not match the required shape.
You MUST return ONLY a JSON object with this EXACT structure — no markdown fences, no commentary:
{
  "questions": [
    {
      "questionText": "Question text here",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "difficultyTier": "POOR"
    }
  ]
}
difficultyTier must be one of: "POOR", "AVERAGE", "ADVANCED".
There must be exactly 5 questions with exactly 4 options each.`;
}

// ─── Gemini API helper ───────────────────────────────────────────────────────

async function callGemini(systemPrompt: string): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured");
  }

  const url = `${GEMINI_API_BASE}/${GEMINI_MODEL}:generateContent?key=${apiKey}`;

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      generationConfig: {
        responseMimeType: "application/json",
      },
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: [
        {
          role: "user",
          parts: [
            {
              text: "Generate the quiz now following the system instructions exactly.",
            },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(
      `Gemini API error (${response.status}): ${errorBody.slice(0, 500)}`,
    );
  }

  const data = await response.json();
  const textContent = data?.candidates?.[0]?.content?.parts?.[0]?.text;

  if (!textContent) {
    throw new Error("Gemini returned an empty or malformed response");
  }

  return textContent;
}

// ─── Parse + validate with one retry ─────────────────────────────────────────

async function generateWithRetry(
  subtopicTitles: string,
  subjectName: string,
): Promise<QuizGenerationResult> {
  // First attempt
  const raw1 = await callGemini(
    buildSystemPrompt(subtopicTitles, subjectName),
  );
  const parsed1 = tryParseAndValidate(raw1);
  if (parsed1.success) return parsed1.data;

  // Retry with stricter prompt
  const raw2 = await callGemini(
    buildRetrySystemPrompt(subtopicTitles, subjectName),
  );
  const parsed2 = tryParseAndValidate(raw2);
  if (parsed2.success) return parsed2.data;

  throw new ValidationError(
    "Gemini output failed Zod validation after retry",
    parsed2.error,
  );
}

function tryParseAndValidate(raw: string):
  | { success: true; data: QuizGenerationResult }
  | { success: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { success: false, error: `Invalid JSON: ${raw.slice(0, 200)}` };
  }

  const result = QuizGenerationResultSchema.safeParse(json);
  if (result.success) {
    return { success: true, data: result.data };
  }

  const issues = result.error.issues
    .map((i) => `${i.path.join(".")}: ${i.message}`)
    .join("; ");
  return { success: false, error: issues };
}

class ValidationError extends Error {
  public details: string;
  constructor(message: string, details: string) {
    super(message);
    this.name = "ValidationError";
    this.details = details;
  }
}

// Fields safe to send to the student — never include correctIndex.
const PUBLIC_QUESTIONS = {
  select: { id: true, questionText: true, options: true },
  orderBy: { id: "asc" },
} as const;

// ─── Route handler ───────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  try {
    let currentUser;
    try {
      currentUser = await requireUser();
    } catch (err) {
      if (err instanceof AuthError) {
        return NextResponse.json({ error: err.message }, { status: 401 });
      }
      throw err;
    }

    const body = await req.json();
    const chapterId = body.chapterId as string | undefined;

    if (!chapterId || typeof chapterId !== "string" || !chapterId.trim()) {
      return NextResponse.json(
        { error: "Missing or empty 'chapterId' field." },
        { status: 400 },
      );
    }

    // ── 2. Check if a quiz already exists for this chapter ──────────────
    const existingQuiz = await prisma.quiz.findUnique({
      where: { chapterId },
      include: {
        questions: PUBLIC_QUESTIONS,
        chapter: {
          select: { subject: { select: { id: true, ownerId: true } } },
        },
      },
    });

    if (existingQuiz) {
      if (
        !(await canAccessSubject(currentUser.id, existingQuiz.chapter.subject))
      ) {
        return NextResponse.json(
          { error: "You do not have access to this chapter." },
          { status: 403 },
        );
      }
      const { chapter: _chapter, ...quiz } = existingQuiz;
      return NextResponse.json({ quiz }, { status: 200 });
    }

    // ── 3. Fetch the chapter with its subtopics and subject name ────────
    const chapter = await prisma.chapter.findUnique({
      where: { id: chapterId },
      include: {
        subtopics: { orderBy: { orderIndex: "asc" } },
        subject: { select: { id: true, name: true, ownerId: true } },
      },
    });

    if (!chapter) {
      return NextResponse.json(
        { error: `Chapter with id '${chapterId}' not found.` },
        { status: 404 },
      );
    }

    if (!(await canAccessSubject(currentUser.id, chapter.subject))) {
      return NextResponse.json(
        { error: "You do not have access to this chapter." },
        { status: 403 },
      );
    }

    if (chapter.subtopics.length === 0) {
      return NextResponse.json(
        { error: "This chapter has no subtopics. Cannot generate a quiz." },
        { status: 400 },
      );
    }

    const subtopicTitles = chapter.subtopics
      .map((s) => s.title)
      .join(", ");
    const subjectName = chapter.subject.name;

    // ── 3b. Call Gemini + validate with Zod (retry once on failure) ─────
    const retryAfter = checkRateLimit("generateQuiz", currentUser.id);
    if (retryAfter !== null) {
      return tooManyRequests(retryAfter);
    }

    let parsed: QuizGenerationResult;
    try {
      parsed = await generateWithRetry(subtopicTitles, subjectName);
    } catch (err) {
      if (err instanceof ValidationError) {
        return NextResponse.json(
          {
            error:
              "AI output did not match the expected quiz schema after retry.",
            details: err.details,
          },
          { status: 422 },
        );
      }
      throw err;
    }

    // ── 4. Persist Quiz + QuizQuestion rows to Postgres via Prisma ─────
    const quiz = await prisma.quiz.create({
      data: {
        chapterId,
        questions: {
          create: parsed.questions.map((q) => ({
            questionText: q.questionText,
            options: q.options,
            correctIndex: q.correctIndex,
            difficultyTier: q.difficultyTier,
          })),
        },
      },
      include: { questions: PUBLIC_QUESTIONS },
    });

    // ── 5. Return the quiz with its questions ──────────────────────────
    return NextResponse.json({ quiz }, { status: 201 });
  } catch (err: unknown) {
    return internalError("generate-quiz", err);
  }
}
