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

import type { Decision } from "@/lib/culling";

export function PhotoCard({
  projectId,
  photoId,
  filename,
  views,
  decision,
  nearbyPreviews = [],
  nextPreview,
  reviewBusy,
  bulkMarked,
  onToggleBulk,
  onOpen,
  headerControl,
  reviewControls,
  onSwipeDecision,
  canGoPrevious,
  canGoNext,
  onNavigate,
}: {
  projectId: string;
  photoId: string;
  filename: string;
  views: PhotoViews;
  decision: Decision;
  nearbyPreviews?: PhotoView[];
  nextPreview?: PhotoView;
  reviewBusy: boolean;
  bulkMarked?: boolean;
  onToggleBulk: () => void;
  onOpen: () => void;
  headerControl: ReactNode;
  reviewControls: ReactNode;
  canGoPrevious: boolean;
  canGoNext: boolean;
  onNavigate: (
    direction: -1 | 1,
    dialog: HTMLDialogElement,
    fromWheel?: boolean,
  ) => void;
  onSwipeDecision: (
    decision: "REJECTED" | "SELECTED",
    dialog: HTMLDialogElement,
  ) => Promise<void>;
}) {
  const [thumb, setThumb] = useState(views.THUMBNAIL ?? null);
  const touch = useRef<{
    x: number;
    y: number;
    axis?: "horizontal" | "vertical";
  } | null>(null);
  const settling = useRef(false);
  const [drag, setDrag] = useState(0);
  const [underlayFailed, setUnderlayFailed] = useState<string>();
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
    onOpen();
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
    if (!dialog.current?.open) {
      dialog.current?.showModal();
    }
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
        onClick={() =>
          bulkMarked === undefined ? void open() : onToggleBulk()
        }
        aria-pressed={bulkMarked}
        onMouseEnter={warm}
        onFocus={warm}
        onTouchStart={warm}
        aria-label={
          bulkMarked === undefined ? `View ${filename}` : `Mark ${filename}`
        }
        aria-haspopup={bulkMarked === undefined ? "dialog" : undefined}
        aria-describedby={
          decision === "UNREVIEWED" ? undefined : `${id}-decision`
        }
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
            draggable={false}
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
        {decision !== "UNREVIEWED" && (
          <span
            className="photo-decision-mark"
            data-decision={decision}
            aria-hidden="true"
          >
            {decision === "SELECTED" ? "★" : "×"}
          </span>
        )}
      </button>
      {decision !== "UNREVIEWED" && (
        <span id={`${id}-decision`} hidden>
          {decision === "SELECTED" ? "Photographer's pick" : "Hidden"}
        </span>
      )}
      <dialog
        className="collection-dialog photo-view-dialog"
        ref={dialog}
        aria-labelledby={id}
        onKeyDown={(event) => {
          if (
            event.defaultPrevented ||
            event.metaKey ||
            event.ctrlKey ||
            event.altKey ||
            event.shiftKey
          )
            return;
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            if (!event.repeat)
              onNavigate(event.key === "ArrowUp" ? -1 : 1, event.currentTarget);
            return;
          }
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          if (!event.repeat)
            void onSwipeDecision(
              event.key === "ArrowRight" ? "SELECTED" : "REJECTED",
              event.currentTarget,
            );
        }}
        onClose={() => {
          generation.current++;
          setDisplayed(null);
          setError("");
          setStage("");
          touch.current = null;
          setDrag(0);
        }}
      >
        <div className="photo-view-heading">
          <h2 id={id}>{filename}</h2>
          {headerControl}
        </div>
        <div
          className="photo-view-stage"
          onWheel={(event) => {
            if (
              !event.ctrlKey &&
              Math.abs(event.deltaY) > Math.abs(event.deltaX) &&
              dialog.current
            )
              onNavigate(event.deltaY > 0 ? 1 : -1, dialog.current, true);
          }}
          onTouchStart={(event) => {
            const finger = event.touches[0];
            touch.current =
              event.touches.length === 1 && !reviewBusy && !settling.current
                ? { x: finger.clientX, y: finger.clientY }
                : null;
            if (!touch.current && !settling.current) setDrag(0);
          }}
          onTouchMove={(event) => {
            const start = touch.current;
            if (!start || event.touches.length !== 1) return;
            const dx = event.touches[0].clientX - start.x;
            const dy = event.touches[0].clientY - start.y;
            if (!start.axis && Math.max(Math.abs(dx), Math.abs(dy)) >= 8)
              start.axis =
                Math.abs(dx) > Math.abs(dy) ? "horizontal" : "vertical";
            if (start.axis === "horizontal") setDrag(dx);
          }}
          onTouchCancel={() => {
            touch.current = null;
            if (!settling.current) setDrag(0);
          }}
          onTouchEnd={(event) => {
            const start = touch.current;
            touch.current = null;
            if (!start || event.touches.length) return;
            const dx = event.changedTouches[0].clientX - start.x;
            const dy = event.changedTouches[0].clientY - start.y;
            const currentDialog = dialog.current;
            if (
              currentDialog &&
              start.axis === "vertical" &&
              Math.abs(dy) >= 60 &&
              Math.abs(dy) > Math.abs(dx)
            ) {
              onNavigate(dy < 0 ? 1 : -1, currentDialog);
              return;
            }
            const threshold = Math.min(
              110,
              Math.max(60, event.currentTarget.clientWidth * 0.2),
            );
            if (
              !currentDialog ||
              start.axis !== "horizontal" ||
              Math.abs(dx) < threshold ||
              Math.abs(dx) <= Math.abs(dy)
            ) {
              setDrag(0);
              return;
            }
            setDrag(dx);
            settling.current = true;
            void onSwipeDecision(
              dx > 0 ? "SELECTED" : "REJECTED",
              currentDialog,
            ).finally(() => {
              settling.current = false;
              setDrag(0);
            });
          }}
        >
          {displayed && (
            <div
              className="photo-view-image"
              data-dragging={drag !== 0}
              style={
                {
                  "--view-ratio": displayed.view.width / displayed.view.height,
                  transform: drag
                    ? `translateX(${drag}px) rotate(${Math.max(-10, Math.min(10, drag / 18))}deg)`
                    : undefined,
                } as CSSProperties
              }
            >
              {decision !== "UNREVIEWED" && (
                <span
                  className="photo-view-status-mark"
                  data-decision={decision}
                  role="img"
                  tabIndex={0}
                  aria-label={
                    decision === "SELECTED"
                      ? "The photographer picked this photo as a favourite"
                      : "This photo is hidden from clients"
                  }
                  data-tooltip={
                    decision === "SELECTED"
                      ? "The photographer picked this photo as a favourite"
                      : "This photo is hidden from clients"
                  }
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    focusable="false"
                  >
                    {decision === "SELECTED" ? (
                      <path d="m12 2.5 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9z" />
                    ) : (
                      <path d="m6 6 12 12M18 6 6 18" />
                    )}
                  </svg>
                </span>
              )}
              <img
                className="photo-view-front"
                src={displayed.view.url}
                width={displayed.view.width}
                height={displayed.view.height}
                alt={filename}
                data-quality={displayed.quality}
                decoding="async"
                onError={() => setError("The image could not load. Try again.")}
              />
            </div>
          )}
          {displayed && nextPreview && underlayFailed !== nextPreview.url && (
            <img
              className="photo-view-underlay"
              style={
                {
                  "--peek-opacity": Math.min(1, Math.abs(drag) / 90),
                } as CSSProperties
              }
              src={nextPreview.url}
              alt=""
              aria-hidden="true"
              onError={() => setUnderlayFailed(nextPreview.url)}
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
        <div
          className="photo-view-navigation"
          role="group"
          aria-label="Photo navigation"
        >
          <button
            type="button"
            disabled={!canGoPrevious || reviewBusy}
            aria-keyshortcuts="ArrowUp"
            onClick={() => dialog.current && onNavigate(-1, dialog.current)}
          >
            <span className="photo-view-arrow" aria-hidden="true">
              ↑
            </span>{" "}
            Previous
          </button>
          <button
            type="button"
            disabled={!canGoNext || reviewBusy}
            aria-keyshortcuts="ArrowDown"
            onClick={() => dialog.current && onNavigate(1, dialog.current)}
          >
            <span className="photo-view-arrow" aria-hidden="true">
              ↓
            </span>{" "}
            Next
          </button>
        </div>
        <div className="photo-view-toolbar">
          {reviewControls}
          <div className="photo-view-secondary">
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
        </div>
      </dialog>
    </li>
  );
}
