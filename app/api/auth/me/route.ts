import { NextResponse } from "next/server";
import { requireUser, AuthError } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const user = await requireUser();

    const latestProgress = await prisma.studentProgress.findFirst({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      select: { currentTier: true },
    });

    let currentTier: string;
    if (latestProgress?.currentTier) {
      currentTier = latestProgress.currentTier;
    } else if (user.points >= 80) {
      currentTier = "ADVANCED";
    } else if (user.points >= 40) {
      currentTier = "AVERAGE";
    } else {
      currentTier = "POOR";
    }

    return NextResponse.json({
      id: user.id,
      role: user.role,
      name: user.name,
      branch: user.branch ?? null,
      yearOfStudy: user.yearOfStudy ?? null,
      collegeName: user.collegeName ?? null,
      points: user.points ?? 0,
      currentTier,
    }, { status: 200 });

  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: 401 }
      );
    }

    return NextResponse.json(
      { error: "An unexpected error occurred." },
      { status: 500 }
    );
  }
}
