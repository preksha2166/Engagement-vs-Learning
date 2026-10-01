import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { internalError } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";

/**
 * Teacher accounts require the TEACHER_SIGNUP_CODE from the server env.
 * If it is not configured, teacher signup is disabled entirely.
 */
function isValidTeacherCode(submitted: unknown): boolean {
  const expected = process.env.TEACHER_SIGNUP_CODE;
  if (!expected || typeof submitted !== "string") return false;

  const a = Buffer.from(submitted.trim());
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { email, password, name, gender, age, yearOfStudy, branch, collegeName, role, teacherCode } = body;

    // Validation
    if (!email || !password || !name) {
      return NextResponse.json(
        { error: "Email, password, and name are required." },
        { status: 400 }
      );
    }
    
    if (password.length < 6) {
      return NextResponse.json(
        { error: "Password must be at least 6 characters long." },
        { status: 400 }
      );
    }

    if (role !== "STUDENT" && role !== "TEACHER") {
      return NextResponse.json(
        { error: "Invalid role specified." },
        { status: 400 }
      );
    }

    if (role === "TEACHER" && !isValidTeacherCode(teacherCode)) {
      return NextResponse.json(
        { error: "Invalid teacher access code." },
        { status: 403 }
      );
    }

    const supabase = createAdminClient();

    // Create auth user in Supabase via admin. The role goes in app_metadata,
    // which only the service role can write; user_metadata is user-editable.
    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name },
      app_metadata: { role }
    });

    if (authError) {
      return NextResponse.json({ error: authError.message }, { status: 400 });
    }

    if (!authData.user) {
      return NextResponse.json({ error: "Failed to create user in Auth provider." }, { status: 500 });
    }

    // Insert into Prisma
    const dbUser = await prisma.user.create({
      data: {
        authId: authData.user.id,
        role: role,
        name: name,
        gender: gender || null,
        age: age ? parseInt(age) : null,
        yearOfStudy: yearOfStudy || null,
        branch: branch || null,
        collegeName: collegeName || null,
      },
    });

    return NextResponse.json(
      { success: true, role: dbUser.role },
      { status: 201 }
    );
  } catch (error: unknown) {
    return internalError("auth/signup", error);
  }
}
