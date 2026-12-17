import type { NextRequest } from "next/server";
import { collectionRequest, isUuid } from "@/server/collection-request";
import { getProject } from "@/server/projects";

type Context = { params: Promise<{ projectId: string }> };
async function handle(
  request: NextRequest,
  context: Context,
  deleting: boolean,
) {
  const auth = await collectionRequest(request, deleting);
  if (!auth.ok) return auth.response;
  const { supabase, user, reply } = auth;
  const { projectId } = await context.params;
  if (!isUuid(projectId)) return reply({ error: "Project not found." }, 404);
  const { data: project, error } = await getProject(
    supabase,
    user.id,
    projectId,
  );
  if (error)
    return reply({ error: "The project could not be loaded. Try again." }, 503);
  if (!project) return reply({ error: "Project not found." }, 404);
  if (!deleting) return reply({ project });
  // The DB function locks the project and refuses deletion if any photos exist.
  const result = await supabase.rpc("delete_empty_project", {
    p_project_id: projectId,
  });
  if (result.error) {
    const code = result.error.code;
    return reply(
      {
        error:
          code === "23503"
            ? "This project contains photos. Photo and storage cleanup is not available yet; the project was not deleted."
            : code === "P0002"
              ? "Project not found."
              : "The project could not be deleted. Check that the latest migration is applied, then try again.",
      },
      code === "23503" ? 409 : code === "P0002" ? 404 : 503,
    );
  }
  return reply({ deleted: true });
}
export function GET(request: NextRequest, context: Context) {
  return handle(request, context, false);
}
export function DELETE(request: NextRequest, context: Context) {
  return handle(request, context, true);
}
