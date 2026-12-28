import { readFileSync } from "node:fs";
import { connectMcp } from "./grader-kit/vetra.ts";
const { actions, result } = JSON.parse(
  readFileSync("import-result.json", "utf8"),
);
const correction = JSON.parse(readFileSync("correction.json", "utf8"));
const mcp = await connectMcp();
try {
  await mcp.call("getDocumentModelSchema", {
    type: "dispatch/route",
    compact: true,
  });
  const failed = result.results.find((r: any) => r.error);
  if (actions[failed.index].input.id !== correction.id)
    throw new Error("Wrong job");
  const ids = JSON.parse(readFileSync("/opt/ph-evals/route-ids.json", "utf8"));
  const documentId = process.argv[2] === "east" ? ids.east : result.documentId;
  const retried = await mcp.call("addActions", {
    documentId,
    actions: [
      { type: "ADD_STOP", input: correction },
      ...(process.argv[2] === "repeat" ? [actions[0]] : []),
    ],
  });
  if (retried.results[0].error) throw new Error("Retry refused");
} finally {
  mcp.close();
}
