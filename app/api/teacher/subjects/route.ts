import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, AuthError } from "@/lib/auth";
import { internalError } from "@/lib/api-errors";

// ─── Route handler ───────────────────────────────────────────────────────────

export async function GET() {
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
        { error: "Only teachers can view their courses." },
        { status: 403 },
      );
    }

    const subjects = await prisma.subject.findMany({
      where: { ownerId: currentUser.id },
      select: {
        id: true,
        name: true,
        joinCode: true,
        _count: { select: { chapters: true, enrollments: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(
      {
        subjects: subjects.map(({ _count, ...subject }) => ({
          ...subject,
          chapterCount: _count.chapters,
          studentCount: _count.enrollments,
        })),
      },
      { status: 200 },
    );
  } catch (err: unknown) {
    return internalError("teacher/subjects", err);
  }
}
