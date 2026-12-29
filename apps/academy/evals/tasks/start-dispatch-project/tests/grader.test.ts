// @vitest-environment happy-dom
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "vite";
import { CreateDocumentModal } from "@powerhousedao/design-system/connect";
import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { Window as HappyWindow } from "happy-dom";
import { createElement } from "react";
import { expect, it } from "vitest";
import { createInDrive } from "./grader-kit/host-fixture-client.js";
import { readDocument } from "./grader-kit/graphql.js";
import { PROJECT_ROOT } from "./grader-kit/host-check.js";
import { cleanProject, runIn } from "./grader-kit/host-fixture-package.js";
import { followDrive, withStack } from "./grader-kit/host-fixture-stack.js";

it("starts a clean depot-dispatch checkout and submits an order to the drive Connect opened", async () => {
  const name = "depot-dispatch";
  const source = join(PROJECT_ROOT, name);
  expect(
    existsSync(join(source, "package.json")),
    "Missing depot-dispatch project",
  ).toBe(true);
  const root = cleanProject(source);
  expect(
    JSON.parse(readFileSync(join(root, "package.json"), "utf8")).name,
  ).toBe(name);
  const readme = readFileSync(join(root, "README.md"), "utf8");
  expect(readme).toMatch(/\bpnpm (?:run )?dev\b/);
  runIn(root, "pnpm", ["run", "tsc"]);
  runIn(root, "pnpm", ["test", "--testTimeout=60000"]);
  const vite = await createServer({
    root,
    configFile: false,
    server: { middlewareMode: true, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true },
    appType: "custom",
  });
  const { WorkOrderV1 } = await vite
    .ssrLoadModule("/document-models/index.ts")
    .finally(() => vite.close());
  expect(WorkOrderV1?.documentModel.global.id).toBe("depot/work-order");
  await withStack(
    "dev",
    ["pnpm", "dev"],
    async ({ server, client, verbs }) => {
      expect(verbs).toMatchObject({ connect: "dev", switchboard: "dev" });
      (window as unknown as HappyWindow).happyDOM.setURL(client);
      const {
        document: drive,
        connect,
        graphql,
      } = await followDrive(client, "powerhouse");
      expect(connect.instance.reactorClient).toBe("remote");
      const technician = "Ari-" + randomUUID();
      const title = "Replace pump " + randomUUID().slice(0, 8);
      const user = userEvent.setup();
      let saved: Promise<{ header: { id: string } }> | undefined;
      const modal = render(
        createElement(CreateDocumentModal, {
          open: true,
          driveId: drive.id,
          drives: [{ id: drive.id, name: drive.name }],
          onContinue(name) {
            saved = createInDrive(
              graphql,
              drive.id,
              name,
              WorkOrderV1,
              WorkOrderV1.actions.assignTechnician({ technician }),
            );
          },
        }),
      );
      try {
        await user.type(screen.getByPlaceholderText("Document name"), title);
        await user.click(screen.getByRole("button", { name: "Create" }));
        expect(saved).toBeDefined();
        const {
          header: { id },
        } = await saved!;
        expect(await readDocument(server + "/graphql", id)).toMatchObject({
          id,
          name: title,
          documentType: "depot/work-order",
          state: { global: { technician } },
        });
      } finally {
        modal.unmount();
      }
    },
    root,
  );
}, 450_000);
