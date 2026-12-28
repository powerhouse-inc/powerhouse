// @vitest-environment happy-dom
import { randomUUID } from "node:crypto";
import {
  existsSync,
  readFileSync,
  realpathSync,
  renameSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import {
  bundleStack,
  ICON_SOURCE,
  loadAppJson,
  projectShell,
} from "@powerhousedao/desktop";
import type { Window as HappyWindow } from "happy-dom";
import { expect, it } from "vitest";
import { createInDrive } from "./grader-kit/host-fixture-client.js";
import { readDocument } from "./grader-kit/graphql.js";
import { cleanProject, runIn } from "./grader-kit/host-fixture-package.js";
import { temporaryDir } from "./grader-kit/host-fixture-process.js";
import { followDrive, withStack } from "./grader-kit/host-fixture-stack.js";

it("projects the Field Desk shell and opens the built work order without a development server", async () => {
  const root = cleanProject();
  const hostDir = join(root, "hosts/desktop");
  const app = loadAppJson(hostDir);
  const { shellDir } = projectShell({ hostDir, app, connectPort: 3000 });
  const conf = JSON.parse(
    readFileSync(join(shellDir, "tauri.conf.json"), "utf8"),
  );
  expect(conf).toMatchObject({
    productName: "Field Desk",
    identifier: "com.depot.fielddesk",
    app: {
      windows: [
        {
          title: "Field Desk",
          width: 1360,
          height: 860,
          minWidth: 960,
          minHeight: 640,
          resizable: true,
        },
      ],
    },
  });
  expect(conf.bundle.fileAssociations).toContainEqual(
    expect.objectContaining({
      name: "Work Order",
      ext: ["phd"],
      mimeType: "application/vnd.powerhouse.document+zip",
    }),
  );
  expect(readFileSync(join(shellDir, ICON_SOURCE))).toEqual(
    readFileSync("branding/depot.png"),
  );

  runIn(root, "pnpm", ["run", "field:build"]);
  const { stackDir } = bundleStack({
    projectRoot: root,
    shellProjectDir: shellDir,
    excludeDirs: [shellDir],
    vendor: false,
  });
  const assets = join(stackDir, ".ph/connect-build/dist");
  expect(
    existsSync(join(assets, "index.html")),
    "No staged Connect client",
  ).toBe(true);
  const load = createRequire(join(root, "package.json"));
  const built = (folder: string) => load(`./dist/browser/${folder}/index.js`);
  const { WorkOrderV1 } = built("document-models");
  expect(WorkOrderV1.documentModel.global.id).toBe("depot/work-order");
  let sample: Awaited<ReturnType<typeof createInDrive>>;
  const technician = "Rene-" + randomUUID();
  await withStack(
    "desktop",
    ["pnpm", "run", "field:start"],
    async ({ server, client, verbs }) => {
      expect(verbs).toMatchObject({ switchboard: "run", connect: "serve" });
      (window as unknown as HappyWindow).happyDOM.setURL(client);
      const page = document.createElement("template");
      page.innerHTML = await (await fetch(client)).text();
      const script = page.content
        .querySelector('script[type="module"][src]')
        ?.getAttribute("src");
      expect(script).toBeTruthy();
      const url = new URL(script!, client);
      expect(url.origin).toBe(new URL(client).origin);
      const js = await fetch(url);
      expect(js.ok).toBe(true);
      expect(
        Buffer.from(await js.arrayBuffer()).equals(
          readFileSync(join(assets, url.pathname)),
        ),
      ).toBe(true);
      const { document: current } = await followDrive(client, "powerhouse");
      expect((await readDocument(server + "/graphql", current.id)).id).toBe(
        current.id,
      );
    },
    root,
  );

  // Move the packaged services out of the project. Only the pinned dependencies
  // stand in for the installer's vendored runtime.
  const packaged = join(temporaryDir(), "stack");
  renameSync(stackDir, packaged);
  const dependencies = realpathSync(join(root, "node_modules"));
  symlinkSync(dependencies, join(packaged, "node_modules"));
  await withStack(
    "desktop",
    [join(packaged, "node_modules/.bin/ph-cli"), "run", "desktop"],
    async ({ server, client, verbs }) => {
      expect(verbs).toMatchObject({ switchboard: "run", connect: "serve" });
      (window as unknown as HappyWindow).happyDOM.setURL(client);
      const { graphql, document: drive } = await followDrive(
        client,
        "powerhouse",
      );
      sample = await createInDrive(
        graphql,
        drive.id,
        "Service pump",
        WorkOrderV1,
        WorkOrderV1.actions.assignTechnician({ technician }),
      );
      const { id } = sample.header;
      expect(await readDocument(server + "/graphql", id)).toMatchObject({
        id,
        name: "Service pump",
        state: { global: { technician } },
      });
    },
    packaged,
  );
  const { WorkOrderEditor } = built("editors");
  expect(WorkOrderEditor.documentTypes).toContain("depot/work-order");
  const { renderEditor, screen } = await import("./grader-kit/ui.js");
  const ui = await renderEditor(
    WorkOrderEditor.Component,
    sample!,
    WorkOrderV1.reducer,
  );
  try {
    const title = await screen.findByPlaceholderText(
      "Enter document name...",
      {},
      { timeout: 20_000 },
    );
    expect(title).toHaveProperty("value", "Service pump");
    await ui.user.clear(title);
    await ui.user.type(title, "Service complete{Enter}");
    expect(ui.document().header.name).toBe("Service complete");
    expect(ui.document().state.global).toMatchObject({ technician });
  } finally {
    ui.unmount();
  }
}, 525_000);
