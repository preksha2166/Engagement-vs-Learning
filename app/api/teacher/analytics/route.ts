import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, AuthError } from "@/lib/auth";

// ─── Route handler ───────────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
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

    if (currentUser.role !== "TEACHER") {
      return NextResponse.json(
        { error: "Only teachers can view analytics." },
        { status: 403 },
      );
    }

    const teacherId = currentUser.id;

    // ── Fetch all subjects owned by this teacher ───────────────────────
    const teacherSubjects = await prisma.subject.findMany({
      where: { ownerId: teacherId },
      select: { id: true, name: true },
    });

    const subjectIds = teacherSubjects.map((s) => s.id);

    if (subjectIds.length === 0) {
      return NextResponse.json(
        { students: [], subjectAverages: [] },
        { status: 200 },
      );
    }

    // ── Query StudentProgress joined with User and Subject ─────────────
    const progressRows = await prisma.studentProgress.findMany({
      where: { subjectId: { in: subjectIds } },
      include: {
        user: { select: { id: true, name: true } },
        subject: { select: { name: true } },
      },
      orderBy: [{ subjectId: "asc" }, { userId: "asc" }],
    });

    // ── For each student+subject, fetch their latest quiz score ────────
    const students = await Promise.all(
      progressRows.map(async (row) => {
        // Find the latest QuizAttempt for this user in any quiz
        // belonging to this subject's chapters
        const latestAttempt = await prisma.quizAttempt.findFirst({
          where: {
            userId: row.userId,
            quiz: {
              chapter: { subjectId: row.subjectId },
            },
          },
          orderBy: { createdAt: "desc" },
          select: { score: true },
        });

        return {
          name: row.user.name,
          subject: row.subject.name,
          percentComplete: row.percentComplete,
          currentTier: row.currentTier,
          latestScore: latestAttempt?.score ?? null,
        };
      }),
    );

    // ── Compute average quiz score per subject ─────────────────────────
    const subjectAverages = await Promise.all(
      teacherSubjects.map(async (subject) => {
        const attempts = await prisma.quizAttempt.findMany({
          where: {
            quiz: {
              chapter: { subjectId: subject.id },
            },
          },
          select: { score: true },
        });

        const averageScore =
          attempts.length > 0
            ? Math.round(
                attempts.reduce((sum, a) => sum + a.score, 0) /
                  attempts.length,
              )
            : 0;

        return {
          subject: subject.name,
          averageScore,
        };
      }),
    );

    return NextResponse.json(
      { students, subjectAverages },
      { status: 200 },
    );
  } catch (err: unknown) {
    console.error("[teacher/analytics] Unhandled error:", err);
    const message =
      err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

