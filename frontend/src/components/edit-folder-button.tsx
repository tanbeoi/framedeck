"use client";
import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
type Folder = { id: string; name: string; parent_folder_id: string | null };
export function EditFolderButton({
  folder,
  projectId,
  mode,
}: {
  folder: Folder;
  projectId: string;
  mode: "rename" | "move";
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const generation = useRef(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState(folder.name);
  const [path, setPath] = useState<{ id: string; name: string }[]>([]);
  const [children, setChildren] = useState<Folder[]>([]);
  const router = useRouter();
  const id = useId();
  const moving = mode === "move";
  async function browse(next: typeof path) {
    const current = ++generation.current;
    setPath(next);
    setLoading(true);
    setError("");
    try {
      const parent = next.at(-1)?.id;
      const response = await fetch(
        `/api/projects/${projectId}/folders${parent ? `?parent_folder_id=${parent}` : ""}`,
        { cache: "no-store" },
      );
      const result = await response.json();
      if (current !== generation.current) return;
      if (!response.ok)
        throw new Error(result.error || "Could not load folders.");
      setChildren(result.folders.filter((f: Folder) => f.id !== folder.id));
    } catch (cause) {
      if (current === generation.current) {
        setChildren([]);
        setError(
          cause instanceof Error ? cause.message : "Could not load folders.",
        );
      }
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }
  return (
    <>
      <button
        className="lab-clear folder-edit"
        type="button"
        onClick={() => {
          setName(folder.name);
          setError("");
          dialog.current?.showModal();
          if (moving) void browse([]);
        }}
      >
        {moving ? "Move" : "Rename"}
      </button>
      <dialog
        ref={dialog}
        className="collection-dialog"
        aria-labelledby={id}
        onCancel={(event) => {
          if (lock.current) event.preventDefault();
          else generation.current++;
        }}
      >
        <h2 id={id}>{moving ? "Move" : "Rename"} folder</h2>
        <p>{folder.name}</p>
        <form
          className="auth-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (lock.current || loading) return;
            lock.current = true;
            setBusy(true);
            setError("");
            try {
              const response = await fetch(
                `/api/projects/${projectId}/folders/${folder.id}`,
                {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(
                    moving
                      ? { parent_folder_id: path.at(-1)?.id ?? null }
                      : { name },
                  ),
                },
              );
              const result = await response.json();
              if (!response.ok) {
                setError(result.error || "The folder could not be changed.");
                return;
              }
              dialog.current?.close();
              router.refresh();
            } catch {
              setError(
                "Could not confirm the change. Refresh before trying again.",
              );
            } finally {
              lock.current = false;
              setBusy(false);
            }
          }}
        >
          {moving ? (
            <>
              <p className="auth-hint">
                Choose a destination in this project. The folder’s contents move
                with it.
              </p>
              <nav className="breadcrumbs" aria-label="Move destination">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void browse([])}
                >
                  Project root
                </button>
                {path.map((p, index) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void browse(path.slice(0, index + 1))}
                  >
                    {p.name}
                  </button>
                ))}
              </nav>
              {loading ? (
                <p role="status">Loading folders…</p>
              ) : (
                <ul className="move-folders">
                  {children.map((child) => (
                    <li key={child.id}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void browse([
                            ...path,
                            { id: child.id, name: child.name },
                          ])
                        }
                      >
                        {child.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {!loading && !children.length && !error && (
                <p>No subfolders here.</p>
              )}
            </>
          ) : (
            <label htmlFor={`${id}-name`}>
              Folder name
              <input
                id={`${id}-name`}
                name="name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={200}
                disabled={busy}
                autoFocus
              />
            </label>
          )}
          {error && (
            <p className="lab-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button
              className="lab-clear"
              type="button"
              disabled={busy}
              onClick={() => {
                generation.current++;
                dialog.current?.close();
              }}
            >
              Cancel
            </button>
            <button
              className="button"
              type="submit"
              disabled={busy || loading || (moving && !!error)}
            >
              {busy ? "Saving…" : moving ? "Move here" : "Save name"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
