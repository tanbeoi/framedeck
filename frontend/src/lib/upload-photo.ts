import type { ProcessedPhoto } from "./process-photo";
import type {
  UploadAsset,
  UploadAssetType,
  UploadManifest,
} from "./upload-photo-types";
export type PhotoUploadJob = {
  id: string;
  manifest: UploadManifest;
  files: Map<UploadAssetType, Blob>;
};
export class PhotoUploadError extends Error {
  constructor(
    message: string,
    public restart = false,
  ) {
    super(message);
  }
}
export async function prepareUploadJob(
  projectId: string,
  folderId: string | null,
  filename: string,
  photo: ProcessedPhoto,
): Promise<PhotoUploadJob> {
  const files = new Map<UploadAssetType, Blob>([
    [photo.downloadable.assetType, photo.downloadable.blob],
    ["PREVIEW", photo.preview.blob],
    ["THUMBNAIL", photo.thumbnail.blob],
  ]);
  const assets: UploadAsset[] = [];
  for (const [assetType, blob] of files) {
    const source =
      assetType === "PREVIEW"
        ? photo.preview
        : assetType === "THUMBNAIL"
          ? photo.thumbnail
          : photo.downloadable;
    const digest = await crypto.subtle.digest(
      "SHA-256",
      await blob.arrayBuffer(),
    );
    assets.push({
      assetType,
      width: source.width,
      height: source.height,
      byteSize: blob.size,
      sha256: Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join(""),
    });
  }
  return {
    id: crypto.randomUUID(),
    files,
    manifest: {
      projectId,
      folderId,
      filename,
      inputFormat: photo.inputFormat,
      uploadQuality: photo.uploadQuality,
      originalWidth: photo.inputFormat === "RAW" ? null : photo.width,
      originalHeight: photo.inputFormat === "RAW" ? null : photo.height,
      assets,
    },
  };
}
async function responseJson(response: Response) {
  let result;
  try {
    result = await response.json();
  } catch {
    throw new PhotoUploadError(
      "Could not confirm the upload. Retry to check its status.",
    );
  }
  if (!response.ok)
    throw new PhotoUploadError(
      result.error || "The upload could not finish.",
      result.restart === true,
    );
  return result;
}
function sendFile(
  url: string,
  headers: Record<string, string>,
  blob: Blob,
  signal: AbortSignal,
  progress: (bytes: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    const done = () => signal.removeEventListener("abort", abort);
    request.open("PUT", url);
    request.timeout = 120_000;
    Object.entries(headers).forEach(([name, value]) =>
      request.setRequestHeader(name, value),
    );
    request.upload.onprogress = (event) => progress(event.loaded);
    request.onload = () => {
      done();
      if (request.status >= 200 && request.status < 300) {
        progress(blob.size);
        resolve();
      } else
        reject(
          new PhotoUploadError(
            "An image upload failed or its link expired. Please retry.",
          ),
        );
    };
    request.onerror = () => {
      done();
      reject(
        new PhotoUploadError(
          "Could not reach image storage. Check your connection and retry.",
        ),
      );
    };
    request.ontimeout = () => {
      done();
      reject(new PhotoUploadError("The image upload timed out. Please retry."));
    };
    request.onabort = () => {
      done();
      reject(new DOMException("Upload cancelled", "AbortError"));
    };
    if (signal.aborted) {
      reject(new DOMException("Upload cancelled", "AbortError"));
      return;
    }
    signal.addEventListener("abort", abort, { once: true });
    request.send(blob);
  });
}
export async function uploadPhoto(
  job: PhotoUploadJob,
  signal: AbortSignal,
  onStage: (stage: string, percent: number) => void,
) {
  onStage("Preparing secure upload…", 0);
  const start = await responseJson(
    await fetch("/api/uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: job.id, manifest: job.manifest }),
      signal,
    }),
  );
  if (start.ready) return start.id as string;
  const total = job.manifest.assets.reduce((sum, a) => sum + a.byteSize, 0);
  let uploaded = 0;
  for (const link of start.uploads as {
    assetType: UploadAssetType;
    url: string;
    headers: Record<string, string>;
  }[]) {
    const blob = job.files.get(link.assetType);
    if (!blob)
      throw new PhotoUploadError(
        "The photo files could not be found. Choose the photo again.",
        true,
      );
    await sendFile(link.url, link.headers, blob, signal, (bytes) =>
      onStage(
        `Uploading ${link.assetType.toLowerCase()}…`,
        Math.min(95, Math.round(((uploaded + bytes) / total) * 95)),
      ),
    );
    uploaded += blob.size;
  }
  onStage("Verifying files and saving photo…", 98);
  const complete = await responseJson(
    await fetch(`/api/uploads/${job.id}/complete`, { method: "POST", signal }),
  );
  onStage("Photo uploaded and saved.", 100);
  return complete.photoId as string;
}
export async function cancelUpload(job: PhotoUploadJob) {
  const response = await fetch(`/api/uploads/${job.id}`, {
    method: "DELETE",
    keepalive: true,
  });
  return responseJson(response);
}
