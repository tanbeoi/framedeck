"use client";

/* Locally generated blob URLs must be rendered without remote image optimisation. */
/* eslint-disable @next/next/no-img-element */
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  prepareUploadJob,
  uploadPhoto,
  cancelUpload,
  PhotoUploadError,
  type PhotoUploadJob,
} from "@/lib/upload-photo";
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

type QueueItem = {
  file: File;
  status: "Queued" | "Processing" | "Uploading" | "Saved" | "Failed";
  detail?: string;
  percent?: number;
};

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
  const lock = useRef(false);
  const id = useId();
  const router = useRouter();
  const jobs = useRef(new Map<number, PhotoUploadJob>());
  const abort = useRef<AbortController | null>(null);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [quality, setQuality] = useState<UploadQuality>("OPTIMISED");
  const [prepared, setPrepared] = useState<PreparedPhoto | null>(null);
  const [busy, setBusy] = useState(false);
  const selectionLabel = `${items.length} photo${items.length === 1 ? "" : "s"}`;
  const started = items.some((item) => item.status !== "Queued");
  const saved = items.filter((item) => item.status === "Saved").length;
  const failed = items.filter((item) => item.status === "Failed").length;

  function reset() {
    abort.current?.abort();
    for (const job of jobs.current.values()) {
      void cancelUpload(job)
        .then((result) => {
          if (result.ready) router.refresh();
        })
        .catch(() => {});
    }
    jobs.current.clear();
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
    lock.current = false;
    setPrepared(null);
    setBusy(false);
    setItems([]);
    setQuality("OPTIMISED");
    form.current?.reset();
  }
  useEffect(() => {
    const pending = jobs.current;
    return () => {
      abort.current?.abort();
      for (const job of pending.values())
        void cancelUpload(job).catch(() => {});
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    };
  }, []);

  async function run(indices: number[]) {
    if (lock.current || !indices.length) return;
    lock.current = true;
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    function update(index: number, change: Partial<QueueItem>) {
      if (!controller.signal.aborted) {
        setItems((previous) =>
          previous.map((item, i) =>
            i === index ? { ...item, ...change } : item,
          ),
        );
      }
    }
    let anySaved = false;
    try {
      for (const index of indices) {
        const { file } = items[index];
        try {
          let job = jobs.current.get(index);
          if (!job) {
            update(index, {
              status: "Processing",
              detail: "",
              percent: undefined,
            });
            const photo = await processPhoto(
              file,
              (detail) => update(index, { detail }),
              quality,
            );
            if (controller.signal.aborted) return;
            if (items.length === 1) {
              if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
              previewUrl.current = URL.createObjectURL(photo.preview.blob);
              setPrepared({
                ...photo,
                filename: file.name,
                previewUrl: previewUrl.current,
              });
            }
            update(index, { detail: "Checking photo files…" });
            job = await prepareUploadJob(projectId, folderId, file.name, photo);
            if (controller.signal.aborted) return;
            jobs.current.set(index, job);
          }
          await uploadPhoto(job, controller.signal, (detail, percent) =>
            update(index, { status: "Uploading", detail, percent }),
          );
          if (controller.signal.aborted) return;
          jobs.current.delete(index);
          update(index, { status: "Saved", detail: "", percent: undefined });
          anySaved = true;
        } catch (cause) {
          if (controller.signal.aborted) return;
          if (cause instanceof PhotoUploadError && cause.restart)
            jobs.current.delete(index);
          update(index, {
            status: "Failed",
            detail:
              cause instanceof Error
                ? cause.message
                : "Could not upload this photo.",
            percent: undefined,
          });
        }
      }
    } finally {
      if (anySaved) router.refresh();
      if (!controller.signal.aborted) {
        lock.current = false;
        setBusy(false);
      }
    }
  }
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
        Upload photos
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
        <h2 id={`${id}-title`}>Upload photos</h2>
        <p id={`${id}-destination`}>
          To: <strong>{destinationName}</strong>
          {folderId ? "" : " (project root)"}
        </p>
        <p id={`${id}-help`} className="auth-hint">
          Photos are processed on this device and uploaded one at a time.
        </p>
        <form
          ref={form}
          className="auth-form"
          aria-busy={busy}
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              items.flatMap((item, i) =>
                item.status === "Queued" || item.status === "Failed" ? [i] : [],
              ),
            );
          }}
        >
          <fieldset
            className="lab-quality photo-upload-quality"
            disabled={busy || started}
          >
            <legend>Photo quality</legend>
            <label>
              <input
                type="radio"
                name="quality"
                value="OPTIMISED"
                checked={quality === "OPTIMISED"}
                onChange={() => setQuality("OPTIMISED")}
              />
              Optimised (default)
            </label>
            <label>
              <input
                type="radio"
                name="quality"
                value="ORIGINAL"
                checked={quality === "ORIGINAL"}
                onChange={() => setQuality("ORIGINAL")}
              />
              Original JPEG
            </label>
          </fieldset>
          <p className="auth-hint">
            Optimised creates a JPEG master up to 4000 px. Original keeps JPEG
            bytes unchanged. RAW and other formats always produce JPEG masters.
          </p>
          <label htmlFor={`${id}-file`}>
            Choose photos
            <input
              id={`${id}-file`}
              type="file"
              name="photo"
              accept={PHOTO_ACCEPT}
              multiple
              required
              disabled={busy || started}
              aria-describedby={`${id}-limits`}
              onChange={(event) => {
                setItems(
                  Array.from(event.target.files ?? [], (file) => ({
                    file,
                    status: "Queued",
                  })),
                );
              }}
            />
          </label>
          <p id={`${id}-limits`} className="auth-hint">
            JPEG, PNG, WebP or HEIC: up to 40 MiB. Experimental RAW: up to 150
            MiB. Up to 50 megapixels when decoded.
          </p>
          {items.length > 0 && (
            <>
              <p role="status">
                {started
                  ? `${saved} of ${items.length} saved`
                  : `${selectionLabel} selected. Press Upload to start.`}
                {failed > 0 && ` · ${failed} failed`}
              </p>
              <ol className="photo-upload-queue">
                {items.map((item, index) => (
                  <li key={index}>
                    <strong>{item.file.name}</strong>
                    {started && (
                      <span>
                        {item.status}
                        {item.percent !== undefined && ` · ${item.percent}%`}
                      </span>
                    )}
                    {item.detail && <small>{item.detail}</small>}
                    {item.status === "Uploading" && (
                      <progress
                        value={item.percent}
                        max={100}
                        aria-label={`Upload progress for ${item.file.name}`}
                      />
                    )}
                    {item.status === "Failed" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void run([index])}
                        aria-label={`Retry ${item.file.name}`}
                      >
                        Retry
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            </>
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
              {busy ? "Cancel upload" : "Close"}
            </button>
            <button
              className="button"
              type="submit"
              disabled={busy || !items.length || saved === items.length}
            >
              {busy
                ? "Uploading…"
                : failed
                  ? "Retry failed photos"
                  : started
                    ? "Uploaded"
                    : items.length
                      ? `Upload ${selectionLabel}`
                      : "Upload"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
