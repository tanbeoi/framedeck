"use client";
import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

type Kind = "project" | "folder";

export function CreateCollectionButton({
  kind,
  projectId,
  parentFolderId = null,
}: {
  kind: Kind;
  projectId?: string;
  parentFolderId?: string | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [notice, setNotice] = useState("");
  const id = useId();
  const router = useRouter();
  const project = kind === "project";
  return (
    <div className="collection-create-control">
      <button
        className="button collection-button"
        type="button"
        onClick={() => {
          setError("");
          setSignedOut(false);
          form.current?.reset();
          dialog.current?.showModal();
        }}
      >
        Create {kind}
      </button>
      {notice && (
        <p className="collection-notice" role="status">
          {notice}
        </p>
      )}
      <dialog
        className="collection-dialog"
        ref={dialog}
        aria-labelledby={`${id}-title`}
        onCancel={(event) => {
          if (lock.current) event.preventDefault();
        }}
      >
        <h2 id={`${id}-title`}>Create {kind}</h2>
        <p>
          {project
            ? "This project is your root folder. Add photos or organise them into folders."
            : "Create a folder in the location you have open."}
        </p>
        <form
          ref={form}
          className="auth-form"
          aria-busy={busy}
          onSubmit={async (event) => {
            event.preventDefault();
            if (lock.current) return;
            lock.current = true;
            setBusy(true);
            setError("");
            const fields = new FormData(event.currentTarget);
            try {
              const response = await fetch(
                project
                  ? "/api/projects"
                  : `/api/projects/${projectId}/folders`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    name: fields.get("name"),
                    ...(project
                      ? { description: fields.get("description") }
                      : { parent_folder_id: parentFolderId }),
                  }),
                },
              );
              const result = await response.json();
              if (!response.ok) {
                setSignedOut(response.status === 401);
                setError(result.error || `Your ${kind} could not be created.`);
                return;
              }
              dialog.current?.close();
              setNotice(`Created “${result[kind].name}”.`);
              router.refresh();
            } catch {
              setError(
                "We couldn’t confirm the save. Check the list before retrying to avoid a duplicate.",
              );
            } finally {
              lock.current = false;
              setBusy(false);
            }
          }}
        >
          <label htmlFor={`${id}-name`}>
            {project ? "Project" : "Folder"} name
            <input
              id={`${id}-name`}
              name="name"
              required
              maxLength={200}
              autoFocus
              disabled={busy}
              placeholder={project ? "e.g. Sarah’s wedding" : "e.g. First Edit"}
            />
          </label>
          {project && (
            <label htmlFor={`${id}-description`}>
              Description <span className="auth-hint">Optional</span>
              <textarea
                id={`${id}-description`}
                name="description"
                maxLength={10000}
                rows={3}
                disabled={busy}
              />
            </label>
          )}
          {error && (
            <p className="lab-error" role="alert">
              {error} {signedOut && <Link href="/sign-in">Sign in again</Link>}
            </p>
          )}
          <div className="dialog-actions">
            <button
              className="lab-clear"
              type="button"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </button>
            <button className="button" type="submit" disabled={busy}>
              {busy ? "Creating…" : `Create ${kind}`}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

export function DeleteCollectionButton({
  kind,
  name,
  endpoint,
  redirectTo,
}: {
  kind: Kind;
  name: string;
  endpoint: string;
  redirectTo?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const id = useId();
  const router = useRouter();
  return (
    <>
      <button
        className="collection-delete"
        type="button"
        aria-label={`Delete ${kind} ${name}`}
        onClick={() => {
          setError("");
          dialog.current?.showModal();
        }}
      >
        Delete {kind}
      </button>
      <dialog
        ref={dialog}
        className="collection-dialog"
        aria-labelledby={`${id}-title`}
        onCancel={(event) => {
          if (lock.current) event.preventDefault();
        }}
      >
        <h2 id={`${id}-title`}>Delete {kind}?</h2>
        <p>
          Delete <strong>{name}</strong>
          {kind === "project" ? " and its empty folders" : ""}? This cannot be
          undone.
        </p>
        <p className="auth-hint">
          Collections containing photos are protected until photo and storage
          cleanup is available.
        </p>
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
            onClick={() => dialog.current?.close()}
          >
            Cancel
          </button>
          <button
            className="danger-button"
            type="button"
            disabled={busy}
            onClick={async () => {
              if (lock.current) return;
              lock.current = true;
              setBusy(true);
              setError("");
              try {
                const response = await fetch(endpoint, { method: "DELETE" });
                const result = await response.json();
                if (!response.ok) {
                  setError(
                    result.error || `Your ${kind} could not be deleted.`,
                  );
                  return;
                }
                dialog.current?.close();
                if (redirectTo) router.push(redirectTo);
                router.refresh();
              } catch {
                setError(
                  "Could not confirm deletion. Refresh the list before trying again.",
                );
              } finally {
                lock.current = false;
                setBusy(false);
              }
            }}
          >
            {busy ? "Deleting…" : `Delete ${kind}`}
          </button>
        </div>
      </dialog>
    </>
  );
}
