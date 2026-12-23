import { requestOrigin } from "@/server/request-origin";
import { NextResponse, type NextRequest } from "next/server";
import { createRouteSupabase } from "@/server/supabase/server";

export async function GET(request: NextRequest) {
  const response = NextResponse.redirect(
    new URL("/dashboard", requestOrigin(request)),
    303,
  );
  response.headers.set("Cache-Control", "private, no-store");
  const code = request.nextUrl.searchParams.get("code");
  // Fixed destination: never redirect to an untrusted next/return URL.
  if (code && code.length <= 4096) {
    try {
      const { error } = await createRouteSupabase(
        request,
        response,
      ).auth.exchangeCodeForSession(code);
      if (!error) return response;
    } catch {
      /* Display a useful, non-sensitive recovery message below. */
    }
  }
  response.headers.set(
    "Location",
    new URL("/sign-in?error=confirmation", requestOrigin(request)).href,
  );
  return response;
}
