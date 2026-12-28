import { writeFileSync } from "node:fs";
import { seed } from "./mcp.mjs";

await seed(async (call) => {
  const { drives } = await call("getDrives");
  const driveId = drives.find((drive) => drive.name === "Vetra")?.id;
  const documentType = "powerhouse/document-editor";
  const status = await call("getCodegenStatus");
  if (!driveId || !status.active)
    throw new Error("Studio generator unavailable " + JSON.stringify(status));
  await call("getDocumentModelSchema", { type: documentType, compact: true });
  const draft = async (name) => {
    const { documentId } = await call("createDocument", {
      documentType,
      driveId,
      name,
    });
    const result = await call("addActions", {
      documentId,
      actions: [{ type: "SET_EDITOR_NAME", input: { name } }],
    });
    if (!result.success) throw new Error(JSON.stringify(result));
    const { document } = await call("getDocument", { documentId });
    if (document.state.global.status !== "DRAFT")
      throw new Error("Expected a draft");
    return document;
  };
  const target = await draft("Service visit");
  const other = await draft("Parts log");
  const ready = await call("getCodegenStatus", { waitSeconds: 60 });
  if (
    !ready.settled ||
    ![target, other].every((doc) =>
      ready.documents.some(
        (job) => job.documentId === doc.id && job.state === "skipped",
      ),
    )
  )
    throw new Error("Drafts did not settle " + JSON.stringify(ready));
  writeFileSync(
    "/opt/ph-evals/drafts.json",
    JSON.stringify({ driveId, target, other }),
  );
});
