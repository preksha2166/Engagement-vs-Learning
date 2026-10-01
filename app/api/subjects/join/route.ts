import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, AuthError } from "@/lib/auth";
import { normalizeJoinCode } from "@/lib/access";
import {
  computeSubjectPercentComplete,
  upsertSubjectProgress,
} from "@/lib/progress";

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

    if (currentUser.role !== "STUDENT") {
      return NextResponse.json(
        { error: "Only students can join a class." },
        { status: 403 },
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawCode = (body as { code?: unknown }).code;

    if (typeof rawCode !== "string" || !normalizeJoinCode(rawCode)) {
      return NextResponse.json(
        { error: "Enter the join code your teacher gave you." },
        { status: 400 },
      );
    }

    const subject = await prisma.subject.findUnique({
      where: { joinCode: normalizeJoinCode(rawCode) },
      select: { id: true, name: true },
    });

    if (!subject) {
      return NextResponse.json(
        { error: "No class found with that code." },
        { status: 404 },
      );
    }

    await prisma.enrollment.upsert({
      where: {
        userId_subjectId: { userId: currentUser.id, subjectId: subject.id },
      },
      create: { userId: currentUser.id, subjectId: subject.id },
      update: {},
    });

    // Creates the progress row so the student shows up in teacher analytics
    // straight away, not only after their first quiz.
    const percentComplete = await computeSubjectPercentComplete(
      currentUser.id,
      subject.id,
    );
    await upsertSubjectProgress(currentUser.id, subject.id, percentComplete);

    return NextResponse.json(
      { subjectId: subject.id, name: subject.name },
      { status: 200 },
    );
  } catch (err: unknown) {
    console.error("[subjects/join] Unhandled error:", err);
    const message =
      err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
