import type { NextRequest } from "next/server";
import { collectionRequest, isUuid } from "@/server/collection-request";
import { getProject } from "@/server/projects";
import { getFolder } from "@/server/folders";

type Context = { params: Promise<{ projectId: string; folderId: string }> };
async function handle(
  request: NextRequest,
  context: Context,
  operation: "read" | "delete" | "update",
) {
  const auth = await collectionRequest(request, operation !== "read");
  if (!auth.ok) return auth.response;
  const { supabase, user, reply } = auth;
  const { projectId, folderId } = await context.params;
  if (!isUuid(projectId) || !isUuid(folderId))
    return reply({ error: "Folder not found." }, 404);
  const { data: project, error: projectError } = await getProject(
    supabase,
    user.id,
    projectId,
  );
  if (projectError)
    return reply({ error: "Project could not be loaded." }, 503);
  if (!project) return reply({ error: "Folder not found." }, 404);
  const { data: folder, error } = await getFolder(
    supabase,
    projectId,
    folderId,
  );
  if (error) return reply({ error: "Folder could not be loaded." }, 503);
  if (!folder) return reply({ error: "Folder not found." }, 404);
  if (operation === "read") return reply({ folder });
  if (operation === "update") {
    let body;
    try {
      body = await request.json();
    } catch {
      return reply({ error: "Send a folder name or destination." }, 400);
    }
    const changes: { name?: string; parent_folder_id?: string | null } = {};
    if (body?.name !== undefined) {
      if (
        typeof body.name !== "string" ||
        !body.name.trim() ||
        body.name.trim().length > 200
      )
        return reply({ error: "Use a folder name of 1–200 characters." }, 400);
      changes.name = body.name.trim();
    }
    if (
      body &&
      Object.prototype.hasOwnProperty.call(body, "parent_folder_id")
    ) {
      const parent = body.parent_folder_id;
      if (parent !== null && (typeof parent !== "string" || !isUuid(parent)))
        return reply({ error: "Invalid destination folder." }, 400);
      if (parent) {
        const destination = await getFolder(supabase, projectId, parent);
        if (destination.error)
          return reply({ error: "Destination could not be loaded." }, 503);
        if (!destination.data)
          return reply(
            { error: "Destination not found in this project." },
            404,
          );
      }
      changes.parent_folder_id = parent;
    }
    if (!Object.keys(changes).length)
      return reply({ error: "Provide a new name or destination folder." }, 400);
    const updated = await supabase
      .from("folders")
      .update(changes)
      .eq("id", folderId)
      .eq("project_id", projectId)
      .select("id, project_id, parent_folder_id, name, created_at, updated_at")
      .maybeSingle();
    if (updated.error)
      return reply(
        {
          error:
            updated.error.code === "23514"
              ? "A folder cannot be moved into itself or one of its descendants."
              : "The folder could not be changed. Please try again.",
        },
        updated.error.code === "23514" ? 409 : 503,
      );
    return updated.data
      ? reply({ folder: updated.data })
      : reply({ error: "Folder not found." }, 404);
  }
  // Existing foreign keys atomically refuse deletion with photos, children or shares.
  const result = await supabase
    .from("folders")
    .delete()
    .eq("id", folderId)
    .eq("project_id", projectId)
    .select("id")
    .maybeSingle();
  if (result.error)
    return reply(
      {
        error:
          result.error.code === "23503"
            ? "This folder contains photos, nested folders or share links. Remove those first; nothing was deleted."
            : "The folder could not be deleted. Please try again.",
      },
      result.error.code === "23503" ? 409 : 503,
    );
  return result.data
    ? reply({ deleted: true })
    : reply({ error: "Folder not found." }, 404);
}
export function GET(request: NextRequest, context: Context) {
  return handle(request, context, "read");
}
export function DELETE(request: NextRequest, context: Context) {
  return handle(request, context, "delete");
}

export function PATCH(request: NextRequest, context: Context) {
  return handle(request, context, "update");
}
