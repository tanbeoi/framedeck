import type { NextRequest } from "next/server";
import { collectionRequest, isUuid } from "@/server/collection-request";
import { createAdminSupabase } from "@/server/supabase/admin";
import {
  reservation,
  databaseUploadError,
} from "@/server/uploads/reservations";
import { UploadError } from "@/server/uploads/manifest";
import {
  verifyAndPublish,
  removeUploadObjects,
} from "@/server/uploads/storage";
export const maxDuration = 60;
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ uploadId: string }> },
) {
  const auth = await collectionRequest(request, true);
  if (!auth.ok) return auth.response;
  const { user, reply } = auth;
  const { uploadId } = await params;
  if (!isUuid(uploadId)) return reply({ error: "Upload not found." }, 404);
  let item;
  try {
    item = await reservation(user.id, uploadId);
    if (item.status === "ready") return reply({ photoId: item.id });
    if (item.status !== "pending" || Date.parse(item.expires_at) <= Date.now())
      throw new UploadError("Upload expired or cancelled. Try again.", 410);
    await verifyAndPublish(item);
    const { data, error } = await createAdminSupabase().rpc(
      "finish_photo_upload",
      { p_owner_id: user.id, p_upload_id: uploadId },
    );
    if (error) throw databaseUploadError(error.code);
    // Staging cleanup failure must not turn a successful save into a failed upload.
    try {
      await removeUploadObjects(item);
    } catch {
      /* housekeeping can retry */
    }
    return reply({ photoId: data });
  } catch (error) {
    if (item) {
      try {
        const current = await reservation(user.id, uploadId);
        if (current.status === "ready") return reply({ photoId: current.id });
        const terminal =
          error instanceof UploadError &&
          [400, 404, 410].includes(error.status);
        if (terminal || current.status === "cancelled") {
          const cancelled = await createAdminSupabase().rpc(
            "cancel_photo_upload",
            { p_owner_id: user.id, p_upload_id: uploadId },
          );
          if (cancelled.data) await removeUploadObjects(current, true);
        }
      } catch {
        /* ambiguous errors keep reservation and objects available for retry */
      }
    }
    return error instanceof UploadError
      ? reply(
          { error: error.message, restart: [400, 410].includes(error.status) },
          error.status,
        )
      : reply(
          {
            error:
              "Could not verify and save the photo. Retry to check the upload.",
          },
          503,
        );
  }
}
