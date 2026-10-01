import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { email, password, name, gender, age, yearOfStudy, branch, collegeName, role } = body;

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

    const supabase = createAdminClient();

    // Create auth user in Supabase via admin
    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name, role }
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
  } catch (error: any) {
    console.error("Signup API error:", error);
    return NextResponse.json(
      { error: error.message || "An unexpected error occurred during signup." },
      { status: 500 }
    );
  }
}
