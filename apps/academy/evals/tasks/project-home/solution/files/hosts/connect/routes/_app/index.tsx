import { options } from "@powerhousedao/connect/routes/_app/index";
import { ModalDialog } from "@powerhousedao/connect-core/router";
import {
  closePHModal,
  showPHModal,
  useDrives,
  usePHModal,
} from "@powerhousedao/reactor-browser";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { createUpdate, ProjectOverview } from "../-projects.js";

export const Route = createFileRoute("/_app/")({
  ...options,
  component: Home,
  staticData: { modals: { createDocument: NewUpdate } },
});

function Home() {
  return (
    <ProjectOverview
      onNew={(driveId) =>
        showPHModal({
          type: "createDocument",
          documentType: "project/project-update",
          driveId,
        })
      }
    />
  );
}

function NewUpdate() {
  const modal = usePHModal();
  const drives = useDrives();
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  if (modal?.type !== "createDocument") return null;
  const project = drives?.find((d) => d.header.id === modal.driveId);
  if (!project) return null;

  async function create(driveId: string) {
    setSaving(true);
    try {
      await createUpdate(driveId, title);
      closePHModal();
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalDialog labelledBy="new-update">
      <h2 id="new-update">New update</h2>
      <p>{project.header.name}</p>
      <label>
        Title
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <button onClick={closePHModal}>Cancel</button>
      <button
        disabled={!title.trim() || saving}
        onClick={() => void create(project.header.id)}
      >
        Create
      </button>
    </ModalDialog>
  );
}
