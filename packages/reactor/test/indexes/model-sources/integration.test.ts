import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { it, onTestFinished } from "vitest";

it("loads the same indexed model from a literal file path on the host and worker", async () => {
  const dir = await mkdtemp(join(tmpdir(), "Project #1 – 50% "));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "document%20model.mjs");
  await writeFile(
    path,
    `
 import {defineDocumentModel,materialize,ph} from ${JSON.stringify(import.meta.resolve("document-model"))};
 const model=defineDocumentModel({
   name:"Report",id:"test/report",extension:".report",description:"",version:1,author:{name:"Test"},
   scopes:{global:{schema:ph.object("ReportState",{fields:{total:ph.Int({required:true})}}),initialValue:{total:1}}}
 });
 export const Report=materialize(model.version({modules:[],indexes:({doc,index})=>({byTotal:index(doc.state.global.total)})}));
 `,
  );
  // Native import() handles URL fragments differently from Vitest's module runner.
  await promisify(execFile)(process.execPath, [
    "--import",
    import.meta.resolve("tsx"),
    fileURLToPath(new URL("./load.ts", import.meta.url)),
    path,
  ]);
});
