import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";

/**
 * Reads the Supabase Auth session from cookies (server-side) and
 * resolves the internal Prisma `User` record.
 *
 * Returns `null` if the user is not authenticated or has no matching
 * row in the User table.
 */
export async function getCurrentUser() {
  const supabase = await createClient();
  const {
    data: { user: authUser },
    error,
  } = await supabase.auth.getUser();

  if (error || !authUser) {
    return null;
  }

  // Map the Supabase auth UID to our internal User record
  const dbUser = await prisma.user.findUnique({
    where: { authId: authUser.id },
    select: {
      id: true,
      authId: true,
      role: true,
      name: true,
      yearOfStudy: true,
      branch: true,
      collegeName: true,
      points: true,
    },
  });

  return dbUser;
}

/**
 * Same as `getCurrentUser()` but throws a structured error object
 * suitable for returning directly from a Next.js route handler.
 *
 * Use this in API routes where an unauthenticated request should
 * always be rejected.
 */
export async function requireUser() {
  const user = await getCurrentUser();

  if (!user) {
    throw new AuthError("Not authenticated — please sign in.");
  }

  return user;
}

export class AuthError extends Error {
  public status = 401;
  constructor(message: string) {
    super(message);
    this.name = "AuthError";
  }
}
