import type { NextRequest } from "next/server";
import { DeleteObjectsCommand } from "@aws-sdk/client-s3";
import { collectionRequest, isUuid } from "@/server/collection-request";
import { createAdminSupabase } from "@/server/supabase/admin";
import { storage } from "@/server/uploads/storage";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> },
) {
  const auth = await collectionRequest(request, true);
  if (!auth.ok) return auth.response;
  const { projectId } = await context.params;
  const body = await request.json().catch(() => null);
  const decisions = ["REJECTED", "SELECTED", "UNREVIEWED"];
  if (
    !isUuid(projectId) ||
    !body ||
    (body.folderId !== null &&
      (typeof body.folderId !== "string" || !isUuid(body.folderId))) ||
    !(
      decisions.includes(body.action) ||
      (body.action === "DELETE" && body.confirmed === true)
    ) ||
    !Array.isArray(body.items) ||
    !body.items.length ||
    !body.items.every(
      (item: { id?: string; status?: string } | null) =>
        item &&
        typeof item.id === "string" &&
        isUuid(item.id) &&
        decisions.includes(item.status ?? ""),
    )
  ) {
    return auth.reply(
      { error: "Invalid photo action or missing deletion confirmation." },
      400,
    );
  }
  const admin = createAdminSupabase();
  const { data, error } = await admin.rpc("cull_photos", {
    p_owner_id: auth.user.id,
    p_project_id: projectId,
    p_folder_id: body.folderId,
    p_action: body.action,
    p_items: body.items,
  });
  if (error) {
    if (error.code === "42501")
      return auth.reply({ error: "Project unavailable." }, 404);
    if (error.code === "40001")
      return auth.reply(
        {
          error:
            "These photos have changed. Review the refreshed list and try again.",
        },
        409,
      );
    return auth.reply(
      {
        error: "Could not save the photo action. Refresh to check its status.",
      },
      503,
    );
  }
  const job = data as { jobId: string | null; keys: string[] };
  if (job.jobId) {
    try {
      const { client, bucket } = storage();
      for (let i = 0; i < job.keys.length; i += 1000) {
        const result = await client.send(
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: {
              Objects: job.keys.slice(i, i + 1000).map((Key) => ({ Key })),
            },
          }),
        );
        if (result.Errors?.length) throw Error("Incomplete cleanup");
      }
      const result = await admin.rpc("finish_photo_deletion", {
        p_job_id: job.jobId,
      });
      if (result.error) throw Error("Cleanup confirmation failed");
    } catch {
      return auth.reply({ cleanupPending: true }, 202);
    }
  }
  return auth.reply({ ok: true });
}
