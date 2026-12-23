import { requestOrigin } from "@/server/request-origin";
import { NextResponse, type NextRequest } from "next/server";
import { createRouteSupabase } from "@/server/supabase/server";
import { createProject, listProjects } from "@/server/projects";

async function handle(request: NextRequest, creating: boolean) {
  const cookies = new NextResponse(null, {
    headers: { "Cache-Control": "private, no-store" },
  });
  const reply = (body: unknown, status = 200) =>
    NextResponse.json(body, { status, headers: cookies.headers });
  if (creating && request.headers.get("origin") !== requestOrigin(request)) {
    return reply({ error: "This request must come from FrameDeck." }, 403);
  }
  try {
    const supabase = createRouteSupabase(request, cookies);
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError && (authError.status ?? 0) >= 500)
      return reply(
        {
          error:
            "Authentication is temporarily unavailable. Try again shortly.",
        },
        503,
      );
    if (authError || !user)
      return reply({ error: "Please sign in to access your projects." }, 401);
    if (!creating) {
      const { data, error } = await listProjects(supabase, user.id);
      if (error)
        return reply(
          { error: "Your projects could not be loaded. Please try again." },
          503,
        );
      return reply({ projects: data });
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return reply(
        { error: "Send a valid project name and description." },
        400,
      );
    }
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const description =
      body?.description === undefined
        ? ""
        : typeof body.description === "string"
          ? body.description.trim()
          : null;
    if (
      !name ||
      name.length > 200 ||
      description === null ||
      description.length > 10000
    ) {
      return reply(
        {
          error:
            "Use a project name of 1–200 characters and a description up to 10,000 characters.",
        },
        400,
      );
    }
    // Ignore any submitted owner/id; only the verified user determines ownership.
    const { data, error } = await createProject(
      supabase,
      user.id,
      name,
      description,
    );
    if (error)
      return reply(
        {
          error:
            "Your project could not be saved. Your details are still here; please try again.",
        },
        503,
      );
    return reply({ project: data }, 201);
  } catch {
    return reply(
      {
        error:
          "Projects are temporarily unavailable. Please try again shortly.",
      },
      503,
    );
  }
}

export function GET(request: NextRequest) {
  return handle(request, false);
}
export function POST(request: NextRequest) {
  return handle(request, true);
}
