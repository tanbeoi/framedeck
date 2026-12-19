import type { NextRequest } from "next/server";
import type { Json } from "@/types/database";
import { collectionRequest, isUuid } from "@/server/collection-request";
import { createAdminSupabase } from "@/server/supabase/admin";
import { getProject } from "@/server/projects";
import { getFolder } from "@/server/folders";
import {
  parseManifest,
  uploadJson,
  UploadError,
} from "@/server/uploads/manifest";
import { storage, uploadLinks } from "@/server/uploads/storage";
import { databaseUploadError } from "@/server/uploads/reservations";
import type { UploadReservation } from "@/lib/upload-photo-types";
export async function POST(request: NextRequest) {
  const auth = await collectionRequest(request, true);
  if (!auth.ok) return auth.response;
  const { supabase, user, reply } = auth;
  try {
    const body = await uploadJson(request);
    if (typeof body?.id !== "string" || !isUuid(body.id))
      throw new UploadError("Use a valid upload identifier.");
    const manifest = parseManifest(body.manifest);
    const project = await getProject(supabase, user.id, manifest.projectId);
    if (project.error)
      throw new UploadError(
        "Project could not be checked. Retry shortly.",
        503,
      );
    if (!project.data) throw new UploadError("Project not found.", 404);
    if (manifest.folderId) {
      const folder = await getFolder(
        supabase,
        manifest.projectId,
        manifest.folderId,
      );
      if (folder.error)
        throw new UploadError("Folder could not be checked.", 503);
      if (!folder.data)
        throw new UploadError("Folder not found in this project.", 404);
    }
    storage();
    const { data, error } = await createAdminSupabase().rpc(
      "start_photo_upload",
      {
        p_owner_id: user.id,
        p_upload_id: body.id,
        p_manifest: manifest as unknown as Json,
      },
    );
    if (error) throw databaseUploadError(error.code);
    const item = data as unknown as UploadReservation;
    if (item.status === "ready") return reply({ id: item.id, ready: true });
    return reply({ id: item.id, uploads: await uploadLinks(item) }, 201);
  } catch (error) {
    return error instanceof UploadError
      ? reply(
          { error: error.message, restart: error.status === 410 },
          error.status,
        )
      : reply(
          {
            error:
              "Upload preparation is temporarily unavailable. Please retry.",
          },
          503,
        );
  }
}
