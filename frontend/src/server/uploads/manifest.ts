import "server-only";
import { isUuid } from "@/server/collection-request";
import type {
  UploadAsset,
  UploadAssetType,
  UploadManifest,
} from "@/lib/upload-photo-types";
export class UploadError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function parseManifest(value: unknown): UploadManifest {
  if (!value || typeof value !== "object")
    throw new UploadError("Send valid photo details.");
  const v = value as Record<string, unknown>;
  if (
    typeof v.projectId !== "string" ||
    !isUuid(v.projectId) ||
    !(
      v.folderId === null ||
      (typeof v.folderId === "string" && isUuid(v.folderId))
    )
  )
    throw new UploadError("Choose a valid destination.");
  if (
    typeof v.filename !== "string" ||
    !v.filename.trim() ||
    v.filename.length > 1024 ||
    v.filename.includes("\0")
  )
    throw new UploadError("Use a filename of 1–1024 characters.");
  if (
    !["JPEG", "RAW", "PNG", "WEBP", "HEIC"].includes(String(v.inputFormat)) ||
    !["OPTIMISED", "ORIGINAL"].includes(String(v.uploadQuality)) ||
    (v.uploadQuality === "ORIGINAL" && v.inputFormat !== "JPEG")
  )
    throw new UploadError(
      "Original quality is available only for JPEG photos.",
    );
  const dimensions = (w: unknown, h: unknown) =>
    Number.isSafeInteger(w) &&
    Number.isSafeInteger(h) &&
    Number(w) > 0 &&
    Number(h) > 0 &&
    Number(w) * Number(h) <= 50_000_000;
  if (
    !(v.originalWidth === null && v.originalHeight === null) &&
    !dimensions(v.originalWidth, v.originalHeight)
  )
    throw new UploadError("Invalid original dimensions.");
  if (
    v.inputFormat === "RAW" &&
    (v.originalWidth !== null || v.originalHeight !== null)
  )
    throw new UploadError(
      "RAW sensor dimensions must not be guessed from a preview.",
    );
  if (!Array.isArray(v.assets) || v.assets.length !== 3)
    throw new UploadError(
      "A photo needs its preview, thumbnail and download file.",
    );
  const expected = new Set<UploadAssetType>([
    "PREVIEW",
    "THUMBNAIL",
    v.uploadQuality === "ORIGINAL" ? "ORIGINAL" : "MASTER",
  ]);
  const limits = {
    MASTER: 4000,
    PREVIEW: 1920,
    THUMBNAIL: 320,
    ORIGINAL: Infinity,
  };
  const assets: UploadAsset[] = v.assets.map((item: unknown) => {
    if (!item || typeof item !== "object")
      throw new UploadError("Invalid photo asset.");
    const a = item as Record<string, unknown>,
      type = a.assetType as UploadAssetType;
    if (
      !expected.delete(type) ||
      !dimensions(a.width, a.height) ||
      Math.max(Number(a.width), Number(a.height)) > limits[type] ||
      !Number.isSafeInteger(a.byteSize) ||
      Number(a.byteSize) < 1 ||
      Number(a.byteSize) > 40 * 1024 * 1024 ||
      typeof a.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(a.sha256)
    )
      throw new UploadError(
        "Invalid asset type, size, dimensions or checksum.",
      );
    return {
      assetType: type,
      width: Number(a.width),
      height: Number(a.height),
      byteSize: Number(a.byteSize),
      sha256: a.sha256,
    };
  });
  return {
    projectId: v.projectId,
    folderId: v.folderId,
    filename: v.filename,
    inputFormat: v.inputFormat as UploadManifest["inputFormat"],
    uploadQuality: v.uploadQuality as UploadManifest["uploadQuality"],
    originalWidth: v.originalWidth as number | null,
    originalHeight: v.originalHeight as number | null,
    assets,
  };
}
export async function uploadJson(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new UploadError("Send photo details.");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 16_384) {
      await reader.cancel();
      throw new UploadError("Photo details are too large.", 413);
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new UploadError("Send valid JSON photo details.");
  }
}
