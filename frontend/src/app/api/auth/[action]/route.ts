import { requestOrigin } from "@/server/request-origin";
import { NextResponse, type NextRequest } from "next/server";
import { createRouteSupabase } from "@/server/supabase/server";

const redirect = (request: NextRequest, path: string) => {
  const response = NextResponse.redirect(new URL(path, requestOrigin(request)), 303);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
};

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ action: string }> },
) {
  const { action } = await context.params;
  if (!["sign-in", "sign-up", "sign-out"].includes(action))
    return new NextResponse(null, { status: 404 });
  // Reject cross-site cookie writes; native forms supply Origin.
  if (request.headers.get("origin") !== requestOrigin(request)) {
    return new NextResponse("Invalid request origin", { status: 403 });
  }
  const destination = action === "sign-up" ? "/sign-up" : "/sign-in";
  const response = redirect(request, "/dashboard");
  try {
    const supabase = createRouteSupabase(request, response);
    if (action === "sign-out") {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      response.headers.set(
        "Location",
        new URL(
          error ? "/dashboard?error=sign-out" : "/sign-in?message=signed-out",
          requestOrigin(request),
        ).href,
      );
      return response;
    }
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return redirect(request, `${destination}?error=invalid`);
    }
    const email = form.get("email");
    const password = form.get("password");
    const name = form.get("name");
    if (
      typeof email !== "string" ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof password !== "string" ||
      !password ||
      password.length > 1024 ||
      (action === "sign-up" &&
        (password.length < 8 ||
          typeof name !== "string" ||
          !name.trim() ||
          name.trim().length > 200))
    ) {
      return redirect(request, `${destination}?error=invalid`);
    }
    const { error, data } =
      action === "sign-in"
        ? await supabase.auth.signInWithPassword({
            email: email.trim(),
            password,
          })
        : await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: {
              data: { name: (name as string).trim() },
              emailRedirectTo: new URL("/auth/callback", requestOrigin(request)).href,
            },
          });
    if (error) {
      const code =
        error.status === 429
          ? "rate-limit"
          : action === "sign-in"
            ? "credentials"
            : "signup";
      response.headers.set(
        "Location",
        new URL(`${destination}?error=${code}`, requestOrigin(request)).href,
      );
    } else if (action === "sign-up" && !data.session) {
      response.headers.set(
        "Location",
        new URL("/sign-in?message=check-email", requestOrigin(request)).href,
      );
    }
    return response;
  } catch {
    return redirect(request, `${destination}?error=unavailable`);
  }
}
