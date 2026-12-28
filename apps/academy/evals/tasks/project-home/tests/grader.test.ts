// @vitest-environment happy-dom
import { createPHStore } from "@powerhousedao/reactor-browser";
import {
  addFile,
  driveDocumentModelModule,
} from "@powerhousedao/shared/document-drive";
import { screen, waitFor, within } from "@testing-library/react";
import type { PHDocument } from "document-model";
import { expect, it } from "vitest";
import { ProjectUpdate } from "../document-models/project-update/index.js";
import { openConnect } from "./grader-kit/client-router.js";

function projects() {
  const drives = ["Atlas", "Beacon"].map((name) => {
    const drive = driveDocumentModelModule.utils.createDocument();
    drive.header.name = name;
    drive.header.slug = name.toLowerCase();
    drive.state.global.name = name;
    return drive;
  });
  const saved: PHDocument[] = [];
  function nodes(id: string) {
    return drives.find((d) => d.header.id === id)!.state.global.nodes;
  }

  function open(path: string) {
    const store = createPHStore({ drives: [...drives] });
    const client = {
      read: {
        newDocument: (type: string) => {
          if (type !== "project/project-update")
            return Promise.reject(new Error("Unknown update type"));
          return Promise.resolve(ProjectUpdate.utils.createDocument());
        },
        drives: {
          listNodes: (id: string) => Promise.resolve({ results: nodes(id) }),
          getNode: (id: string, nodeId: string) =>
            Promise.resolve(nodes(id).find((n) => n.id === nodeId)),
        },
      },
      write: {
        drives: {
          addFile: (id: string, doc: PHDocument) => {
            const at = drives.findIndex((d) => d.header.id === id);
            if (at < 0) return Promise.reject(new Error("Unknown drive " + id));
            drives[at] = driveDocumentModelModule.reducer(
              drives[at]!,
              addFile({
                id: doc.header.id,
                name: doc.header.name,
                documentType: doc.header.documentType,
              }),
            );
            saved.push(doc);
            store.drives = [...drives];
            return Promise.resolve({ document: () => Promise.resolve(doc) });
          },
        },
      },
    };
    Object.assign(store, { reactorClient: client, fullReactorClient: client });
    return openConnect(path, { store });
  }
  return { open, drives, saved };
}

it("restores the chosen drive from a fresh URL, cancels, then creates only there", async () => {
  const { open, drives, saved } = projects();
  const beacon = drives[1]!.header.id;
  let app = await open("/");
  async function start() {
    await screen.findByRole("heading", { name: "Project overview" });
    await app.user.selectOptions(screen.getByLabelText("Project"), "Beacon");
    await app.user.click(screen.getByRole("button", { name: "New update" }));
    await screen.findByRole("dialog", { name: "New update" });
    const url = app.history.location.href;
    expect(url).not.toBe("/");
    app.close();
    app = await open(url);
    const modal = within(
      await screen.findByRole("dialog", { name: "New update" }),
    );
    expect(modal.getByText(/Beacon/)).toBeTruthy();
    return modal;
  }

  try {
    const first = await start();
    await app.user.click(first.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      screen.getByRole("heading", { name: "Project overview" }),
    ).toBeTruthy();
    expect(saved).toEqual([]);
    const second = await start();
    await app.user.type(second.getByLabelText("Title"), "Bridge inspection");
    await app.user.click(second.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.header).toMatchObject({
      name: "Bridge inspection",
      documentType: "project/project-update",
    });
    expect(drives[0]!.state.global.nodes).toEqual([]);
    expect(drives[1]!.header.id).toBe(beacon);
    expect(drives[1]!.state.global.nodes).toMatchObject([
      { id: saved[0]!.header.id, name: "Bridge inspection" },
    ]);
  } finally {
    app.close();
  }
});

it("keeps the standard drive browser and settings routes available", async () => {
  const { open } = projects();
  const drive = await open("/d/beacon");
  try {
    expect(
      await screen.findByRole("table", { name: "Directory listing" }),
    ).toBeTruthy();
  } finally {
    drive.close();
  }
  const settings = await open("/settings/appearance");
  try {
    expect(
      await screen.findByRole("navigation", { name: "Settings" }),
    ).toBeTruthy();
  } finally {
    settings.close();
  }
});
