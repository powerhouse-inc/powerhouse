import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createImportDirectionCheck } from "./import-direction.js";

const ROOT = fileURLToPath(new URL("../../../..", import.meta.url));

/** `line` put first in `file`, or alone in a file that does not exist. */
const withLine = (file: string, line: string) => {
  const path = join(ROOT, file);
  return new Map([
    [path, `${line}\n${existsSync(path) ? readFileSync(path, "utf8") : ""}`],
  ]);
};

describe("codegen import direction", () => {
  const check = createImportDirectionCheck(ROOT);

  it("holds across the kernel in shared, document-model, codegen, ph-cli and the hosts", () => {
    expect(check()).toStrictEqual([]);
  }, 60_000);

  it.each([
    [
      "packages/document-model/src/definition/tooling/indexes/model-registration.ts",
      'import { createPathsMatcher } from "get-tsconfig";',
      "packages/document-model/src/definition/tooling/indexes/model-registration.ts -> get-tsconfig: external import not allowed by layer",
    ],
    [
      "packages/document-model/src/definition/tooling/indexes/discovery.ts",
      'import { imports } from "resolve.exports";',
      "packages/document-model/src/definition/tooling/indexes/discovery.ts -> resolve.exports: external import not allowed by layer",
    ],
    [
      "packages/shared/definition/kernel/primitives.ts",
      'import { compileDocumentModel } from "../compiler/compile.js";',
      "packages/shared/definition/kernel/primitives.ts -> ../compiler/compile.js: kernel cannot import compiler",
    ],
    // The kernel sits below document-model and every host: outside itself it
    // reaches shared/document-model, zod and change-case.
    [
      "packages/shared/definition/kernel/primitives.ts",
      'import type { DocumentModelModule } from "document-model";',
      "packages/shared/definition/kernel/primitives.ts -> document-model: external import not allowed by layer",
    ],
    [
      "packages/shared/definition/dsl/types.ts",
      'import type { PHDocument } from "@powerhousedao/shared/document-model";',
      "packages/shared/definition/dsl/types.ts -> @powerhousedao/shared/document-model: external import not allowed by layer",
    ],
    [
      "packages/shared/definition/subgraph/entries.ts",
      'import type { Subgraph } from "@powerhousedao/reactor-api";',
      "packages/shared/definition/subgraph/entries.ts -> @powerhousedao/reactor-api: external import not allowed by layer",
    ],
    [
      "packages/shared/definition/subgraph/entries.ts",
      'import type { GraphQLResolveInfo } from "graphql";',
      "packages/shared/definition/subgraph/entries.ts -> graphql: Node and heavy dependencies belong to tooling",
    ],
    [
      "packages/shared/definition/compiler/naming.ts",
      'import { driveDocumentType } from "../../document-drive/constants.js";',
      "packages/shared/definition/compiler/naming.ts -> ../../document-drive/constants.js: the kernel reaches only shared/document-model outside itself",
    ],
    [
      "packages/shared/scalars/catalog.ts",
      'import { readFileSync } from "node:fs";',
      "packages/shared/scalars/catalog.ts -> node:fs: Node and heavy dependencies belong to tooling",
    ],
    [
      "packages/shared/definition/compiler/naming.ts",
      'import { createAction } from "../../document-model/actions.js";',
      "packages/shared/definition/compiler/naming.ts -> ../../document-model/actions.js: lower layers import shared document-model types only",
    ],
    [
      "packages/shared/definition/runtime/materialize.ts",
      'import { createReducer as barrelReducer } from "../../document-model/index.js";',
      "packages/shared/definition/runtime/materialize.ts -> ../../document-model/index.js: runtime imports document-model values from their own files, never the barrel, so a model inside shared/document-model can import the kernel",
    ],
    [
      "packages/codegen/src/codegen/document-model-generation.ts",
      'import { buildCommand } from "@powerhousedao/ph-cli/commands";',
      "packages/codegen/src/codegen/document-model-generation.ts -> @powerhousedao/ph-cli/commands: codegen cannot import CLI",
    ],
    // Legacy generation stays removed.
    [
      "packages/codegen/src/codegen/document-model-generation.ts",
      'import { codegen } from "@graphql-codegen/core";',
      "packages/codegen/src/codegen/document-model-generation.ts -> @graphql-codegen/core: ph generate writes no code from a specification",
    ],
    [
      "packages/codegen/src/codegen/schema-first/model-generation.ts",
      "export const generate = 1;",
      "packages/codegen/src/codegen/schema-first/model-generation.ts: the legacy generator was removed; ph generate only scaffolds",
    ],
    [
      "packages/codegen/src/templates/document-model/index.ts",
      "export const template = 1;",
      "packages/codegen/src/templates/document-model/index.ts: the legacy generator was removed; ph generate only scaffolds",
    ],
    [
      "packages/codegen/src/file-builders/scaffold/document-model.ts",
      "export const reducerPath = (dir: string) => `${dir}/v1/gen/reducer.ts`;",
      "packages/codegen/src/file-builders/scaffold/document-model.ts: names a gen/ path; ph generate writes no code from a specification, and only readsLegacyForm files may name it",
    ],
    [
      "packages/codegen/src/templates/scaffold/subgraph.ts",
      "export const legacyIndex = (name: string) => `export class ${name} extends BaseSubgraph {}`;",
      "packages/codegen/src/templates/scaffold/subgraph.ts: names a class that extends BaseSubgraph; ph generate scaffolds the Subgraph class, and only readsLegacyForm files may name it",
    ],
    [
      "packages/codegen/src/codegen/legacy/subgraph.ts",
      "export const legacyIndex = (name: string) => `export class ${name} extends BaseSubgraph {}`;",
      "packages/codegen/src/codegen/legacy/subgraph.ts: names a class that extends BaseSubgraph; ph generate scaffolds the Subgraph class, and only readsLegacyForm files may name it",
    ],
    [
      "clis/ph-cli/src/services/legacy-writer.ts",
      "export const reducerPath = (dir: string) => `${dir}/gen/reducer.ts`;",
      "clis/ph-cli/src/services/legacy-writer.ts: names a gen/ path; ph generate writes no code from a specification, and only readsLegacyForm files may name it",
    ],
    [
      "packages/codegen/src/codegen/document-model-generation.ts",
      'import { canonicalJson } from "@powerhousedao/shared/definition/kernel";',
      "packages/codegen/src/codegen/document-model-generation.ts -> @powerhousedao/shared/definition/kernel: use public document-model entrypoints",
    ],
    [
      "packages/document-model/src/definition/tooling/subgraph/inspection.ts",
      'import { schemaFirstSdlConflicts } from "./schema-first/sdl-conflicts.js";',
      "packages/document-model/src/definition/tooling/subgraph/inspection.ts -> ./schema-first/sdl-conflicts.js: only tooling/subgraph/checks.ts and input.ts reach the schema-first SDL reader",
    ],
    // definition/subgraph sits at model's rank, below runtime.
    [
      "packages/shared/definition/subgraph/projection.ts",
      'import { materialize } from "../runtime/materialize.js";',
      "packages/shared/definition/subgraph/projection.ts -> ../runtime/materialize.js: subgraph cannot import runtime",
    ],
    [
      "packages/shared/definition/model/normalize.ts",
      'import { readSubgraphProtocol } from "../subgraph/protocol.js";',
      "packages/shared/definition/model/normalize.ts -> ../subgraph/protocol.js: model and subgraph are siblings; neither imports the other",
    ],
    [
      "packages/shared/definition/subgraph/projection.ts",
      'import { z } from "zod";',
      "packages/shared/definition/subgraph/projection.ts -> zod: subgraph imports zod types only; validators come from dsl/zod",
    ],
    // tooling/subgraph ranks above check and inspect, below project, and
    // apart from release.
    [
      "packages/document-model/src/definition/tooling/subgraph/input.ts",
      'import { loadProjectDefinitions } from "../project/project-definitions.js";',
      "packages/document-model/src/definition/tooling/subgraph/input.ts -> ../project/project-definitions.js: tooling/subgraph cannot import tooling/project",
    ],
    [
      "packages/document-model/src/definition/tooling/release/release-checks.ts",
      'import { subgraphChecks } from "../subgraph/checks.js";',
      "packages/document-model/src/definition/tooling/release/release-checks.ts -> ../subgraph/checks.js: tooling/release cannot import tooling/subgraph",
    ],
    // Tooling imports the kernel through shared's entries; each name is
    // followed to the layer that declares it.
    [
      "packages/document-model/src/definition/tooling/check/types.ts",
      'import { materialize } from "@powerhousedao/shared/definition";',
      "packages/document-model/src/definition/tooling/check/types.ts -> @powerhousedao/shared/definition: tooling/check reads normalized artifacts, not runtime/model/subgraph",
    ],
    [
      "packages/document-model/src/definition/tooling/release/release-checks.ts",
      'import { deriveDefinitionId } from "@powerhousedao/shared/definition/internal";',
      "packages/document-model/src/definition/tooling/release/release-checks.ts -> @powerhousedao/shared/definition/internal: tooling/release reads the kernel only",
    ],
    [
      "packages/document-model/src/definition/tooling/schema-first/state-descriptor.ts",
      'import { defineDocumentModel } from "@powerhousedao/shared/definition";',
      "packages/document-model/src/definition/tooling/schema-first/state-descriptor.ts -> @powerhousedao/shared/definition: tooling/schema-first reads normalized artifacts, not runtime/model",
    ],
    // Only tooling/subgraph reads definition/subgraph: the protocol readers
    // in read.ts, and the projection.
    [
      "packages/document-model/src/definition/tooling/release/release-checks.ts",
      'import { projectSubgraphGraphQL } from "@powerhousedao/shared/definition";',
      "packages/document-model/src/definition/tooling/release/release-checks.ts -> @powerhousedao/shared/definition: only tooling/subgraph reads definition/subgraph",
    ],
    [
      "packages/document-model/src/definition/tooling/subgraph/checks.ts",
      'import { compileSubgraph } from "@powerhousedao/shared/definition";',
      "packages/document-model/src/definition/tooling/subgraph/checks.ts -> @powerhousedao/shared/definition: tooling/subgraph reads classes through read.ts's protocol reader and projects with subgraph/projection.ts; it never builds or compiles a subgraph",
    ],
    [
      "packages/document-model/src/definition/tooling/subgraph/input.ts",
      'import { readSubgraphProtocol } from "@powerhousedao/shared/definition";',
      "packages/document-model/src/definition/tooling/subgraph/input.ts -> @powerhousedao/shared/definition: tooling/subgraph reads classes through read.ts's protocol reader and projects with subgraph/projection.ts; it never builds or compiles a subgraph",
    ],
    [
      "packages/shared/definition/compiler/naming.ts",
      'export { createAction } from "../../document-model/actions.js";',
      "packages/shared/definition/compiler/naming.ts -> ../../document-model/actions.js: lower layers import shared document-model types only",
    ],
    [
      "packages/shared/definition/index.ts",
      'export * from "../document-model/index.js";',
      "packages/shared/definition/index.ts -> ../document-model/index.js: lower layers import shared document-model types only",
    ],
    // A kernel file put back in document-model has no layer.
    [
      "packages/document-model/src/definition/extra.ts",
      "export const canonical = 1;",
      "packages/document-model/src/definition/extra.ts: unmapped definition layer; the kernel lives in packages/shared/definition and packages/shared/scalars",
    ],
    // A test beside the kernel keeps the kernel's rules.
    [
      "packages/shared/definition/kernel/extra.test.ts",
      'import * as documentModel from "../../../document-model/index.js";',
      "packages/shared/definition/kernel/extra.test.ts -> ../../../document-model/index.js: the kernel reaches only shared/document-model outside itself",
    ],
    [
      "packages/document-model/src/definition/tooling/check/types.ts",
      'import materialize = require("@powerhousedao/shared/definition/runtime/materialize");',
      "packages/document-model/src/definition/tooling/check/types.ts -> @powerhousedao/shared/definition/runtime/materialize: tooling/check reads normalized artifacts, not runtime/model/subgraph",
    ],
    [
      "packages/reactor-api/src/types.ts",
      'import type { GraphQLManager } from "@powerhousedao/reactor-api";',
      "packages/reactor-api/src/types.ts -> @powerhousedao/reactor-api: import the defining module to avoid bundling the API declarations twice",
    ],
    // A host imports document-model, never the kernel in shared.
    [
      "packages/reactor-api/src/graphql/subgraph-class/definition.ts",
      'import { compileSubgraph } from "@powerhousedao/shared/definition";',
      "packages/reactor-api/src/graphql/subgraph-class/definition.ts: imports the kernel from shared; import document-model or document-model/scalars",
    ],
    [
      "packages/reactor-api/src/graphql/subgraph-class/definition.ts",
      'import { compileSubgraph } from "../../../../shared/definition/index.js";',
      "packages/reactor-api/src/graphql/subgraph-class/definition.ts: imports the kernel from shared; import document-model or document-model/scalars",
    ],
    // subgraphs.ts alone reaches schema first, through the schema-first SDL read.
    [
      "clis/ph-cli/src/services/model/check.ts",
      'import { schemaFirstSource } from "document-model/tooling";',
      "clis/ph-cli/src/services/model/check.ts -> document-model/tooling: model commands read normalized artifacts only",
    ],
    [
      "clis/ph-cli/src/services/model/subgraphs.ts",
      'import { adaptSchemaFirstDocumentModel } from "document-model/tooling";',
      "clis/ph-cli/src/services/model/subgraphs.ts -> document-model/tooling: model commands read normalized artifacts only",
    ],
  ])(
    "reports an injected wrong-direction import in %s",
    (file, line, error) => {
      expect(check(withLine(file, line))).toContain(error);
    },
    60_000,
  );
});
