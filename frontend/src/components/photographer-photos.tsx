"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { CullAction, CullItem, Decision } from "@/lib/culling";
import type { PhotoViews } from "@/lib/photo-view";
import { PhotoGrid } from "./photo-grid";
import { PhotoCard } from "./photo-card";

type Photo = CullItem & { filename: string; views: PhotoViews };
type Filter = "Visible" | "Selected" | "Rejected";

export function PhotographerPhotos({
  projectId,
  folderId,
  photos,
}: {
  projectId: string;
  folderId: string | null;
  photos: Photo[];
}) {
  const [filter, setFilter] = useState<Filter>("Visible");
  const [manage, setManage] = useState(false);
  const [checked, setChecked] = useState<string[]>([]);
  const [undo, setUndo] = useState<{
    item: CullItem;
    previous: Decision;
  } | null>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const lock = useRef(false);
  const router = useRouter();
  const busy = saving || refreshing;
  const visible = photos.filter((p) =>
    filter === "Visible"
      ? p.status !== "REJECTED"
      : p.status === filter.toUpperCase(),
  );
  const bulk = visible.filter((p) => checked.includes(p.id));
  async function act(action: CullAction, targets: CullItem[], isUndo = false) {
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
      if (!response.ok)
        throw Error(result.error || "Could not save the change.");
      if (action === "DELETE") {
        setChecked([]);
        setMessage(
          result.cleanupPending
            ? "Photos removed. Storage cleanup is pending."
            : "Photos permanently deleted.",
        );
        setUndo(null);
      } else {
        setUndo(
          isUndo
            ? null
            : {
                item: { id: targets[0].id, status: action },
                previous: targets[0].status,
              },
        );
        setMessage(
          isUndo
            ? "Decision undone."
            : action === "REJECTED"
              ? "Photo rejected and hidden from clients."
              : action === "SELECTED"
                ? "Photo selected."
                : "Photo restored.",
        );
      }
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not confirm the change.",
      );
    } finally {
      startTransition(() => router.refresh());
      lock.current = false;
      setSaving(false);
    }
  }
  const undoButton = undo && (
    <button
      type="button"
      disabled={busy}
      onClick={() => void act(undo.previous, [undo.item], true)}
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
            <option>Visible</option>
            <option>Selected</option>
            <option>Rejected</option>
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
            Delete checked ({bulk.length})
          </button>
        )}
        {filter === "Rejected" && visible.length > 0 && (
          <button disabled={busy} onClick={() => void act("DELETE", visible)}>
            Delete all rejected ({visible.length})
          </button>
        )}
        {undoButton}
      </div>
      <p role="status">{message}</p>
      {!visible.length && (
        <p>No {filter.toLowerCase()} photos in this location.</p>
      )}
      <PhotoGrid>
        {visible.map((p, i) => (
          <PhotoCard
            key={p.id}
            projectId={projectId}
            photoId={p.id}
            filename={p.filename}
            views={p.views}
            nearbyPreviews={[visible[i - 1], visible[i + 1]].flatMap((n) =>
              n?.views.PREVIEW ? [n.views.PREVIEW] : [],
            )}
            onSwipeDecision={(decision) => {
              if (p.status !== decision) void act(decision, [p]);
            }}
            gridControl={
              manage && (
                <label className="cull-check">
                  <input
                    type="checkbox"
                    checked={checked.includes(p.id)}
                    onChange={(e) =>
                      setChecked(
                        e.target.checked
                          ? [...checked, p.id]
                          : checked.filter((id) => id !== p.id),
                      )
                    }
                    aria-label={`Mark ${p.filename} for deletion`}
                  />{" "}
                  Mark
                </label>
              )
            }
            reviewControls={
              <>
                <p role="status">{message}</p>
                <div className="cull-controls">
                  <button
                    disabled={busy || p.status === "SELECTED"}
                    onClick={() => void act("SELECTED", [p])}
                  >
                    {p.status === "SELECTED" ? "Selected" : "Select"}
                  </button>
                  {p.status === "REJECTED" ? (
                    <button
                      disabled={busy}
                      onClick={() => void act("UNREVIEWED", [p])}
                    >
                      Restore
                    </button>
                  ) : (
                    <button
                      disabled={busy}
                      onClick={() => void act("REJECTED", [p])}
                    >
                      Reject
                    </button>
                  )}
                  {undoButton}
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
