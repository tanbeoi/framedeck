import "server-only";
import { createHash } from "node:crypto";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  CopyObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { imageSize } from "image-size";
import type {
  UploadAsset,
  UploadAssetType,
  UploadReservation,
} from "@/lib/upload-photo-types";
import { UploadError } from "./manifest";

let cached: { client: S3Client; bucket: string } | undefined;
export function storage() {
  if (cached) return cached;
  const {
    R2_BUCKET_NAME: bucket,
    R2_ENDPOINT: endpoint,
    R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey,
  } = process.env;
  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey)
    throw new UploadError(
      "Image storage is not configured on the server.",
      503,
    );
  const url = new URL(endpoint);
  const localTest =
    process.env.FRAMEDECK_TEST_DIST_DIR &&
    ["localhost", "127.0.0.1"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !localTest) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw new UploadError("Check the server's R2 endpoint setting.", 503);
  cached = {
    client: new S3Client({
      region: "auto",
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      maxAttempts: 2,
      requestHandler: { connectionTimeout: 5000, requestTimeout: 30000 },
    }),
    bucket,
  };
  return cached;
}
export function assetKey(
  item: UploadReservation,
  type: UploadAssetType,
  temporary = false,
) {
  return `${temporary ? "uploads" : "photos"}/${item.owner_id}/${item.project_id}/${item.id}/${type.toLowerCase()}.jpg`;
}
export async function uploadLinks(item: UploadReservation) {
  const { client, bucket } = storage();
  const expiresIn = Math.min(
    300,
    Math.floor((Date.parse(item.expires_at) - Date.now()) / 1000),
  );
  if (expiresIn < 1)
    throw new UploadError("This upload expired. Try again.", 410);
  return Promise.all(
    item.manifest.assets.map(async (asset) => ({
      assetType: asset.assetType,
      url: await getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: bucket,
          Key: assetKey(item, asset.assetType, true),
          ContentType: "image/jpeg",
          ContentLength: asset.byteSize,
        }),
        {
          expiresIn,
          signableHeaders: new Set(["content-type", "content-length"]),
        },
      ),
      headers: { "Content-Type": "image/jpeg" },
    })),
  );
}
async function verifyAsset(item: UploadReservation, asset: UploadAsset) {
  const { client, bucket } = storage(),
    key = assetKey(item, asset.assetType, true);
  let head;
  try {
    head = await client.send(
      new HeadObjectCommand({ Bucket: bucket, Key: key }),
    );
  } catch (error) {
    if (
      (error as { $metadata?: { httpStatusCode: number } }).$metadata
        ?.httpStatusCode === 404
    )
      throw new UploadError("An image file is missing. Retry the upload.", 409);
    throw error;
  }
  if (
    head.ContentLength !== asset.byteSize ||
    head.ContentType?.split(";")[0] !== "image/jpeg" ||
    !head.ETag
  )
    throw new UploadError(
      "An uploaded file does not match its expected size or type.",
    );
  const response = await client.send(
    new GetObjectCommand({ Bucket: bucket, Key: key, IfMatch: head.ETag }),
  );
  if (!response.Body || response.ContentLength !== asset.byteSize)
    throw new UploadError("The uploaded file changed. Try again.", 409);
  const bytes = Buffer.alloc(asset.byteSize);
  let offset = 0;
  const digest = createHash("sha256");
  try {
    for await (const part of response.Body as AsyncIterable<Uint8Array>) {
      if (offset + part.length > bytes.length)
        throw new UploadError("Uploaded file exceeds its expected size.");
      bytes.set(part, offset);
      offset += part.length;
      digest.update(part);
    }
  } finally {
    if ("destroy" in response.Body)
      (response.Body as { destroy: () => void }).destroy();
  }
  if (offset !== asset.byteSize || digest.digest("hex") !== asset.sha256)
    throw new UploadError(
      "The uploaded image checksum does not match. Try again.",
    );
  if (
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8 ||
    bytes.indexOf(Buffer.from([0xff, 0xd9]), 2) < 0
  )
    throw new UploadError("Only complete JPEG image assets can be saved.");
  let dimensions;
  try {
    dimensions = imageSize(bytes);
  } catch {
    throw new UploadError("The uploaded image is not a readable JPEG.");
  }
  const rotated =
    dimensions.orientation !== undefined &&
    dimensions.orientation >= 5 &&
    dimensions.orientation <= 8;
  const width = rotated ? dimensions.height : dimensions.width,
    height = rotated ? dimensions.width : dimensions.height;
  if (
    dimensions.type !== "jpg" ||
    width !== asset.width ||
    height !== asset.height
  )
    throw new UploadError("The uploaded image dimensions do not match.");
  return head.ETag;
}
export async function verifyAndPublish(item: UploadReservation) {
  const { client, bucket } = storage();
  // No public record exists yet. Check every file before publishing any of them.
  const verified: { asset: UploadAsset; etag: string }[] = [];
  for (const asset of item.manifest.assets)
    verified.push({ asset, etag: await verifyAsset(item, asset) });
  for (const { asset, etag } of verified)
    await client.send(
      new CopyObjectCommand({
        Bucket: bucket,
        Key: assetKey(item, asset.assetType),
        CopySource: `${bucket}/${assetKey(item, asset.assetType, true)}`,
        CopySourceIfMatch: etag,
        MetadataDirective: "REPLACE",
        ContentType: "image/jpeg",
        CacheControl: "private, max-age=0, no-store",
      }),
    );
}
export async function removeUploadObjects(
  item: UploadReservation,
  includePublished = false,
) {
  const { client, bucket } = storage();
  for (const asset of item.manifest.assets) {
    await client.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: assetKey(item, asset.assetType, true),
      }),
    );
    if (includePublished)
      await client.send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: assetKey(item, asset.assetType),
        }),
      );
  }
}
export function signedViewUrl(key: string) {
  const { client, bucket } = storage();
  return getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseCacheControl: "private, max-age=120",
    }),
    { expiresIn: 180 },
  );
}

export const viewExpiry = () => Date.now() + 180_000;
