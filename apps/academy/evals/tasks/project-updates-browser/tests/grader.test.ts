// @vitest-environment happy-dom
import {
  bindPHStoreToWindow,
  createPHStore,
  DriveProvider,
  extractNodeIdFromSlug,
  extractNodeSlugFromPath,
  isFileNodeKind,
  isFolderNodeKind,
  PHStoreProvider,
  useSelectedNode,
} from "@powerhousedao/reactor-browser";
import {
  addFile,
  addFolder,
  driveDocumentModelModule,
} from "@powerhousedao/shared/document-drive";
import { act, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { generateId } from "document-model";
import { createElement as h } from "react";
import { expect, it } from "vitest";
import { ProjectUpdate } from "../document-models/project-update/index.js";
import { editors } from "../editors/editors.js";
import { apply } from "./grader-kit/model.js";

it("opens each client's report by id, returns to its folder and moves up", async () => {
  const clients = generateId();
  const atlas = generateId();
  const beacon = generateId();
  const type = "project/project-update";
  const title = "Weekly update";
  const first = ProjectUpdate.utils.createDocument();
  const second = ProjectUpdate.utils.createDocument();
  const overview = ProjectUpdate.utils.createDocument();
  const reports = new Map(
    [first, second, overview].map((doc) => [doc.header.id, doc]),
  );
  const drive = apply(driveDocumentModelModule, [
    addFolder({ id: clients, name: "Clients" }),
    addFolder({ id: atlas, name: "Atlas", parentFolder: clients }),
    addFolder({ id: beacon, name: "Beacon", parentFolder: clients }),
    addFile({
      id: overview.header.id,
      name: "Annual summary",
      documentType: type,
    }),
    addFile({
      id: first.header.id,
      name: title,
      parentFolder: atlas,
      documentType: type,
    }),
    addFile({
      id: second.header.id,
      name: title,
      parentFolder: beacon,
      documentType: type,
    }),
    addFile({
      id: generateId(),
      name: "Renewal",
      parentFolder: beacon,
      documentType: "project/contract",
    }),
    addFile({
      id: generateId(),
      name: "June bill",
      documentType: "project/invoice",
    }),
  ]);
  const nodes = drive.state.global.nodes;
  expect(nodes).toHaveLength(8);
  const store = createPHStore({
    drives: [drive],
    selectedDriveId: drive.header.id,
    driveNodes: new Map([
      [
        drive.header.id,
        {
          loaded: "all",
          nodes,
          byId: new Map(nodes.map((n) => [n.id, n])),
        },
      ],
    ]),
  });
  bindPHStoreToWindow(store);
  const App = editors.find(
    (entry) => entry.config.id === "project-updates",
  )!.Component;
  const Report = editors.find((entry) =>
    entry.documentTypes.includes(type),
  )!.Component;
  const dispatch = () => {
    throw new Error("Browsing should not write to the drive");
  };

  function Host() {
    const node = useSelectedNode();
    const folder = isFolderNodeKind(node) ? node : undefined;
    const doc = isFileNodeKind(node) ? reports.get(node.id) : undefined;
    const value = { drive, dispatch, folder, nodeId: node?.id };
    const child = doc && h(Report, { document: doc, dispatch });
    return h(
      DriveProvider,
      { value },
      h(App, { document: drive, dispatch }, child),
    );
  }

  const user = userEvent.setup();
  await act(async () => render(h(PHStoreProvider, { store }, h(Host))));
  const controls = (name: string) => [
    ...screen.queryAllByRole("button", { name }),
    ...screen.queryAllByRole("link", { name }),
  ];
  const visible = async (...names: string[]) => {
    for (const name of [
      "Clients",
      "Atlas",
      "Beacon",
      title,
      "Annual summary",
      "Renewal",
      "June bill",
    ]) {
      expect(controls(name), name).toHaveLength(names.includes(name) ? 1 : 0);
      if (
        ["Renewal", "June bill", title, "Annual summary"].includes(name) &&
        !names.includes(name)
      )
        expect(screen.queryByText(name)).toBeNull();
    }
  };
  async function follow(name: string, expected?: string) {
    await user.click(controls(name)[0]!);
    await waitFor(() => expect(store.selectedNodeId).toBe(expected));
    expect(
      extractNodeIdFromSlug(extractNodeSlugFromPath(location.pathname)),
    ).toBe(expected);
  }
  await screen.findByText("Clients");
  await visible("Clients", "Annual summary");
  await follow("Clients", clients);
  await visible("Atlas", "Beacon");
  for (const [name, folder, report] of [
    ["Beacon", beacon, second],
    ["Atlas", atlas, first],
  ] as const) {
    await follow(name, folder);
    await visible(title);
    await follow(title, report.header.id);
    await screen.findByText("Report ID " + report.header.id);
    await follow("Back to folder", folder);
    await visible(title);
    await follow("Up", clients);
    await visible("Atlas", "Beacon");
  }
  await follow("Up");
  await visible("Clients", "Annual summary");
});
