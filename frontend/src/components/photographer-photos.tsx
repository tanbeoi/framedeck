"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import type { CullAction, CullItem, Decision } from "@/lib/culling";
import type { PhotoViews } from "@/lib/photo-view";
import { PhotoGrid } from "./photo-grid";
import { PhotoCard } from "./photo-card";

type Photo = CullItem & { filename: string; views: PhotoViews };
type Filter = "All" | "Undecided" | "Photographer's picks" | "Hidden";

export function PhotographerPhotos({
  projectId,
  folderId,
  photos,
}: {
  projectId: string;
  folderId: string | null;
  photos: Photo[];
}) {
  const [filter, setFilter] = useState<Filter>("All");
  const [manage, setManage] = useState(false);
  const [checked, setChecked] = useState<string[]>([]);
  const [history, setHistory] = useState<
    {
      item: CullItem;
      previous: Decision;
    }[]
  >([]);
  const undo = history.at(-1);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const lock = useRef(false);
  const lastWheel = useRef(0);
  const gridUndo = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    function handleUndo(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        !(event.metaKey || event.ctrlKey) ||
        event.shiftKey ||
        event.altKey ||
        event.key.toLowerCase() !== "z"
      )
        return;
      if (
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable ||
          event.target.closest("input, textarea, select"))
      )
        return;
      const dialog = document.querySelector("dialog[open]");
      const button = dialog
        ? gridUndo.current?.closest(".location-photos")?.contains(dialog)
          ? dialog.querySelector<HTMLButtonElement>(".photo-view-undo")
          : null
        : gridUndo.current;
      if (!button || button.disabled) return;
      event.preventDefault();
      button.click();
    }
    window.addEventListener("keydown", handleUndo);
    return () => window.removeEventListener("keydown", handleUndo);
  }, []);
  const router = useRouter();
  const busy = saving || refreshing;
  const decisionByFilter = {
    Undecided: "UNREVIEWED",
    "Photographer's picks": "SELECTED",
    Hidden: "REJECTED",
  };
  const visible =
    filter === "All"
      ? photos
      : photos.filter((photo) => photo.status === decisionByFilter[filter]);
  const bulk = visible.filter((p) => checked.includes(p.id));
  async function act(
    action: CullAction,
    targets: CullItem[],
    isUndo = false,
    afterSave?: () => Promise<void>,
  ) {
    if (lock.current || busy || !targets.length) return;
    if (
      action === "DELETE" &&
      !window.confirm(
        `Permanently delete ${targets.length === 1 ? "“" + photos.find((p) => p.id === targets[0].id)?.filename + "”" : targets.length + " photos"} from this location? This removes the stored files and reviewer choices. This cannot be undone.`,
      )
    )
      return;
    lock.current = true;
    setSaving(true);
    setMessage("");
    let refresh = false;
    try {
      const response = await fetch(`/api/projects/${projectId}/photos/cull`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          folderId,
          action,
          confirmed: action === "DELETE",
          items: targets.map(({ id, status }) => ({ id, status })),
        }),
      });
      const result = await response.json();
      refresh = response.ok || response.status === 409;
      if (!response.ok)
        throw Error(result.error || "Could not save the change.");
      if (action === "DELETE") {
        setChecked([]);
        setMessage(
          result.cleanupPending
            ? "Photos removed. Storage cleanup is pending."
            : "Photos permanently deleted.",
        );
        const deleted = new Set(targets.map((photo) => photo.id));
        setHistory((entries) =>
          entries.filter(({ item }) => !deleted.has(item.id)),
        );
      } else {
        setHistory((entries) =>
          isUndo
            ? entries.slice(0, -1)
            : [
                ...entries,
                {
                  item: { id: targets[0].id, status: action },
                  previous: targets[0].status,
                },
              ],
        );
        setMessage(
          isUndo
            ? "Decision undone."
            : action === "REJECTED"
              ? "Photo hidden from clients."
              : action === "SELECTED"
                ? "Photographer's pick saved."
                : targets[0].status === "SELECTED"
                  ? "Photographer's pick removed."
                  : "Photo visible to clients again.",
        );
      }
      await afterSave?.();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not confirm the change.",
      );
    } finally {
      if (refresh) startTransition(() => router.refresh());
      lock.current = false;
      setSaving(false);
    }
  }
  async function decide(
    decision: "SELECTED" | "REJECTED",
    photo: Photo,
    next: Photo | undefined,
    dialog: HTMLDialogElement,
  ) {
    if (lock.current || busy) return;
    // Capture the next item before refreshing, since rejection changes the grid.
    const nextButton =
      next &&
      dialog
        .closest(".photo-grid")
        ?.querySelector<HTMLButtonElement>(
          `[data-photo-id="${CSS.escape(next.id)}"] .photo-open`,
        );
    let closed = false;
    const onClose = () => {
      closed = true;
    };
    dialog.addEventListener("close", onClose, { once: true });
    const advance = async () => {
      if (closed || !dialog.open) return;
      const stage = dialog.querySelector(".photo-view-image");
      const direction = decision === "SELECTED" ? 1 : -1;
      if (
        stage?.animate &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        dialog.dataset.advancing = "";
        const animation = stage.animate(
          [
            { transform: getComputedStyle(stage).transform, opacity: 1 },
            {
              transform: `translateX(${direction * 100}vw) rotate(${direction * 8}deg)`,
              opacity: 0,
            },
          ],
          { duration: 220, easing: "ease-in", fill: "forwards" },
        );
        await animation.finished.catch(() => {});
        animation.cancel();
        delete dialog.dataset.advancing;
      }
      if (closed || !dialog.open) return;
      dialog.close();
      if (nextButton?.isConnected) nextButton.click();
      else setMessage("Last photo reviewed.");
    };
    try {
      if (photo.status === decision) {
        lock.current = true;
        setSaving(true);
        try {
          await advance();
        } finally {
          lock.current = false;
          setSaving(false);
        }
      } else {
        await act(decision, [photo], false, advance);
      }
    } finally {
      dialog.removeEventListener("close", onClose);
    }
  }
  async function undoInViewer(dialog: HTMLDialogElement) {
    if (!undo) return;
    const grid = dialog.closest(".photo-grid");
    let closed = false;
    const onClose = () => {
      closed = true;
    };
    dialog.addEventListener("close", onClose, { once: true });
    try {
      await act(undo.previous, [undo.item], true, async () => {
        if (!grid || closed || !dialog.open) return;
        // Some filters exclude the photo either before or after restoring it.
        if (
          filter !== "All" &&
          (decisionByFilter[filter] !== undo.item.status ||
            decisionByFilter[filter] !== undo.previous)
        ) {
          flushSync(() => setFilter("All"));
        }
        const card = grid.querySelector(
          `[data-photo-id="${CSS.escape(undo.item.id)}"]`,
        );
        const previous = card?.querySelector("dialog");
        const button = card?.querySelector<HTMLButtonElement>(".photo-open");
        if (!previous || !button) return;
        const decision =
          undo.item.status === "UNREVIEWED" ? undo.previous : undo.item.status;
        const direction = decision === "SELECTED" ? 1 : -1;
        const animate = !matchMedia("(prefers-reduced-motion: reduce)").matches;
        let returnClosed = false;
        const onReturnClose = () => {
          returnClosed = true;
        };
        previous.addEventListener("close", onReturnClose, { once: true });
        if (animate) previous.dataset.returning = "";
        try {
          if (previous !== dialog) {
            dialog.close();
            flushSync(() => button.click());
          }
          if (!animate) return;

          // A signed image can still be loading when its dialog opens on mobile.
          const deadline = performance.now() + 2_000;
          while (
            !returnClosed &&
            previous.open &&
            performance.now() < deadline
          ) {
            const image =
              previous.querySelector<HTMLImageElement>(".photo-view-front");
            const layer =
              previous.querySelector<HTMLElement>(".photo-view-image");
            if (image?.complete && image.naturalWidth > 0 && layer?.animate) {
              // Give the new modal a frame before revealing the animated image.
              await new Promise<void>((resolve) =>
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => resolve()),
                ),
              );
              if (returnClosed || !previous.open) return;
              if (!image.isConnected || !image.complete || !image.naturalWidth)
                continue;
              const animation = layer.animate(
                [
                  {
                    transform: `translateX(${direction * 100}vw) rotate(${direction * 8}deg)`,
                    opacity: 0,
                  },
                  { transform: "translateX(0)", opacity: 1 },
                ],
                { duration: 320, easing: "ease-out" },
              );
              delete previous.dataset.returning;
              await animation.finished.catch(() => {});
              return;
            }
            await new Promise<void>((resolve) => setTimeout(resolve, 30));
          }
        } finally {
          delete previous.dataset.returning;
          previous.removeEventListener("close", onReturnClose);
        }
      });
    } finally {
      dialog.removeEventListener("close", onClose);
    }
  }
  const undoButton = (
    <button
      ref={gridUndo}
      aria-keyshortcuts="Meta+Z Control+Z"
      type="button"
      disabled={busy || !undo}
      onClick={() => undo && void act(undo.previous, [undo.item], true)}
    >
      Undo last decision
    </button>
  );
  if (!photos.length)
    return (
      <div className="empty-state">
        <h3>No photos here yet</h3>
        <p>Use Upload photos to add images to this location.</p>
        {message && <p role="status">{message}</p>}
      </div>
    );
  return (
    <>
      <div className="cull-controls">
        <label>
          Show{" "}
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value as Filter);
              setChecked([]);
            }}
          >
            <option>All</option>
            <option>Undecided</option>
            <option>Photographer&apos;s picks</option>
            <option>Hidden</option>
          </select>
        </label>
        <button
          type="button"
          aria-pressed={manage}
          onClick={() => {
            setManage(!manage);
            setChecked([]);
          }}
        >
          {manage ? "Done managing" : "Manage photos"}
        </button>
        {manage && (
          <button
            disabled={busy || !bulk.length}
            onClick={() => void act("DELETE", bulk)}
          >
            Delete marked ({bulk.length})
          </button>
        )}
        {filter === "Hidden" && visible.length > 0 && (
          <button disabled={busy} onClick={() => void act("DELETE", visible)}>
            Delete all hidden ({visible.length})
          </button>
        )}
        {undoButton}
      </div>
      <p role="status">{message}</p>
      {!visible.length && (
        <p>No {filter.toLowerCase()} photos in this location.</p>
      )}
      <PhotoGrid manage={manage} markedIds={checked} onMark={setChecked}>
        {visible.map((p, i) => (
          <PhotoCard
            key={p.id}
            projectId={projectId}
            photoId={p.id}
            filename={p.filename}
            views={p.views}
            decision={p.status}
            reviewBusy={busy}
            onOpen={() => setMessage("")}
            headerControl={
              <button
                className="photo-view-undo"
                type="button"
                aria-label="Undo last decision"
                title="Undo last decision (⌘Z / Ctrl+Z)"
                aria-keyshortcuts="Meta+Z Control+Z"
                disabled={busy || !undo}
                onClick={(event) => {
                  const dialog = event.currentTarget.closest("dialog");
                  if (dialog) void undoInViewer(dialog);
                }}
              >
                <span className="photo-view-undo-icon" aria-hidden="true" />
              </button>
            }
            canGoPrevious={i > 0}
            canGoNext={i < visible.length - 1}
            onNavigate={(direction, dialog, fromWheel) => {
              const next = visible[i + direction];
              if (fromWheel) {
                const now = performance.now();
                const continuing = now - lastWheel.current < 220;
                lastWheel.current = now;
                if (continuing) return;
              }
              if (!next || busy || lock.current || !dialog.open) return;
              const button = dialog
                .closest(".photo-grid")
                ?.querySelector<HTMLButtonElement>(
                  `[data-photo-id="${CSS.escape(next.id)}"] .photo-open`,
                );
              if (!button) return;
              dialog.close();
              button.click();
            }}
            nextPreview={
              visible[i + 1]?.views.PREVIEW ?? visible[i + 1]?.views.THUMBNAIL
            }
            nearbyPreviews={[visible[i - 1], visible[i + 1]].flatMap((n) =>
              n?.views.PREVIEW ? [n.views.PREVIEW] : [],
            )}
            onSwipeDecision={(decision, dialog) =>
              decide(decision, p, visible[i + 1], dialog)
            }
            bulkMarked={manage ? checked.includes(p.id) : undefined}
            onToggleBulk={() =>
              setChecked((previous) =>
                previous.includes(p.id)
                  ? previous.filter((id) => id !== p.id)
                  : [...previous, p.id],
              )
            }
            reviewControls={
              <>
                <p className="photo-review-message" role="status">
                  {message}
                </p>
                <div className="photo-review-decisions">
                  {p.status === "REJECTED" ? (
                    <button
                      disabled={busy}
                      onClick={() => void act("UNREVIEWED", [p])}
                    >
                      Unhide
                    </button>
                  ) : (
                    <button
                      disabled={busy}
                      aria-keyshortcuts="ArrowLeft"
                      onClick={(event) => {
                        const dialog = event.currentTarget.closest("dialog");
                        if (dialog)
                          void decide("REJECTED", p, visible[i + 1], dialog);
                      }}
                    >
                      <span className="photo-view-arrow" aria-hidden="true">
                        ←
                      </span>
                      Hide
                    </button>
                  )}
                  <button
                    className="photo-review-select"
                    aria-keyshortcuts={
                      p.status === "SELECTED" ? undefined : "ArrowRight"
                    }
                    disabled={busy}
                    onClick={(event) => {
                      if (p.status === "SELECTED") {
                        void act("UNREVIEWED", [p]);
                        return;
                      }
                      const dialog = event.currentTarget.closest("dialog");
                      if (dialog)
                        void decide("SELECTED", p, visible[i + 1], dialog);
                    }}
                  >
                    <span className="photo-view-arrow" aria-hidden="true">
                      →
                    </span>
                    {p.status === "SELECTED" ? "Unpick" : "Pick"}
                  </button>
                </div>
                <div className="photo-review-danger">
                  <button
                    disabled={busy}
                    onClick={() => void act("DELETE", [p])}
                  >
                    Delete photo
                  </button>
                </div>
              </>
            }
          />
        ))}
      </PhotoGrid>
    </>
  );
}
