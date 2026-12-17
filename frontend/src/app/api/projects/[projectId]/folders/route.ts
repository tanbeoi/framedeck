import type { NextRequest } from "next/server";
import { collectionRequest, isUuid } from "@/server/collection-request";
import { getProject } from "@/server/projects";
import { getFolder, listFolders } from "@/server/folders";

type Context = { params: Promise<{ projectId: string }> };
async function handle(
  request: NextRequest,
  context: Context,
  creating: boolean,
) {
  const auth = await collectionRequest(request, creating);
  if (!auth.ok) return auth.response;
  const { supabase, user, reply } = auth;
  const { projectId } = await context.params;
  if (!isUuid(projectId)) return reply({ error: "Project not found." }, 404);
  const { data: project, error: projectError } = await getProject(
    supabase,
    user.id,
    projectId,
  );
  if (projectError)
    return reply({ error: "Project could not be loaded." }, 503);
  if (!project) return reply({ error: "Project not found." }, 404);
  if (!creating) {
    const parent = request.nextUrl.searchParams.get("parent_folder_id");
    if (parent && !isUuid(parent))
      return reply({ error: "Invalid parent folder." }, 400);
    if (parent) {
      const target = await getFolder(supabase, projectId, parent);
      if (target.error)
        return reply({ error: "Parent folder could not be loaded." }, 503);
      if (!target.data)
        return reply({ error: "Parent folder not found." }, 404);
    }
    const { data, error } = await listFolders(supabase, projectId, parent);
    return error
      ? reply({ error: "Your folders could not be loaded." }, 503)
      : reply({ folders: data });
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return reply({ error: "Send a valid folder name." }, 400);
  }
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 200)
    return reply({ error: "Use a folder name of 1–200 characters." }, 400);
  const parentId = body?.parent_folder_id ?? null;
  if (parentId !== null && (typeof parentId !== "string" || !isUuid(parentId)))
    return reply({ error: "Invalid parent folder." }, 400);
  if (parentId) {
    const target = await getFolder(supabase, projectId, parentId);
    if (target.error)
      return reply({ error: "Parent folder could not be loaded." }, 503);
    if (!target.data) return reply({ error: "Parent folder not found." }, 404);
  }
  const { data, error } = await supabase
    .from("folders")
    .insert({ project_id: project.id, parent_folder_id: parentId, name })
    .select("id, project_id, parent_folder_id, name, created_at, updated_at")
    .single();
  return error
    ? reply({ error: "Your folder could not be saved. Please try again." }, 503)
    : reply({ folder: data }, 201);
}
export function GET(request: NextRequest, context: Context) {
  return handle(request, context, false);
}
export function POST(request: NextRequest, context: Context) {
  return handle(request, context, true);
}
