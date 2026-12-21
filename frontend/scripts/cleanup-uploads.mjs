// Operator maintenance. Deletes only expired upload objects identified by the DB.
import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { S3Client, DeleteObjectCommand } from "@aws-sdk/client-s3";
let local = {};
try {
  local = parseEnv(await readFile(".env.local", "utf8"));
} catch {}
const env = { ...local, ...process.env };
for (const name of [
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "R2_BUCKET_NAME",
  "R2_ENDPOINT",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
])
  if (!env[name]) throw new Error(`Missing ${name}`);
const admin = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SECRET_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
const r2 = new S3Client({
  region: "auto",
  endpoint: env.R2_ENDPOINT,
  forcePathStyle: true,
  credentials: {
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  },
  requestChecksumCalculation: "WHEN_REQUIRED",
});
let cleaned = 0;
try {
  const pending = await admin.rpc("pending_photo_deletions");
  if (pending.error) throw new Error("Could not load pending photo deletions.");
  for (const job of pending.data) {
    for (const key of job.keys)
      await r2.send(
        new DeleteObjectCommand({ Bucket: env.R2_BUCKET_NAME, Key: key }),
      );
    const ack = await admin.rpc("finish_photo_deletion", {
      p_job_id: job.jobId,
    });
    if (ack.error)
      throw new Error("Could not confirm photo deletion. Safe to retry.");
  }
  const { data, error } = await admin.rpc("expired_photo_uploads");
  if (error) throw new Error("Could not obtain expired upload reservations.");
  for (const item of data ?? []) {
    for (const asset of item.manifest.assets) {
      const tail = `${item.owner_id}/${item.project_id}/${item.id}/${asset.assetType.toLowerCase()}.jpg`;
      await r2.send(
        new DeleteObjectCommand({
          Bucket: env.R2_BUCKET_NAME,
          Key: `uploads/${tail}`,
        }),
      );
      if (item.status === "cancelled")
        await r2.send(
          new DeleteObjectCommand({
            Bucket: env.R2_BUCKET_NAME,
            Key: `photos/${tail}`,
          }),
        );
    }
    const result = await admin.rpc("mark_photo_upload_cleaned", {
      p_upload_id: item.id,
    });
    if (result.error)
      throw new Error("Could not record upload cleanup. Safe to rerun.");
    cleaned++;
  }
  console.log(
    `Cleaned ${cleaned} expired upload reservation(s). Completed photo objects were preserved.`,
  );
} finally {
  r2.destroy();
}
