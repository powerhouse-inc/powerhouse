import assert from "node:assert/strict";
import { relative } from "node:path";
import { resolveModelSources } from "../../../src/core/model-sources.js";
import { loadDocumentModelSpec } from "../../../src/executor/worker/load-spec.js";

const path = process.argv[2];
const { modules, manifest } = await resolveModelSources([
  { filePath: relative(process.cwd(), path), exportName: "Report" },
  { filePath: path },
]);
assert.equal(modules.length, 1);
assert.equal(manifest.length, 1);
assert.deepEqual(manifest[0].spec.module, {
  filePath: path,
  exportName: "Report",
});
const worker = await loadDocumentModelSpec(structuredClone(manifest[0].spec));
assert.equal(worker.documentModel.global.id, "test/report");
assert.ok(worker.indexes?.byTotal);
assert.equal(
  worker.indexes.byTotal.planDigest,
  modules[0].indexes?.byTotal.planDigest,
);
