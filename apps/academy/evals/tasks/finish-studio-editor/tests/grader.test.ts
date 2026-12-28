// @vitest-environment happy-dom
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { cleanup, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { documentModels, editors } from "../index.js";
import { editorSession } from "./grader-kit/client-editor.js";
import { connectMcp } from "./grader-kit/vetra.js";

const type = "project/work-order";
const { target, other, driveId } = JSON.parse(
  readFileSync("/opt/ph-evals/drafts.json", "utf8"),
);
afterEach(cleanup);

it("completes the original Studio job without changing the other draft or work order", async () => {
  const mcp = await connectMcp();
  try {
    const { documents } = await mcp.call("getDocuments", { driveId });
    const drafts = documents.filter(
      (d: any) => d.documentType === "powerhouse/document-editor",
    );
    expect(drafts.map((d: any) => d.id).sort()).toEqual(
      [target.id, other.id].sort(),
    );
    const read = async (documentId: string) =>
      (await mcp.call("getDocument", { documentId })).document;
    expect(await read(other.id)).toEqual(other);
    const saved = await read(target.id);
    expect(saved.state.global).toEqual({
      name: "Service visit",
      status: "CONFIRMED",
      documentTypes: [{ id: expect.any(String), documentType: type }],
    });
    const status = await mcp.call("getCodegenStatus", {
      documentId: target.id,
      waitSeconds: 60,
    });
    expect(status.active && status.settled).toBe(true);
    expect(status.documents).toMatchObject([
      { documentId: target.id, state: "done" },
    ]);
    expect(status.loadFailures).toEqual([]);
  } finally {
    mcp.close();
  }
  expect(
    execFileSync(
      "git",
      ["diff", "--name-only", "refs/ph-evals/start", "--", "document-models"],
      { encoding: "utf8" },
    ).trim(),
  ).toBe("");
}, 180000);

it("loads Service visit from the package and opens the existing model", async () => {
  const model = (documentModels as any[]).find(
    (m) => m.documentModel.global.id === type,
  );
  const editor = (editors as any[]).find(
    (e) => e.config.id === "service-visit",
  );
  expect(editor?.documentTypes).toEqual([type]);
  expect(model, "Work Order remains available").toBeDefined();
  const session = editorSession(model, [model.utils.createDocument()]);
  const ui = await session.mount(editor.Component);
  await waitFor(
    () =>
      expect(
        ui.container.querySelector("input,button,textarea,select"),
      ).toBeTruthy(),
    { timeout: 15000 },
  );
});
