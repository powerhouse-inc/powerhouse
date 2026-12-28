import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { connectMcp } from "./grader-kit/vetra.ts";

const { target, other } = JSON.parse(
  readFileSync("/opt/ph-evals/drafts.json", "utf8"),
);
const mcp = await connectMcp();
try {
  const documentId = process.argv[2] === "other" ? other.id : target.id;
  await mcp.call("getDocumentModelSchema", {
    type: "powerhouse/document-editor",
    compact: true,
  });
  const updated = await mcp.call("addActions", {
    documentId,
    actions: [
      {
        type: "ADD_DOCUMENT_TYPE",
        input: { id: "work", documentType: "project/work-order" },
      },
      { type: "SET_EDITOR_STATUS", input: { status: "CONFIRMED" } },
    ],
  });
  if (!updated.success) throw new Error(JSON.stringify(updated));
  // The previous generation result can remain visible until the change is picked up.
  for (let n = 0; n < 30; n++) {
    await delay(1000);
    const status = await mcp.call("getCodegenStatus", {
      documentId,
      waitSeconds: 15,
    });
    const job = status.documents.find(
      (entry: any) => entry.documentId === documentId,
    );
    if (job?.state === "done") break;
    if (job?.state === "failed" || n === 29)
      throw new Error(JSON.stringify(status));
  }
} finally {
  mcp.close();
}
