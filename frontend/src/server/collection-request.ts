import "server-only";
import { requestOrigin } from "@/server/request-origin";
import { NextResponse, type NextRequest } from "next/server";
import { createRouteSupabase } from "@/server/supabase/server";

export const isUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export async function collectionRequest(request: NextRequest, writing = false) {
  const cookies = new NextResponse(null, {
    headers: { "Cache-Control": "private, no-store" },
  });
  const reply = (body: unknown, status = 200) =>
    NextResponse.json(body, { status, headers: cookies.headers });
  if (writing && request.headers.get("origin") !== requestOrigin(request)) {
    return {
      ok: false as const,
      response: reply({ error: "This request must come from FrameDeck." }, 403),
    };
  }
  try {
    const supabase = createRouteSupabase(request, cookies);
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error && (error.status ?? 0) >= 500)
      return {
        ok: false as const,
        response: reply(
          {
            error:
              "Authentication is temporarily unavailable. Try again shortly.",
          },
          503,
        ),
      };
    if (error || !user)
      return {
        ok: false as const,
        response: reply(
          { error: "Please sign in to manage your projects and folders." },
          401,
        ),
      };
    return { ok: true as const, supabase, user, reply };
  } catch {
    return {
      ok: false as const,
      response: reply(
        {
          error: "Collections are temporarily unavailable. Try again shortly.",
        },
        503,
      ),
    };
  }
}
