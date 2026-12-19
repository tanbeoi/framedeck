import type { NextRequest } from "next/server";
import { collectionRequest, isUuid } from "@/server/collection-request";
import { createAdminSupabase } from "@/server/supabase/admin";
import { reservation } from "@/server/uploads/reservations";
import { UploadError } from "@/server/uploads/manifest";
import { removeUploadObjects } from "@/server/uploads/storage";
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ uploadId: string }> },
) {
  const auth = await collectionRequest(request, true);
  if (!auth.ok) return auth.response;
  const { user, reply } = auth;
  const { uploadId } = await params;
  if (!isUuid(uploadId)) return reply({ error: "Upload not found." }, 404);
  try {
    const item = await reservation(user.id, uploadId);
    const result = await createAdminSupabase().rpc("cancel_photo_upload", {
      p_owner_id: user.id,
      p_upload_id: uploadId,
    });
    if (result.error)
      throw new UploadError("Could not cancel the upload. Please retry.", 503);
    if (!result.data) return reply({ photoId: item.id, ready: true });
    await removeUploadObjects(item, true);
    return reply({ cancelled: true });
  } catch (error) {
    return error instanceof UploadError
      ? reply({ error: error.message }, error.status)
      : reply(
          { error: "Cleanup is temporarily unavailable; it can be retried." },
          503,
        );
  }
}
