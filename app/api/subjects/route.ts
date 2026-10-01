import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, AuthError } from "@/lib/auth";

// ─── Route handler ───────────────────────────────────────────────────────────

export async function GET() {
  try {
    const user = await requireUser();

    // Subjects the user owns or is enrolled in, with full tree
    const subjects = await prisma.subject.findMany({
      where: {
        OR: [
          { ownerId: user.id },
          { enrollments: { some: { userId: user.id } } },
        ],
      },
      include: {
        owner: { select: { name: true } },
        chapters: {
          orderBy: { orderIndex: "asc" },
          include: {
            subtopics: {
              orderBy: { orderIndex: "asc" },
              include: {
                completions: {
                  where: { userId: user.id },
                  select: { userId: true },
                },
              },
            },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json(
      {
        subjects: subjects.map(({ owner, chapters, joinCode: _joinCode, ...subject }) => ({
          ...subject,
          enrolled: subject.ownerId !== user.id,
          teacherName: subject.ownerId !== user.id ? owner.name : null,
          chapters: chapters.map((chapter) => ({
            ...chapter,
            subtopics: chapter.subtopics.map(({ completions, ...subtopic }) => ({
              ...subtopic,
              completed: completions.length > 0,
            })),
          })),
        })),
      },
      { status: 200 },
    );
  } catch (err: unknown) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[subjects] Unhandled error:", err);
    const message =
      err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
