import { addDocument, useDrives } from "@powerhousedao/reactor-browser";
import { useState } from "react";

export function createUpdate(driveId: string, title: string) {
  return addDocument(driveId, title, "project/project-update");
}

export function ProjectOverview({
  onNew,
}: {
  onNew?: (driveId: string) => void;
}) {
  const projects = useDrives() ?? [];
  const [selected, setSelected] = useState<string>();
  const driveId = selected ?? projects[0]?.header.id;
  return (
    <section>
      <h1>Project overview</h1>
      <label>
        Project
        <select
          value={driveId}
          onChange={(event) => setSelected(event.target.value)}
        >
          {projects.map(({ header }) => (
            <option key={header.id} value={header.id}>
              {header.name}
            </option>
          ))}
        </select>
      </label>
      <button
        disabled={!onNew || !driveId}
        onClick={() => driveId && onNew?.(driveId)}
      >
        New update
      </button>
    </section>
  );
}
