"use client";
/* Private signed assets bypass remote image optimisation. */
/* eslint-disable @next/next/no-img-element */
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  freshView,
  isDecoded,
  loadPhotoView,
  warmPhotoView,
  type PhotoView,
  type PhotoViews,
  type PhotoViewType,
} from "@/lib/photo-view";

export function PhotoCard({
  projectId,
  photoId,
  filename,
  views,
  nearbyPreviews = [],
  gridControl,
  reviewControls,
  onSwipeDecision,
}: {
  projectId: string;
  photoId: string;
  filename: string;
  views: PhotoViews;
  nearbyPreviews?: PhotoView[];
  gridControl: ReactNode;
  reviewControls: ReactNode;
  onSwipeDecision: (decision: "REJECTED" | "SELECTED") => void;
}) {
  const [thumb, setThumb] = useState(views.THUMBNAIL ?? null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const gridImage = useRef<HTMLImageElement>(null);
  const [failedPreview, setFailedPreview] = useState<string>();
  const [renewedPreview, setRenewedPreview] = useState<PhotoView>();
  const previewSource = renewedPreview ?? views.PREVIEW;
  const gridPreview =
    thumb &&
    previewSource &&
    previewSource.width > thumb.width &&
    previewSource.url !== failedPreview
      ? previewSource
      : undefined;
  const [displayed, setDisplayed] = useState<{
    view: PhotoView;
    quality: PhotoViewType;
  } | null>(null);
  const [error, setError] = useState("");
  const [stage, setStage] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const failures = useRef(0);
  const generation = useRef(0);
  const authorised = useRef<PhotoViews>({});
  const requests = useRef<Partial<Record<PhotoViewType, Promise<PhotoView>>>>(
    {},
  );
  const id = useId();
  const dimensions = views.FULL ?? views.PREVIEW ?? thumb;
  const aspectRatio = dimensions ? dimensions.width / dimensions.height : 1;
  const view = useCallback(
    async (type: PhotoViewType): Promise<PhotoView> => {
      const cached = authorised.current[type];
      if (freshView(cached)) return cached;
      if (freshView(views[type])) return views[type]!;
      const pending = requests.current[type];
      if (pending) return pending;
      const request = (async () => {
        const response = await fetch(
          `/api/projects/${projectId}/photos/${photoId}/assets?type=${type}`,
          { cache: "no-store" },
        );
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error || "The photo could not be loaded.");
        authorised.current[type] = result;
        return result as PhotoView;
      })();
      requests.current[type] = request;
      try {
        return await request;
      } finally {
        delete requests.current[type];
      }
    },
    [views, projectId, photoId],
  );

  useEffect(() => {
    if (!thumb) return;
    const timeout = setTimeout(
      () => {
        void view("THUMBNAIL")
          .then(setThumb)
          .catch(() => setThumb(null));
      },
      Math.max(1000, thumb.expiresAt - Date.now() - 5_000),
    );
    return () => clearTimeout(timeout);
  }, [thumb, view]);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );

  function warm() {
    // Only previews are speculative. Full-quality bytes wait for an opened viewer.
    const cached = authorised.current.PREVIEW ?? views.PREVIEW;
    if (freshView(cached)) warmPhotoView(cached);
    else
      void view("PREVIEW")
        .then(warmPhotoView)
        .catch(() => {});
    nearbyPreviews.forEach(warmPhotoView);
  }
  async function open() {
    const current = ++generation.current;
    const active = () =>
      generation.current === current && !!dialog.current?.open;
    setError("");
    const showingPreview =
      gridPreview &&
      gridImage.current?.complete &&
      gridImage.current.naturalWidth > 0 &&
      gridImage.current.currentSrc === gridPreview.url;
    const cached = authorised.current.PREVIEW ?? views.PREVIEW;
    const initialPreview = showingPreview
      ? gridPreview
      : isDecoded(cached)
        ? cached
        : undefined;
    if (!dialog.current?.open)
      setDisplayed(
        initialPreview
          ? { view: initialPreview, quality: "PREVIEW" }
          : thumb
            ? { view: thumb, quality: "THUMBNAIL" }
            : null,
      );
    setStage("Loading preview…");
    if (!dialog.current?.open) dialog.current?.showModal();
    try {
      const preview = await view("PREVIEW");
      await loadPhotoView(preview);
      if (!active()) return;
      setDisplayed({ view: preview, quality: "PREVIEW" });
      setStage("Loading full quality…");
      // Let the sharper preview paint before starting the larger retained image.
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      if (!active()) return;
      const full = await view("FULL");
      if (!active()) return;
      await loadPhotoView(full);
      if (!active()) return;
      setDisplayed({ view: full, quality: "FULL" });
      setStage("Full quality");
    } catch (cause) {
      if (active()) {
        setStage("");
        setError(
          cause instanceof Error
            ? cause.message
            : "The image could not be loaded.",
        );
      }
    }
  }
  return (
    <li
      className="photo-card"
      data-photo-id={photoId}
      style={{ "--photo-ratio": aspectRatio } as CSSProperties}
    >
      <button
        className="photo-open"
        type="button"
        onClick={() => void open()}
        onMouseEnter={warm}
        onFocus={warm}
        onTouchStart={warm}
        aria-label={`View ${filename}`}
        aria-haspopup="dialog"
      >
        {thumb ? (
          <img
            ref={gridImage}
            src={thumb.url}
            srcSet={
              gridPreview
                ? `${thumb.url} ${thumb.width}w, ${gridPreview.url} ${gridPreview.width}w`
                : undefined
            }
            sizes={
              gridPreview ? "auto, (max-width: 600px) 50vw, 25vw" : undefined
            }
            width={thumb.width}
            height={thumb.height}
            alt={filename}
            loading="lazy"
            onError={(event) => {
              if (
                gridPreview &&
                event.currentTarget.currentSrc === gridPreview.url
              ) {
                setFailedPreview(gridPreview.url);
                if (!freshView(gridPreview)) {
                  void view("PREVIEW")
                    .then(setRenewedPreview)
                    .catch(() => {});
                }
                return;
              }
              if (failures.current++ === 0) {
                delete authorised.current.THUMBNAIL;
                // Force a fresh grant when R2 rejects an otherwise unexpired URL.
                void fetch(
                  `/api/projects/${projectId}/photos/${photoId}/assets?type=THUMBNAIL`,
                  { cache: "no-store" },
                )
                  .then(async (response) => {
                    if (!response.ok) throw new Error();
                    return response.json() as Promise<PhotoView>;
                  })
                  .then(setThumb)
                  .catch(() => setThumb(null));
              } else setThumb(null);
            }}
          />
        ) : (
          <span className="photo-placeholder auth-hint">
            Preview unavailable
          </span>
        )}
      </button>
      {gridControl}
      <dialog
        className="collection-dialog photo-view-dialog"
        ref={dialog}
        aria-labelledby={id}
        onClose={() => {
          generation.current++;
          setDisplayed(null);
          setError("");
          setStage("");
        }}
      >
        <h2 id={id}>{filename}</h2>
        <div
          className="photo-view-stage"
          onTouchStart={(e) => {
            const t = e.touches[0];
            touch.current =
              e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
          }}
          onTouchCancel={() => {
            touch.current = null;
          }}
          onTouchEnd={(e) => {
            const start = touch.current;
            touch.current = null;
            if (!start || e.touches.length) return;
            const dx = e.changedTouches[0].clientX - start.x,
              dy = e.changedTouches[0].clientY - start.y;
            if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy))
              onSwipeDecision(dx > 0 ? "SELECTED" : "REJECTED");
          }}
        >
          {displayed && (
            <img
              src={displayed.view.url}
              width={displayed.view.width}
              height={displayed.view.height}
              alt={filename}
              data-quality={displayed.quality}
              decoding="async"
              onError={() => setError("The image could not load. Try again.")}
            />
          )}
        </div>
        <p className="photo-view-status auth-hint" role="status">
          {stage}
        </p>
        {error && (
          <p role="alert" className="lab-error">
            {error} The available image stays visible.
          </p>
        )}
        {reviewControls}
        <div className="dialog-actions">
          <button
            type="button"
            className="lab-clear"
            onClick={() => dialog.current?.close()}
          >
            Close
          </button>
          {error && (
            <button
              className="button"
              type="button"
              onClick={() => void open()}
            >
              Try again
            </button>
          )}
        </div>
      </dialog>
    </li>
  );
}
