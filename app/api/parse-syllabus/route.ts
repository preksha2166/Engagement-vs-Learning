import { NextRequest, NextResponse } from "next/server";
import { PDFParse } from "pdf-parse";
import { prisma } from "@/lib/prisma";
import { requireUser, AuthError } from "@/lib/auth";
import { internalError } from "@/lib/api-errors";
import { generateJoinCode } from "@/lib/access";
import {
  SyllabusParseResultSchema,
  type SyllabusParseResult,
} from "@/lib/schemas/syllabus";

// ─── Constants ───────────────────────────────────────────────────────────────

const GEMINI_MODEL = "gemini-2.0-flash";
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const SYSTEM_PROMPT = `You are an academic syllabus parser. Given raw text from a syllabus PDF, extract the chapter/unit structure. Output ONLY valid JSON in this exact shape:
{ "chapters": [{ "title": "string", "subtopics": [{ "title": "string" }] }] }
Preserve original numbering like 1.1, 1.2 if present.
If text is too garbled, return { "chapters": [] } rather than guessing.`;

const RETRY_SYSTEM_PROMPT = `${SYSTEM_PROMPT}

IMPORTANT: Your previous response was not valid JSON or did not match the required shape.
You MUST return ONLY a JSON object with this EXACT structure — no markdown fences, no commentary:
{
  "chapters": [
    {
      "title": "Chapter title as a string",
      "subtopics": [
        { "title": "Subtopic title as a string" }
      ]
    }
  ]
}`;

// ─── Gemini API helper ───────────────────────────────────────────────────────

