import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, AuthError } from "@/lib/auth";
import { canAccessSubject } from "@/lib/access";
import {
  computeSubjectPercentComplete,
  upsertSubjectProgress,
} from "@/lib/progress";

export async function PATCH(
  _req: NextRequest,
  { params }: { params: Promise<{ subtopicId: string }> },
) {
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

    const { subtopicId } = await params;

    if (!subtopicId?.trim()) {
      return NextResponse.json(
        { error: "Missing subtopicId." },
        { status: 400 },
      );
    }

    const subtopic = await prisma.subtopic.findUnique({
      where: { id: subtopicId },
      include: {
        chapter: {
          include: {
            subject: { select: { id: true, ownerId: true } },
          },
        },
      },
    });

    if (!subtopic) {
      return NextResponse.json(
        { error: `Subtopic '${subtopicId}' not found.` },
        { status: 404 },
      );
    }

    if (!(await canAccessSubject(currentUser.id, subtopic.chapter.subject))) {
      return NextResponse.json(
        { error: "You do not have access to this subtopic." },
        { status: 403 },
      );
    }

    await prisma.subtopicCompletion.upsert({
      where: {
        userId_subtopicId: { userId: currentUser.id, subtopicId },
      },
      create: { userId: currentUser.id, subtopicId },
      update: {},
    });

    const subjectId = subtopic.chapter.subject.id;
    const percentComplete = await computeSubjectPercentComplete(
      currentUser.id,
      subjectId,
    );
    await upsertSubjectProgress(currentUser.id, subjectId, percentComplete);

    return NextResponse.json({ completed: true }, { status: 200 });
  } catch (err: unknown) {
    console.error("[subtopic/complete] Unhandled error:", err);
    const message =
      err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
