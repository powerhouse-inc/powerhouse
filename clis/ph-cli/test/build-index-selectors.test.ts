import { compileIndexSelectors } from "@powerhousedao/codegen";
import {
  createIndexSelectorExecutor,
  projectModelIndex,
  validateModelIndex,
  type IndexSelectorProgram,
} from "document-model";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "tsdown";
import { afterEach, beforeEach, expect, it } from "vitest";
import { indexSelectorPlugins } from "../src/services/package-build/steps/index-selectors.js";

const model = `
  import {defineDocumentModel,materialize,ph} from "document-model";
  const score=ph.Int({required:true});
  const invoice=defineDocumentModel({
    id:"billing/invoice",name:"Invoice",description:"",extension:"invoice",version:1,author:{name:"Billing"},
    scopes:{
      global:{schema:ph.object("InvoiceState",{fields:{score}}),initialValue:{score:0}},
      local:{schema:ph.object("InvoiceLocalState",{fields:{seen:ph.Boolean()}}),initialValue:{seen:null}},
    },
  });
  const version=invoice.version({modules:[],indexes:({index,doc})=>({
    risk:index.compute({revision:1,key:[ph.String()],inputs:{score:doc.state.global.score},select:({score})=>[score>80?"HIGHER":"LOW"]}),
  })});
  export const Invoice=materialize(version);
`;
const barrel = `
  export {Invoice} from "./invoice.js";
  export const indexSelectorPrograms: readonly import("document-model").IndexSelectorProgram[] = [];
`;
const specifier = "./document-models/invoice.ts";
let projectRoot: string;
let entry: string;
let index: string;
beforeEach(() => {
  projectRoot = mkdtempSync(join(tmpdir(), "ph-bundle-index-"));
  mkdirSync(join(projectRoot, "node_modules"));
  symlinkSync(
    join(import.meta.dirname, "../node_modules/document-model"),
    join(projectRoot, "node_modules/document-model"),
    "junction",
  );
  writeFileSync(join(projectRoot, "package.json"), '{"type":"module"}');
  mkdirSync(join(projectRoot, "document-models"));
  index = join(projectRoot, "document-models/index.ts");
  entry = join(projectRoot, specifier);
  writeFileSync(index, barrel);
  writeFileSync(entry, model);
});
afterEach(() => rmSync(projectRoot, { recursive: true, force: true }));

function checkedBuild() {
  const { programs, diagnostics } = compileIndexSelectors({
    entry,
    documentType: "billing/invoice",
    version: 1,
  });
  expect(diagnostics).toEqual([]);
  expect(programs).toHaveLength(1);
  const plans = programs.map((selector) => ({
    id: ["billing/invoice", 1, "risk"] as const,
    declaration: { specifier },
    plan: { source: "model" as const, selector },
  }));
  return {
    projectRoot,
    findings: { indexManifest: { selectors: programs, plans } },
  };
}
it.each(["node", "browser"] as const)(
  "executes only the approved program from the %s bundle",
  async (platform) => {
    const ctx = checkedBuild();
    const outDir = join(projectRoot, "dist");
    await build({
      config: false,
      entry: { index },
      outDir,
      platform,
      dts: false,
      logLevel: "silent",
      deps: { neverBundle: ["document-model"] },
      plugins: await indexSelectorPlugins(ctx),
      format: "esm",
    });
    const filename = readdirSync(outDir).find((file) =>
      /^index\.m?js$/.test(file),
    );
    expect(filename).toBeDefined();
    const result = createRequire(import.meta.url)(join(outDir, filename!)) as {
      Invoice: { indexes: { risk: unknown } };
      indexSelectorPrograms: readonly IndexSelectorProgram[];
    };
    const { risk } = result.Invoice.indexes;
    validateModelIndex(risk);
    expect(risk.selector?.programDigest).toBe(
      ctx.findings.indexManifest.selectors[0].programDigest,
    );
    expect(result.indexSelectorPrograms).toEqual(
      ctx.findings.indexManifest.selectors,
    );
    const selectorExecutor = createIndexSelectorExecutor(
      result.indexSelectorPrograms,
    );
    const projection = await projectModelIndex(
      risk,
      {
        header: { id: "i1", branch: "main", documentType: "billing/invoice" },
        state: { document: { version: 1 }, global: { score: 81 } },
      },
      { selectorExecutor },
    );
    expect(projection.entries).toEqual([
      { documentId: "i1", branch: "main", key: ["HIGHER"] },
    ]);
    expect(readFileSync(entry, "utf8")).toBe(model);
    expect(readFileSync(index, "utf8")).toBe(barrel);
  },
);
it("rejects post-check source changes and missing or modified generated exports", async () => {
  const ctx = checkedBuild();
  writeFileSync(entry, model.replace(">80", ">90"));
  await expect(indexSelectorPlugins(ctx)).rejects.toThrow(
    "PH-DM-INDEX-REVISION",
  );
  writeFileSync(entry, model);
  writeFileSync(index, barrel.replace("= [];", "= [{}];"));
  await expect(indexSelectorPlugins(ctx)).rejects.toThrow(
    "PH-DM-INDEX-REVISION",
  );
  writeFileSync(index, 'export {Invoice} from "./invoice.js";');
  await expect(indexSelectorPlugins(ctx)).rejects.toThrow(
    "Regenerate document-models/index.ts",
  );
});
it("keeps packages without selectors off the selector build path", async () => {
  expect(await indexSelectorPlugins({ projectRoot, findings: {} })).toEqual([]);
});