async function callGemini(
  syllabusText: string,
  systemPrompt: string,
): Promise<string> {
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
              text: `Parse the following syllabus text and extract the chapter/subtopic structure:\n\n${syllabusText}`,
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

async function parseWithRetry(
  syllabusText: string,
): Promise<SyllabusParseResult> {
  // First attempt
  const raw1 = await callGemini(syllabusText, SYSTEM_PROMPT);
  const parsed1 = tryParseAndValidate(raw1);
  if (parsed1.success) return parsed1.data;

  // Retry with stricter prompt
  const raw2 = await callGemini(syllabusText, RETRY_SYSTEM_PROMPT);
  const parsed2 = tryParseAndValidate(raw2);
  if (parsed2.success) return parsed2.data;

  throw new ValidationError(
    "Gemini output failed Zod validation after retry",
    parsed2.error,
  );
}

function tryParseAndValidate(raw: string):
  | { success: true; data: SyllabusParseResult }
  | { success: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { success: false, error: `Invalid JSON: ${raw.slice(0, 200)}` };
  }

  const result = SyllabusParseResultSchema.safeParse(json);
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

// ─── Prisma persistence ─────────────────────────────────────────────────────

async function persistToDatabase(
  subjectName: string,
  ownerId: string,
  parsed: SyllabusParseResult,
  joinCode: string | null,
) {
  const subject = await prisma.subject.create({
    data: {
      name: subjectName,
      ownerId,
      joinCode,
      chapters: {
        create: parsed.chapters.map((chapter, chIdx) => ({
          title: chapter.title,
          orderIndex: chIdx,
          subtopics: {
            create: chapter.subtopics.map((sub, subIdx) => ({
              title: sub.title,
              orderIndex: subIdx,
            })),
          },
        })),
      },
    },
    include: {
      chapters: {
        include: { subtopics: true },
        orderBy: { orderIndex: "asc" },
      },
    },
  });

  return subject;
}

const MAX_JOIN_CODE_ATTEMPTS = 5;

/** Teacher courses get a join code; retry if a generated code is taken. */
async function persistWithJoinCode(
  subjectName: string,
  ownerId: string,
  parsed: SyllabusParseResult,
  isTeacher: boolean,
) {
  if (!isTeacher) {
    return persistToDatabase(subjectName, ownerId, parsed, null);
  }

  for (let attempt = 1; ; attempt++) {
    try {
      return await persistToDatabase(
        subjectName,
        ownerId,
        parsed,
        generateJoinCode(),
      );
    } catch (err) {
      const isCodeCollision =
        (err as { code?: string }).code === "P2002" &&
        attempt < MAX_JOIN_CODE_ATTEMPTS;
      if (!isCodeCollision) throw err;
    }
  }
}

// ─── Upload limits ───────────────────────────────────────────────────────────

const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
const FORM_OVERHEAD_BYTES = 64 * 1024; // multipart boundaries + subject name
const MAX_SYLLABUS_CHARS = 60_000;
const MAX_SUBJECT_NAME_CHARS = 120;
const MAX_SUBJECTS_PER_DAY = 15;

function pdfTooLarge() {
  return NextResponse.json(
    { error: "PDF is too large (max 10 MB)." },
    { status: 413 },
  );
}

// ─── Route handler ───────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  try {
    // 0. Authenticate and enforce limits before reading the upload
    let currentUser;
    try {
      currentUser = await requireUser();
    } catch (err) {
      if (err instanceof AuthError) {
        return NextResponse.json({ error: err.message }, { status: 401 });
      }
      throw err;
    }
    const ownerId = currentUser.id;

    const contentLength = Number(req.headers.get("content-length") ?? 0);
    if (contentLength > MAX_PDF_BYTES + FORM_OVERHEAD_BYTES) {
      return pdfTooLarge();
    }

    const subjectsToday = await prisma.subject.count({
      where: {
        ownerId,
        createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
    });
    if (subjectsToday >= MAX_SUBJECTS_PER_DAY) {
      return NextResponse.json(
        {
          error: `You can upload up to ${MAX_SUBJECTS_PER_DAY} syllabi per day. Please try again tomorrow.`,
        },
        { status: 429 },
      );
    }

    // 1. Parse multipart form data
    const formData = await req.formData();
    const file = formData.get("file");
    const subjectName = formData.get("subjectName");

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: "Missing or invalid 'file' field. Must be a PDF upload." },
        { status: 400 },
      );
    }

    if (!subjectName || typeof subjectName !== "string" || !subjectName.trim()) {
      return NextResponse.json(
        { error: "Missing or empty 'subjectName' field." },
        { status: 400 },
      );
    }

    if (subjectName.trim().length > MAX_SUBJECT_NAME_CHARS) {
      return NextResponse.json(
        {
          error: `Subject name is too long (max ${MAX_SUBJECT_NAME_CHARS} characters).`,
        },
        { status: 400 },
      );
    }

    if (file.type !== "application/pdf") {
      return NextResponse.json(
        { error: "Only PDF files are supported." },
        { status: 400 },
      );
    }

    if (file.size > MAX_PDF_BYTES) {
      return pdfTooLarge();
    }

    // 2. Extract text from PDF using pdf-parse v2
    const arrayBuffer = await file.arrayBuffer();
    const pdfParser = new PDFParse({ data: new Uint8Array(arrayBuffer), verbosity: 0 });
    const textResult = await pdfParser.getText();
    const extractedText = textResult.text;

    // Clean up pdf-parse resources
    await pdfParser.destroy();

    if (!extractedText || extractedText.trim().length === 0) {
      return NextResponse.json(
        { error: "Could not extract any text from the PDF." },
        { status: 400 },
      );
    }

    // 3 & 4 & 5. Call Gemini, validate with Zod, retry once on failure
    // A syllabus fits well within this; anything longer is cut, not sent whole.
    const syllabusText = extractedText.slice(0, MAX_SYLLABUS_CHARS);

    let parsed: SyllabusParseResult;
    try {
      parsed = await parseWithRetry(syllabusText);
    } catch (err) {
      if (err instanceof ValidationError) {
        return NextResponse.json(
          {
            error: "AI output did not match the expected schema after retry.",
            details: err.details,
          },
          { status: 422 },
        );
      }
      throw err; // re-throw non-validation errors
    }

    if (parsed.chapters.length === 0) {
      return NextResponse.json(
        {
          error:
            "The syllabus text was too garbled to extract any chapters. Please try a cleaner PDF.",
          chapters: [],
        },
        { status: 422 },
      );
    }

    // 6. Persist to Postgres via Prisma
    const subject = await persistWithJoinCode(
      subjectName.trim(),
      ownerId,
      parsed,
      currentUser.role === "TEACHER",
    );

    // 7. Return the created subject with its full chapter/subtopic tree
    return NextResponse.json({ subject }, { status: 201 });
  } catch (err: unknown) {
    return internalError("parse-syllabus", err);
  }
}
