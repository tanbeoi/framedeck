"use client";

/* Local blob URLs must be displayed directly, without Next.js image optimisation. */
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import {
  PHOTO_ACCEPT,
  processPhoto,
  type ProcessedPhoto,
  type UploadQuality,
} from "@/lib/process-photo";

type Result = ProcessedPhoto & {
  filename: string;
  selectedBytes: number;
  sourceUrl: string;
  previewUrl: string;
  thumbnailUrl: string;
  downloadUrl: string;
};
const MAX_LAB_BATCH = 5;
function size(bytes: number) {
  return bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(1)} KiB`
    : `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export function ImageLab() {
  const [quality, setQuality] = useState<UploadQuality>("OPTIMISED");
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const urls = useRef<string[]>([]);
  const generation = useRef(0);
  function releaseUrls() {
    urls.current.forEach((url) => URL.revokeObjectURL(url));
    urls.current = [];
  }
  function clear() {
    generation.current++;
    releaseUrls();
    setResults([]);
    setErrors([]);
    setStage("");
    setBusy(false);
  }
  useEffect(
    () => () => {
      generation.current++;
      urls.current.forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );

  async function choosePhotos(files: File[]) {
    if (!files.length) return;
    if (files.length > MAX_LAB_BATCH) {
      setErrors([`Choose up to ${MAX_LAB_BATCH} files per Image Lab test.`]);
      return;
    }
    const current = ++generation.current;
    // Snapshot one photographer choice for the whole batch. RAW/non-JPEG always resolves to Optimised.
    const batchQuality = quality;
    releaseUrls();
    setResults([]);
    setErrors([]);
    setBusy(true);
    let completed = 0;
    try {
      for (let index = 0; index < files.length; index++) {
        if (current !== generation.current) return;
        const file = files[index];
        const fileUrls: string[] = [];
        try {
          const processed = await processPhoto(
            file,
            (message) => {
              if (current === generation.current)
                setStage(
                  `${index + 1}/${files.length} · ${file.name} · ${message}`,
                );
            },
            batchQuality,
          );
          if (current !== generation.current) return;
          const makeUrl = (blob: Blob) => {
            const url = URL.createObjectURL(blob);
            fileUrls.push(url);
            return url;
          };
          const result: Result = {
            ...processed,
            filename: file.name,
            selectedBytes: file.size,
            sourceUrl: makeUrl(processed.source),
            previewUrl: makeUrl(processed.preview.blob),
            thumbnailUrl: makeUrl(processed.thumbnail.blob),
            downloadUrl: makeUrl(processed.downloadable.blob),
          };
          urls.current.push(...fileUrls);
          setResults((previous) => [...previous, result]);
          completed++;
        } catch (cause) {
          fileUrls.forEach((url) => URL.revokeObjectURL(url));
          if (current !== generation.current) return;
          setErrors((previous) => [
            ...previous,
            `${file.name}: ${cause instanceof Error ? cause.message : "Processing failed. Try another photo."}`,
          ]);
        }
      }
      if (current === generation.current)
        setStage(
          `${completed}/${files.length} photos ready. Nothing was uploaded.`,
        );
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  return (
    <>
      <section
        className="lab-picker"
        aria-label="Choose photos"
        aria-busy={busy}
      >
        <fieldset className="lab-quality" disabled={busy}>
          <legend>Upload quality for this batch</legend>
          <label>
            <input
              type="radio"
              name="upload-quality"
              value="OPTIMISED"
              checked={quality === "OPTIMISED"}
              onChange={() => setQuality("OPTIMISED")}
            />
            Optimised (default)
          </label>
          <label>
            <input
              type="radio"
              name="upload-quality"
              value="ORIGINAL"
              checked={quality === "ORIGINAL"}
              onChange={() => setQuality("ORIGINAL")}
            />
            Original JPEG
          </label>
        </fieldset>
        <p>
          Optimised keeps a JPEG master up to 4000 px at quality 90%. Original
          keeps JPEG input bytes unchanged. RAW, PNG, WebP and HEIC always
          produce JPEG masters.
        </p>
        <label htmlFor="photo-input">Choose photos</label>
        <input
          id="photo-input"
          type="file"
          accept={PHOTO_ACCEPT}
          multiple
          disabled={busy}
          aria-describedby="photo-help"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            void choosePhotos(files);
          }}
        />
        <p id="photo-help">
          Up to {MAX_LAB_BATCH} files per local test, processed one at a time.
          JPEG, PNG, WebP and HEIC/HEIF: up to 40 MiB each. Experimental RAW: up
          to 150 MiB. Decoded images: up to 50 megapixels.
        </p>
        <p className="lab-settings">
          RAW preview extraction: Sony ARW, Fujifilm RAF, Canon CR2/CR3, Nikon
          NEF, Adobe DNG, Olympus ORF, Panasonic RW2 and Pentax PEF. Also tries
          TIFF and Photoshop PSD/PSB. Camera support varies; files without a
          usable preview need a JPEG export.
        </p>
        <p className="lab-settings">
          Every photo gets a preview (1920 px, 85%) and thumbnail (320 px, 75%).
          Aspect ratio and orientation are preserved; smaller photos are never
          enlarged. Transparency becomes white. RAW embedded JPEGs within 4000
          px are kept without recompression; larger ones are resized at 90%.
        </p>
      </section>
      <p className="lab-status" role="status" aria-live="polite">
        {busy && <span className="lab-spinner" aria-hidden="true" />}
        {stage}
      </p>
      {errors.length > 0 && (
        <div className="lab-error" role="alert">
          {errors.map((error, index) => (
            <p key={index}>{error}</p>
          ))}
        </div>
      )}
      {(results.length > 0 || busy) && (
        <button className="lab-clear" type="button" onClick={clear}>
          {busy ? "Cancel and clear" : "Clear photos"}
        </button>
      )}
      {results.map((result, index) => (
        <section
          key={index}
          aria-label={`Processing results for ${result.filename}`}
        >
          <div className="lab-summary">
            <div>
              <h2>{result.filename}</h2>
              <p>
                Batch choice:{" "}
                {result.requestedQuality === "ORIGINAL"
                  ? "Original"
                  : "Optimised"}{" "}
                · Retained:{" "}
                {result.downloadable.assetType === "ORIGINAL"
                  ? "Original JPEG — unchanged bytes"
                  : "Optimised JPEG master"}
              </p>
              <p>
                Processed in {(result.elapsedMs / 1000).toFixed(2)} seconds ·
                Three retained files:{" "}
                {size(
                  result.downloadable.blob.size +
                    result.preview.blob.size +
                    result.thumbnail.blob.size,
                )}
              </p>
              <p>
                Selected file: {size(result.selectedBytes)} ·{" "}
                {result.inputFormat === "RAW"
                  ? "RAW stays on this device; downloads are JPEG only."
                  : "Nothing has been uploaded."}
              </p>
              {result.note && <p>{result.note}</p>}
              {result.inputFormat === "RAW" &&
                Math.max(result.width, result.height) < 1920 && (
                  <p>
                    This file only provided a small embedded preview. It may be
                    too small for judging sharpness.
                  </p>
                )}
              <p>
                Compare sharpness, colour and orientation. JPEG quality is an
                encoder setting, not a guaranteed file size.
              </p>
            </div>
          </div>
          <div className="lab-results">
            <Asset
              title={result.sourceLabel}
              url={result.sourceUrl}
              width={result.width}
              height={result.height}
              bytes={result.source.size}
            />
            <Asset
              title={
                result.downloadable.assetType === "ORIGINAL"
                  ? "Original JPEG"
                  : "Master JPEG"
              }
              url={result.downloadUrl}
              width={result.downloadable.width}
              height={result.downloadable.height}
              bytes={result.downloadable.blob.size}
              download={result.downloadable.filename}
            />
            <Asset
              title="Preview"
              url={result.previewUrl}
              width={result.preview.width}
              height={result.preview.height}
              bytes={result.preview.blob.size}
              download={`${result.filename}-preview.jpg`}
            />
            <Asset
              title="Thumbnail"
              url={result.thumbnailUrl}
              width={result.thumbnail.width}
              height={result.thumbnail.height}
              bytes={result.thumbnail.blob.size}
              download={`${result.filename}-thumbnail.jpg`}
            />
          </div>
        </section>
      ))}
    </>
  );
}
function Asset({
  title,
  url,
  width,
  height,
  bytes,
  download,
}: {
  title: string;
  url: string;
  width: number;
  height: number;
  bytes: number;
  download?: string;
}) {
  return (
    <article className="lab-asset">
      <div className="lab-asset-heading">
        <h2>{title}</h2>
        <p>
          {width} × {height} px · {size(bytes)}
        </p>
      </div>
      <div className="lab-image">
        <img
          src={url}
          alt={`${title} of your selected photo`}
          width={width}
          height={height}
        />
      </div>
      {download && (
        <a className="lab-download" href={url} download={download}>
          Download {title.toLowerCase()}
        </a>
      )}
    </article>
  );
}
