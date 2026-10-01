import { NextRequest, NextResponse } from "next/server";

const SYLLABUS_SYSTEM_PROMPT = `You are Gemini 3.0 Flash, an AI assistant that extracts clean, structured syllabus data from raw text.

Your ONLY job is to read noisy text copied from an academic syllabus PDF and return a STRICT JSON object with the shape:
{
  "subject": "Subject name as a short phrase",
  "chapters": [
    {
      "title": "Chapter title (e.g., 'Chapter 1: Motion')",
      "subtopics": [
        "1.1 Subtopic name",
        "1.2 Another subtopic name"
      ]
    }
  ]
}

Rules:
- Do NOT include any additional keys outside of "subject" and "chapters".
- "subject" should be a human-readable course name (e.g., "Physics", "Data Structures and Algorithms").
- "chapters" is an array in the order they appear in the text.
- Each chapter "title" should be a concise label, including numbering when present (e.g., "Chapter 2: Forces and Newton's Laws").
- Each "subtopics" entry should include the numbering when present (e.g., "2.1 Balanced and unbalanced forces").
- Ignore administrative text like grading policies, attendance rules, institutional headers/footers, or page numbers unless they are clearly part of a chapter or subtopic name.
- If the syllabus text is incomplete or ambiguous, make a BEST-EFFORT guess while staying close to the original wording.
- The output must be VALID JSON (no trailing commas, no comments, double quotes around all keys and string values).`;

const ADAPTIVE_QUIZ_SYSTEM_PROMPT = `You are Gemini 3.0 Flash, an AI that creates adaptive multiple-choice quizzes aligned with a student's syllabus.

You will receive:
- Subject: the course name (e.g., "Physics").
- Sub-topic: a specific node from the syllabus tree (e.g., "1.1 Introduction to motion").
- Level: one of "Beginner", "Medium", or "Intelligent".

Your task:
- Generate EXACTLY 5 multiple-choice questions (MCQs) tailored to that sub-topic and level.
- Each question must have 4 options (A–D) with one clearly correct answer.
- Return ONLY JSON with this shape:
{
  "subject": "Subject name",
  "subtopic": "Sub-topic name",
  "level": "Beginner | Medium | Intelligent",
  "questions": [
    {
      "id": 1,
      "question": "Question text",
      "options": ["A", "B", "C", "D"],
      "correctIndex": 0
    }
  ]
}

Difficulty guidance:
- Beginner:
  - Focus on clear definitions, terminology, and basic recognition.
  - Avoid heavy computation or complex multi-step reasoning.
  - Examples: "Which of the following BEST defines velocity?"
- Medium:
  - Focus on application and typical textbook / numerical problems.
  - Use realistic values, but keep calculations reasonable by hand.
  - Examples: "A body starts from rest and accelerates at 2 m/s²..."
- Intelligent:
  - Focus on conceptual edge cases, subtle misconceptions, and deeper theory.
  - Compare scenarios, probe limits of formulas, and test conceptual precision.
  - Examples: "Which scenario would VIOLATE the assumptions of Newton's laws?"

Rules:
- Align all questions strictly with the given sub-topic.
- Use clear, student-friendly language.
- Make sure exactly one option is unambiguously correct per question.
- The "correctIndex" should be 0–3 and correspond to the correct option in "options".`;

function buildAdaptiveQuizUserPrompt(params: {
  subject: string;
  subtopic: string;
  level: "Beginner" | "Medium" | "Intelligent";
}) {
  const { subject, subtopic, level } = params;
  return `Generate an adaptive quiz for the following context:

Subject: ${subject}
Sub-topic: ${subtopic}
Level: ${level}

Follow the system instructions and output a JSON quiz payload as described.`;
}

function buildTutorChatUserPrompt(params: {
  subject: string;
  subtopicCode: string;
  subtopicTitle: string;
  level: string;
  message: string;
}) {
  const { subject, subtopicCode, subtopicTitle, level, message } = params;

  return `The student is currently on Sub-topic ${subtopicCode} of ${subject} (${subtopicTitle}) and is at a ${level} proficiency. Answer their question: ${message}`;
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const mode = body.mode as
    | "parse-syllabus"
    | "generate-quiz"
    | "tutor-chat"
    | undefined;

  if (!mode) {
    return NextResponse.json(
      { error: "Missing mode in request body." },
      { status: 400 },
    );
  }

  if (mode === "parse-syllabus") {
    const rawText = (body.rawText as string | undefined) ?? "";

    return NextResponse.json({
      model: "gemini-3.0-flash",
      kind: "parse-syllabus",
      systemPrompt: SYLLABUS_SYSTEM_PROMPT,
      userContent: rawText,
      note:
        "This is a mock payload showing how the syllabus parsing request would be prepared for Gemini.",
    });
  }

  if (mode === "generate-quiz") {
    const subject = (body.subject as string) ?? "Unknown subject";
    const subtopic = (body.subtopic as string) ?? "Unknown sub-topic";
    const level =
      (body.level as "Beginner" | "Medium" | "Intelligent") ?? "Beginner";

    const userPrompt = buildAdaptiveQuizUserPrompt({ subject, subtopic, level });

    return NextResponse.json({
      model: "gemini-3.0-flash",
      kind: "generate-quiz",
      systemPrompt: ADAPTIVE_QUIZ_SYSTEM_PROMPT,
      userPrompt,
      exampleShape: {
        subject,
        subtopic,
        level,
        questions: [
          {
            id: 1,
            question: "Example question text...",
            options: ["Option A", "Option B", "Option C", "Option D"],
            correctIndex: 0,
          },
        ],
      },
      note:
        "This is a mock payload; in production you would send systemPrompt + userPrompt to Gemini and stream the JSON back.",
    });
  }

  if (mode === "tutor-chat") {
    const subject = (body.subject as string) ?? "Unknown subject";
    const subtopicCode = (body.subtopicCode as string) ?? "N/A";
    const subtopicTitle = (body.subtopicTitle as string) ?? "Unknown topic";
    const level = (body.level as string) ?? "Unknown";
    const message = (body.message as string) ?? "";

    const userPrompt = buildTutorChatUserPrompt({
      subject,
      subtopicCode,
      subtopicTitle,
      level,
      message,
    });

    return NextResponse.json({
      model: "gemini-3.0-flash",
      kind: "tutor-chat",
      systemPrompt:
        "You are a warm, precise AI tutor. Give concise, concept-first explanations, then show 1–2 worked examples. Avoid solving entire homework assignments verbatim.",
      userPrompt,
      mockResponse:
        "Mock AI Tutor: this is where a contextual explanation would appear once the Gemini API key is configured.",
    });
  }

  return NextResponse.json({ error: "Unsupported mode." }, { status: 400 });
}

export { SYLLABUS_SYSTEM_PROMPT, ADAPTIVE_QUIZ_SYSTEM_PROMPT };

