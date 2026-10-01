import { NextRequest, NextResponse } from "next/server";
import { prisma, DifficultyTier } from "@/lib/prisma";
import { requireUser, AuthError } from "@/lib/auth";
import { canAccessSubject } from "@/lib/access";
import { computeSubjectPercentComplete, upsertSubjectProgress } from "@/lib/progress";

// ─── Tier helpers ────────────────────────────────────────────────────────────

function scoreToTier(score: number): DifficultyTier {
  if (score >= 80) return DifficultyTier.ADVANCED;
  if (score >= 50) return DifficultyTier.AVERAGE;
  return DifficultyTier.POOR;
}

function tierToPoints(tier: DifficultyTier): number {
  switch (tier) {
    case DifficultyTier.ADVANCED:
      return 10;
    case DifficultyTier.AVERAGE:
      return 5;
    case DifficultyTier.POOR:
      return 0;
  }
}

// ─── Route handler ───────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  try {
    // ── 0. Authenticate ───────────────────────────────────────────────
    let currentUser;
    try {
      currentUser = await requireUser();
    } catch (err) {
      if (err instanceof AuthError) {
        return NextResponse.json({ error: err.message }, { status: 401 });
      }
      throw err;
    }
    const userId = currentUser.id;

    // ── 1. Parse & validate request body ───────────────────────────────
    const body = await req.json();
    const { quizId, answers } = body as {
      quizId?: string;
      answers?: { questionId: string; selectedIndex: number }[];
    };

    if (!quizId || typeof quizId !== "string" || !quizId.trim()) {
      return NextResponse.json(
        { error: "Missing or invalid 'quizId'." },
        { status: 400 },
      );
    }

    if (
      !Array.isArray(answers) ||
      answers.length === 0 ||
      !answers.every(
        (a) =>
          a !== null &&
          typeof a === "object" &&
          typeof a.questionId === "string" &&
          Number.isInteger(a.selectedIndex),
      )
    ) {
      return NextResponse.json(
        {
          error:
            "'answers' must be a non-empty array of { questionId, selectedIndex }.",
        },
        { status: 400 },
      );
    }

    // ── 2. Fetch quiz with correct answers from DB ─────────────────────
    const quiz = await prisma.quiz.findUnique({
      where: { id: quizId },
      include: {
        questions: { select: { id: true, correctIndex: true } },
        chapter: {
          select: {
            subjectId: true,
            subject: { select: { ownerId: true } },
          },
        },
      },
    });

    if (!quiz) {
      return NextResponse.json(
        { error: `Quiz '${quizId}' not found.` },
        { status: 404 },
      );
    }

    // ── 2b. Ownership check ────────────────────────────────────────────
    if (
      !(await canAccessSubject(userId, {
        id: quiz.chapter.subjectId,
        ownerId: quiz.chapter.subject.ownerId,
      }))
    ) {
      return NextResponse.json(
        { error: "You do not have access to this quiz." },
        { status: 403 },
      );
    }

    // Match answers to questions by id so scoring never depends on order.
    const selectedByQuestion = new Map(
      answers.map((a) => [a.questionId, a.selectedIndex]),
    );

    if (
      selectedByQuestion.size !== answers.length ||
      answers.length !== quiz.questions.length ||
      !quiz.questions.every((q) => selectedByQuestion.has(q.id))
    ) {
      return NextResponse.json(
        {
          error: `Expected exactly one answer for each of the ${quiz.questions.length} questions in this quiz.`,
        },
        { status: 400 },
      );
    }

    // ── 3. Score server-side ───────────────────────────────────────────
    const totalQuestions = quiz.questions.length;
    const correctCount = quiz.questions.reduce((count, question) => {
      return (
        count +
        (question.correctIndex === selectedByQuestion.get(question.id) ? 1 : 0)
      );
    }, 0);
    const score = Math.round((correctCount / totalQuestions) * 100);

    // ── 4. Map score → tier → points ───────────────────────────────────
    const tier = scoreToTier(score);
    const pointsAwarded = tierToPoints(tier);

    // ── 5-7. Persist everything in a transaction ───────────────────────
    const subjectId = quiz.chapter.subjectId;

    const [attempt, , updatedUser] = await prisma.$transaction([
      // 5. Write QuizAttempt row
      prisma.quizAttempt.create({
        data: {
          quizId,
          userId,
          score,
          tierResult: tier,
          answers: answers,
        },
      }),

      // 6. Upsert StudentProgress for this user + subject
      prisma.studentProgress.upsert({
        where: {
          userId_subjectId: { userId, subjectId },
        },
        create: {
          userId,
          subjectId,
          currentTier: tier,
          percentComplete: 0,
        },
        update: {
          currentTier: tier,
        },
      }),

      // 7. Award points to User
      prisma.user.update({
        where: { id: userId },
        data: { points: { increment: pointsAwarded } },
      }),
    ]);

    const percentComplete = await computeSubjectPercentComplete(
      userId,
      subjectId,
    );
    await upsertSubjectProgress(userId, subjectId, percentComplete);

    // ── 8. Return results ──────────────────────────────────────────────
    return NextResponse.json(
      {
        score,
        tier,
        pointsAwarded,
        totalPoints: updatedUser.points,
        attemptId: attempt.id,
        percentComplete,
        subjectId,
      },
      { status: 200 },
    );
  } catch (err: unknown) {
    console.error("[quiz/submit] Unhandled error:", err);
    const message =
      err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

