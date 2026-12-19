import type { NextRequest } from "next/server";
import { collectionRequest, isUuid } from "@/server/collection-request";
import { getProject } from "@/server/projects";
import { signedViewUrl } from "@/server/uploads/storage";
import { UploadError } from "@/server/uploads/manifest";
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string; photoId: string }> },
) {
  const auth = await collectionRequest(request);
  if (!auth.ok) return auth.response;
  const { supabase, user, reply } = auth;
  const { projectId, photoId } = await params;
  const type = request.nextUrl.searchParams.get("type") ?? "THUMBNAIL";
  if (!isUuid(projectId) || !isUuid(photoId))
    return reply({ error: "Photo not found." }, 404);
  if (type !== "THUMBNAIL" && type !== "PREVIEW" && type !== "FULL")
    return reply(
      { error: "Choose a thumbnail, preview or full-quality view." },
      400,
    );
  try {
    const project = await getProject(supabase, user.id, projectId);
    if (project.error)
      throw new UploadError("Project access could not be checked.", 503);
    if (!project.data) return reply({ error: "Photo not found." }, 404);
    const photo = await supabase
      .from("photos")
      .select("id,upload_quality")
      .eq("id", photoId)
      .eq("project_id", projectId)
      .maybeSingle();
    if (photo.error)
      throw new UploadError("Photo access could not be checked.", 503);
    if (!photo.data) return reply({ error: "Photo not found." }, 404);
    const assetType =
      type === "FULL"
        ? photo.data.upload_quality === "ORIGINAL"
          ? "ORIGINAL"
          : "MASTER"
        : type;
    const asset = await supabase
      .from("media_assets")
      .select("storage_path,width,height")
      .eq("photo_id", photoId)
      .eq("asset_type", assetType)
      .maybeSingle();
    if (asset.error)
      throw new UploadError("The photo could not be loaded.", 503);
    if (!asset.data)
      return reply({ error: "This photo preview is unavailable." }, 404);
    return reply({
      url: await signedViewUrl(asset.data.storage_path),
      width: asset.data.width,
      height: asset.data.height,
      expiresAt: Date.now() + 180_000,
    });
  } catch (error) {
    return error instanceof UploadError
      ? reply({ error: error.message }, error.status)
      : reply({ error: "Image access is temporarily unavailable." }, 503);
  }
}
