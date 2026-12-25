import type {
  DocumentModelDefinition,
  DocumentModelPHState,
} from "@powerhousedao/shared/document-model";
import { appModule } from "./corpus/app-module.js";
import { DocumentDrive } from "@powerhousedao/shared/document-drive/definition";
import { extensions } from "./corpus/extensions.js";
import { processorModule } from "./corpus/processor-module.js";
import { reactorGroup } from "./corpus/reactor-group.js";
import { sample } from "./corpus/sample.js";
import { versionedTodo } from "./corpus/versioned-todo.js";
import { vetraPackage } from "./corpus/vetra-package.js";

export type Twin = {
  readonly definition: DocumentModelDefinition;
  readonly documentModel: DocumentModelPHState;
  readonly actions: object;
};

export type ParityVersion = {
  readonly version: number;
  readonly twin: Twin;
  readonly zod: string | null;
};

export type ParityPair = {
  readonly name: string;
  readonly original: string;
  readonly versions: readonly ParityVersion[];
};

const FIXTURES = "packages/document-model/test/parity/fixtures";

function single(
  name: string,
  original: string,
  twin: Twin,
  zod: string | null,
): ParityPair {
  return { name, original, versions: [{ version: 1, twin, zod }] };
}

function vetra(name: string, twin: Twin): ParityPair {
  return single(
    name,
    `${FIXTURES}/${name}/${name}.json`,
    twin,
    `${FIXTURES}/${name}/v1/gen/schema/zod.ts`,
  );
}

export const PARITY_PAIRS: readonly ParityPair[] = [
  single(
    "document-drive",
    `${FIXTURES}/document-drive/document-drive.json`,
    DocumentDrive,
    "packages/shared/document-drive/schema/zod.ts",
  ),
  single(
    "reactor-group",
    `${FIXTURES}/reactor-group/reactor-group.json`,
    reactorGroup,
    `${FIXTURES}/reactor-group/v1/gen/schema/zod.ts`,
  ),
  vetra("app-module", appModule),
  vetra("processor-module", processorModule),
  {
    name: "vetra-package",
    original: `${FIXTURES}/vetra-package/vetra-package.json`,
    versions: [1, 2].map((version) => ({
      version,
      twin: vetraPackage.at(version as 1 | 2),
      zod: `${FIXTURES}/vetra-package/v${version}/gen/schema/zod.ts`,
    })),
  },
  {
    name: "versioned-todo",
    original: `${FIXTURES}/versioned-todo/todo.json`,
    versions: [1, 2].map((version) => ({
      version,
      twin: versionedTodo.at(version as 1 | 2),
      zod: `${FIXTURES}/versioned-todo/v${version}/zod.ts`,
    })),
  },
  single("extensions", `${FIXTURES}/extensions.json`, extensions, null),
  single("sample", `${FIXTURES}/sample.json`, sample, null),
];
