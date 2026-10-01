import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export function createMiddlewareClient(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set(name, value);
          });
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => {
            supabaseResponse.cookies.set(name, value, options);
          });
        },
      },
    },
  );

  return { supabase, supabaseResponse };
}

export type UserRole = "STUDENT" | "TEACHER";

// Reads app_metadata, which only the server (service role) can set.
// user_metadata must not be trusted: users can edit it themselves.
export function getRoleFromUser(user: {
  app_metadata?: Record<string, unknown>;
}): UserRole | null {
  const role = user.app_metadata?.role;
  if (role === "STUDENT" || role === "TEACHER") {
    return role;
  }
  return null;
}
