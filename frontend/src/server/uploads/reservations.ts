import "server-only";
import { createAdminSupabase } from "@/server/supabase/admin";
import type { UploadReservation } from "@/lib/upload-photo-types";
import { UploadError } from "./manifest";
export async function reservation(ownerId: string, id: string) {
  const { data, error } = await createAdminSupabase().rpc("get_photo_upload", {
    p_owner_id: ownerId,
    p_upload_id: id,
  });
  if (error)
    throw new UploadError(
      "Upload details could not be loaded. Please retry.",
      503,
    );
  if (!data) throw new UploadError("Upload not found.", 404);
  return data as unknown as UploadReservation;
}
export function databaseUploadError(code: string) {
  if (code === "42501" || code === "P0002")
    return new UploadError("The upload destination is not available.", 404);
  if (code === "23503")
    return new UploadError(
      "The destination folder no longer exists. Choose another location.",
      409,
    );
  if (code === "22023")
    return new UploadError(
      "This upload expired or was cancelled. Try again.",
      410,
    );
  if (code === "PGRST202")
    return new UploadError(
      "The upload database migration needs to be applied.",
      503,
    );
  return new UploadError(
    "The photo could not be saved. Retry to check its status.",
    503,
  );
}
