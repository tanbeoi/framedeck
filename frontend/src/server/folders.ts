import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
const columns =
  "id, project_id, parent_folder_id, name, created_at, updated_at";

export function listFolders(
  supabase: SupabaseClient<Database>,
  projectId: string,
  parentId: string | null = null,
) {
  const query = supabase
    .from("folders")
    .select(columns)
    .eq("project_id", projectId);
  return (
    parentId
      ? query.eq("parent_folder_id", parentId)
      : query.is("parent_folder_id", null)
  )
    .order("name")
    .order("id")
    .limit(100);
}
export function getFolder(
  supabase: SupabaseClient<Database>,
  projectId: string,
  folderId: string,
) {
  return supabase
    .from("folders")
    .select(columns)
    .eq("project_id", projectId)
    .eq("id", folderId)
    .maybeSingle();
}
export function listLocationPhotos(
  supabase: SupabaseClient<Database>,
  projectId: string,
  folderId: string | null,
) {
  const query = supabase
    .from("photos")
    .select(
      "id, original_filename, folder_id, original_width, original_height, upload_quality, media_assets(asset_type,storage_path,width,height)",
    )
    .eq("project_id", projectId);
  return (
    folderId ? query.eq("folder_id", folderId) : query.is("folder_id", null)
  )
    .order("position")
    .order("id")
    .limit(100);
}
export async function folderAncestors(
  supabase: SupabaseClient<Database>,
  projectId: string,
  folder: NonNullable<Awaited<ReturnType<typeof getFolder>>["data"]>,
) {
  const result = [folder];
  const seen = new Set([folder.id]);
  let parent = folder.parent_folder_id;
  while (parent) {
    if (seen.has(parent)) throw new Error("Invalid folder hierarchy");
    seen.add(parent);
    const { data, error } = await getFolder(supabase, projectId, parent);
    if (error || !data) throw new Error("Folder path could not be loaded");
    result.unshift(data);
    parent = data.parent_folder_id;
  }
  return result;
}
