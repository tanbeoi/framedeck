"use client";

/* Locally generated blob URLs must be rendered without remote image optimisation. */
/* eslint-disable @next/next/no-img-element */
import { useEffect, useId, useRef, useState } from "react";
import {
  PHOTO_ACCEPT,
  processPhoto,
  type ProcessedPhoto,
  type UploadQuality,
} from "@/lib/process-photo";

type PreparedPhoto = ProcessedPhoto & { previewUrl: string; filename: string };
const fileSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(1)} KiB`
    : `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;

export function UploadPhotoButton({
  projectId,
  folderId,
  destinationName,
}: {
  projectId: string;
  folderId: string | null;
  destinationName: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const previewUrl = useRef<string | null>(null);
  const generation = useRef(0);
  const lock = useRef(false);
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [quality, setQuality] = useState<UploadQuality>("OPTIMISED");
  const [prepared, setPrepared] = useState<PreparedPhoto | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [error, setError] = useState("");

  function discardPreview() {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
    setPrepared(null);
    setError("");
    setStage("");
  }
  function reset() {
    generation.current++;
    lock.current = false;
    discardPreview();
    setBusy(false);
    setFile(null);
    setQuality("OPTIMISED");
    form.current?.reset();
  }
  useEffect(
    () => () => {
      generation.current++;
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    },
    [],
  );

  return (
    <>
      <button
        className="button upload-photo-button"
        type="button"
        onClick={() => {
          reset();
          dialog.current?.showModal();
        }}
      >
        Upload photo
      </button>
      <dialog
        ref={dialog}
        className="collection-dialog photo-upload-dialog"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-destination ${id}-help`}
        data-project-id={projectId}
        data-folder-id={folderId ?? ""}
        onClose={reset}
      >
        <h2 id={`${id}-title`}>Upload photo</h2>
        <p id={`${id}-destination`}>
          To: <strong>{destinationName}</strong>
          {folderId ? "" : " (project root)"}
        </p>
        <p id={`${id}-help`} className="auth-hint">
          Prepare one photo on your device. Saving it to your account will be
          connected next.
        </p>
        <form
          ref={form}
          className="auth-form"
          aria-busy={busy}
          onSubmit={async (event) => {
            event.preventDefault();
            if (lock.current || !file) return;
            lock.current = true;
            const current = ++generation.current;
            discardPreview();
            setBusy(true);
            try {
              const result = await processPhoto(
                file,
                (message) => {
                  if (generation.current === current) setStage(message);
                },
                quality,
              );
              if (generation.current !== current) return;
              previewUrl.current = URL.createObjectURL(result.preview.blob);
              setPrepared({
                ...result,
                previewUrl: previewUrl.current,
                filename: file.name,
              });
              setStage("Prepared locally. Not uploaded.");
            } catch (cause) {
              if (generation.current !== current) return;
              setStage("");
              setError(
                cause instanceof Error
                  ? cause.message
                  : "This photo could not be prepared. Choose another file.",
              );
            } finally {
              if (generation.current === current) {
                lock.current = false;
                setBusy(false);
              }
            }
          }}
        >
          <fieldset
            className="lab-quality photo-upload-quality"
            disabled={busy}
          >
            <legend>Photo quality</legend>
            <label>
              <input
                type="radio"
                name="quality"
                value="OPTIMISED"
                checked={quality === "OPTIMISED"}
                onChange={() => {
                  setQuality("OPTIMISED");
                  discardPreview();
                }}
              />
              Optimised (default)
            </label>
            <label>
              <input
                type="radio"
                name="quality"
                value="ORIGINAL"
                checked={quality === "ORIGINAL"}
                onChange={() => {
                  setQuality("ORIGINAL");
                  discardPreview();
                }}
              />
              Original JPEG
            </label>
          </fieldset>
          <p className="auth-hint">
            Optimised creates a JPEG master up to 4000 px. Original keeps JPEG
            bytes unchanged. RAW and other formats always produce JPEG masters.
          </p>
          <label htmlFor={`${id}-file`}>
            Choose photo
            <input
              id={`${id}-file`}
              type="file"
              name="photo"
              accept={PHOTO_ACCEPT}
              required
              disabled={busy}
              aria-describedby={`${id}-limits`}
              onChange={(event) => {
                discardPreview();
                setFile(event.target.files?.[0] ?? null);
              }}
            />
          </label>
          <p id={`${id}-limits`} className="auth-hint">
            JPEG, PNG, WebP or HEIC: up to 40 MiB. Experimental RAW: up to 150
            MiB. Up to 50 megapixels when decoded.
          </p>
          <p role="status" aria-live="polite" className="photo-upload-status">
            {stage}
          </p>
          {error && (
            <p className="lab-error" role="alert">
              {error}
            </p>
          )}
          {prepared && (
            <section
              className="photo-upload-result"
              aria-label="Prepared photo"
            >
              <img
                src={prepared.previewUrl}
                alt={`Preview of ${prepared.filename}`}
                width={prepared.preview.width}
                height={prepared.preview.height}
              />
              <p>
                <strong>{prepared.filename}</strong>
              </p>
              <p>
                {prepared.downloadable.assetType === "ORIGINAL"
                  ? "Original JPEG"
                  : "JPEG master"}{" "}
                · {prepared.downloadable.width} × {prepared.downloadable.height}{" "}
                px · {fileSize(prepared.downloadable.blob.size)}
              </p>
              <p>
                Preview · {fileSize(prepared.preview.blob.size)}
                <br />
                Thumbnail · {fileSize(prepared.thumbnail.blob.size)}
              </p>
              {prepared.note && <p className="auth-hint">{prepared.note}</p>}
            </section>
          )}
          <div className="dialog-actions">
            <button
              className="lab-clear"
              type="button"
              onClick={() => dialog.current?.close()}
            >
              Close
            </button>
            <button className="button" type="submit" disabled={busy || !file}>
              {busy
                ? "Preparing…"
                : prepared
                  ? "Prepare again"
                  : "Prepare photo"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
