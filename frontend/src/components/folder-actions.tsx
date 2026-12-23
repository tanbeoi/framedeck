"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { DeleteCollectionButton } from "./collection-controls";
import { EditFolderButton } from "./edit-folder-button";

export function FolderActions({
  projectId,
  folder,
}: {
  projectId: string;
  folder: { id: string; name: string; parent_folder_id: string | null };
}) {
  const disclosure = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const [open, setOpen] = useState(false);

  const dismiss = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const details = disclosure.current;
    if (!details) return;
    function handleOutside(event: PointerEvent) {
      if (
        details &&
        event.target instanceof Node &&
        !details.contains(event.target) &&
        !details.querySelector("dialog[open]")
      )
        setOpen(false);
    }
    document.addEventListener("pointerdown", handleOutside);
    details.addEventListener("close", dismiss, true);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      details.removeEventListener("close", dismiss, true);
    };
  }, [dismiss, open]);

  return (
    <div
      className="folder-actions"
      ref={disclosure}
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          open &&
          !event.currentTarget.querySelector("dialog[open]")
        ) {
          event.preventDefault();
          dismiss();
        }
      }}
    >
      <button
        className="folder-actions-trigger"
        type="button"
        ref={trigger}
        aria-label={`Options for ${folder.name}`}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden="true">⋮</span>
      </button>
      <div className="folder-menu-panel" id={menuId} hidden={!open}>
        <EditFolderButton mode="rename" folder={folder} projectId={projectId} />
        <EditFolderButton mode="move" folder={folder} projectId={projectId} />
        <DeleteCollectionButton
          kind="folder"
          name={folder.name}
          endpoint={`/api/projects/${projectId}/folders/${folder.id}`}
        />
      </div>
    </div>
  );
}
