"use client";

/* Local blob URLs must be displayed directly, without Next.js image optimisation. */
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import {
  PHOTO_ACCEPT,
  processPhoto,
  type ProcessedPhoto,
} from "@/lib/process-photo";

type Result = ProcessedPhoto & {
  filename: string;
  selectedBytes: number;
  sourceUrl: string;
  previewUrl: string;
  thumbnailUrl: string;
};

function size(bytes: number) {
  return bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(1)} KiB`
    : `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export function ImageLab() {
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [error, setError] = useState("");
  const urls = useRef<string[]>([]);
  const generation = useRef(0);

  function releaseUrls() {
    urls.current.forEach((url) => URL.revokeObjectURL(url));
    urls.current = [];
  }

  useEffect(
    () => () => {
      generation.current += 1;
      urls.current.forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );

  async function choosePhoto(file: File) {
    const current = ++generation.current;
    releaseUrls();
    setResult(null);
    setError("");
    setBusy(true);
    setStage("Reading photo…");
    try {
      const processed = await processPhoto(file, (message) => {
        if (generation.current === current) setStage(message);
      });
      if (generation.current !== current) return;
      // Track each URL immediately so even a partial failure can release it.
      const makeUrl = (blob: Blob) => {
        const url = URL.createObjectURL(blob);
        urls.current.push(url);
        return url;
      };
      setResult({
        ...processed,
        filename: file.name,
        selectedBytes: file.size,
        sourceUrl: makeUrl(processed.source),
        previewUrl: makeUrl(processed.preview.blob),
        thumbnailUrl: makeUrl(processed.thumbnail.blob),
      });
      setStage("Preview and thumbnail ready. Nothing was uploaded.");
    } catch (cause) {
      if (generation.current !== current) return;
      releaseUrls();
      setStage("");
      setError(
        cause instanceof Error
          ? cause.message
          : "Processing failed. Try another photo.",
      );
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }

  return (
    <>
      <section
        className="lab-picker"
        aria-label="Choose a photo"
        aria-busy={busy}
      >
        <label htmlFor="photo-input">Choose photo</label>
        <input
          id="photo-input"
          type="file"
          accept={PHOTO_ACCEPT}
          disabled={busy}
          aria-describedby="photo-help"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void choosePhoto(file);
          }}
        />
        <p id="photo-help">
          JPEG, PNG, WebP and HEIC/HEIF: up to 40 MiB. Experimental RAW: up to
          150 MiB. Decoded images and embedded previews: up to 50 megapixels.
        </p>
        <p className="lab-settings">
          RAW preview extraction: Sony ARW, Fujifilm RAF, Canon CR2/CR3, Nikon
          NEF, Adobe DNG, Olympus ORF, Panasonic RW2 and Pentax PEF. Also tries
          embedded previews in TIFF and Photoshop PSD/PSB. Camera support
          varies; files without a usable preview need a JPEG export.
        </p>
        <p className="lab-settings">
          Preview: up to 1,920 px, JPEG quality 85%. Thumbnail: up to 320 px,
          JPEG quality 75%. Aspect ratio preserved; small photos are not
          enlarged. Transparency becomes white. Animated images produce a still
          frame.
        </p>
      </section>
      <p className="lab-status" role="status" aria-live="polite">
        {busy && <span className="lab-spinner" aria-hidden="true" />}
        {stage}
      </p>
      {error && (
        <p className="lab-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <section aria-label="Processing results">
          <div className="lab-summary">
            <div>
              <h2>{result.filename}</h2>
              <p>
                Processed in {(result.elapsedMs / 1000).toFixed(2)} seconds ·
                Both copies:{" "}
                {size(result.preview.blob.size + result.thumbnail.blob.size)}
              </p>
              <p>
                Selected file: {size(result.selectedBytes)} · kept on this
                device.
              </p>
              {result.note && <p>{result.note}</p>}
              {result.sourceLabel === "Embedded RAW preview" &&
                Math.max(result.width, result.height) < 1920 && (
                  <p>
                    This file only provided a small embedded preview. It may be
                    too small for judging sharpness.
                  </p>
                )}
              <p>
                Compare sharpness, colour and orientation. Smaller dimensions do
                not always mean a smaller file.
              </p>
            </div>
            <button
              className="lab-clear"
              type="button"
              onClick={() => {
                releaseUrls();
                setResult(null);
                setStage("");
              }}
            >
              Clear photo
            </button>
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
              title="Preview"
              url={result.previewUrl}
              width={result.preview.width}
              height={result.preview.height}
              bytes={result.preview.blob.size}
              download="preview.jpg"
            />
            <Asset
              title="Thumbnail"
              url={result.thumbnailUrl}
              width={result.thumbnail.width}
              height={result.thumbnail.height}
              bytes={result.thumbnail.blob.size}
              download="thumbnail.jpg"
            />
          </div>
        </section>
      )}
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
