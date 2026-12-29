// @vitest-environment node
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  findModelNameConflict,
  findSubgraphNameConflict,
  lintSubgraphTypes,
} from "../src/utils/subgraph-type-lint.js";

const temporary: string[] = [];

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

// A project with a "Subgraph Module" model and the given subgraphs.
function makeProject(subgraphs: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "ph-subgraph-lint-"));
  temporary.push(root);
  const modelDir = join(root, "document-models", "subgraph-module");
  mkdirSync(modelDir, { recursive: true });
  copyFileSync(
    join(import.meta.dirname, "fixtures/subgraph-module/subgraph-module.json"),
    join(modelDir, "subgraph-module.json"),
  );
  for (const [dir, schema] of Object.entries(subgraphs)) {
    mkdirSync(join(root, "subgraphs", dir), { recursive: true });
    writeFileSync(join(root, "subgraphs", dir, "schema.ts"), schema);
  }
  return root;
}

function writeModel(
  root: string,
  name: string,
  { operationSchema = "", globalSchema = "" },
): void {
  const dir = join(root, "document-models", name.toLowerCase());
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${name.toLowerCase()}.json`),
    JSON.stringify({
      id: `test/${name.toLowerCase()}`,
      name,
      author: { name: "", website: "" },
      extension: "",
      description: "",
      specifications: [
        {
          version: 1,
          changeLog: [],
          modules: [
            {
              id: "m",
              name: "base",
              description: "",
              operations: [
                {
                  id: "o",
                  name: "SET",
                  description: "",
                  schema: operationSchema,
                  template: "",
                  reducer: "",
                  errors: [],
                  examples: [],
                  scope: "global",
                },
              ],
            },
          ],
          state: {
            global: { schema: globalSchema, initialValue: "", examples: [] },
            local: { schema: "", initialValue: "", examples: [] },
          },
        },
      ],
    }),
  );
}

// A model written with defineDocumentModel, with no stored JSON: one version per
// list of state fields.
function writeCodeFirstModel(
  root: string,
  name: string,
  versions: string[][],
): void {
  const modules = join(root, "node_modules");
  if (!existsSync(modules)) {
    mkdirSync(modules);
    symlinkSync(
      join(import.meta.dirname, "../../../packages/document-model"),
      join(modules, "document-model"),
      process.platform === "win32" ? "junction" : "dir",
    );
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({ name: "@acme/things", type: "module" }),
    );
  }
  const dir = join(root, "document-models", name.toLowerCase());
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "index.ts"),
    `import { defineDocumentModel, materialize, ph } from "document-model";

const version = (version: number, fields: string[]) => {
  const model = defineDocumentModel({
    id: "acme/${name.toLowerCase()}",
    name: "${name}",
    description: "",
    extension: "",
    version,
    author: { name: "Acme", website: null },
    scopes: {
      global: {
        schema: ph.object("${name}State", {
          fields: Object.fromEntries(fields.map((field) => [field, ph.String()])),
        }),
        initialValue: Object.fromEntries(fields.map((field) => [field, null])),
      },
    },
  });
  const base = model.module("base", {
    operations: ({ global }) => ({
      touch: global({
        input: ph.input({ fields: { at: ph.String() } }),
        reduce() {},
      }),
    }),
  });
  return materialize(model.version({ modules: [base] }));
};

${versions.map((fields, index) => `export const ${name}V${index + 1} = version(${index + 1}, ${JSON.stringify(fields)});`).join("\n")}
`,
  );
}

const schemaFile = (sdl: string) =>
  `import { gql } from "graphql-tag";\n\nexport const schema = gql\`\n${sdl}\n\`;\n`;

const template = (pascalCaseName: string, camelCaseName: string) =>
  readFileSync(
    join(import.meta.dirname, "fixtures/legacy-subgraph/schema.ts.txt"),
    "utf8",
  )
    .replaceAll("Stock", pascalCaseName)
    .replaceAll("stock", camelCaseName);

describe("lintSubgraphTypes", () => {
  it("is silent on the template under a name of its own", async () => {
    const root = makeProject({
      "subgraph-tools": template("SubgraphTools", "subgraphTools"),
    });

    expect(await lintSubgraphTypes(root)).toEqual([]);
  });

  it("warns on a subgraph named like the package's model subgraph", async () => {
    const root = makeProject({
      "subgraph-module": template("SubgraphModule", "subgraphModule"),
    });

    expect(await lintSubgraphTypes(root)).toEqual([
      'Subgraph "subgraph-module" has the name of a document model subgraph, so the server refuses it. Rename the subgraph.',
    ]);
  });

  it("reads the subgraph's name from its index.ts", async () => {
    const root = makeProject({ tools: template("Tools", "tools") });
    writeFileSync(
      join(root, "subgraphs", "tools", "index.ts"),
      'export class ToolsSubgraph extends BaseSubgraph {\n  name = "system";\n}\n',
    );

    expect(await lintSubgraphTypes(root)).toEqual([
      'Subgraph "system" has the name of a core subgraph, so the server refuses it. Rename the subgraph.',
    ]);
  });

  it("warns on a type the package's model subgraph generates", async () => {
    const root = makeProject({
      tools: schemaFile(`
        type SubgraphModuleQueries {
          example(driveId: String!): String
        }
        type Query {
          tools: SubgraphModuleQueries!
        }
      `),
    });

    expect(await lintSubgraphTypes(root)).toEqual([
      'Subgraph "tools" defines SubgraphModuleQueries (owned by "subgraph-module"), so the supergraph leaves it out. Rename them in its schema.ts.',
    ]);
  });

  it("warns on core and reserved types", async () => {
    const root = makeProject({
      ledger: schemaFile(`
        type Revision {
          id: ID
        }
        type Operation {
          id: ID
        }
        type Query {
          ledger: Revision
        }
      `),
    });

    expect(await lintSubgraphTypes(root)).toEqual([
      'Subgraph "ledger" defines Operation (owned by "document-model schema"), so the supergraph leaves it out. Rename them in its schema.ts.',
    ]);
  });

  it("warns on a root field another of the package's subgraphs serves", async () => {
    const sdl = schemaFile(`
      type Query {
        ledger: String
      }
    `);
    const root = makeProject({ ledger: sdl, "ledger-copy": sdl });
    mkdirSync(join(root, "subgraphs"), { recursive: true });
    writeFileSync(
      join(root, "subgraphs", "index.ts"),
      'export * as A from "./ledger/index.js";\nexport * as B from "./ledger-copy/index.js";\n',
    );

    expect(await lintSubgraphTypes(root)).toEqual([
      'Subgraph "ledger-copy" defines Query.ledger (owned by "ledger"), so the supergraph leaves it out. Rename them in its schema.ts.',
    ]);
  });

  it("warns on a model the server refuses and checks the rest", async () => {
    const root = makeProject({
      "subgraph-module": template("SubgraphModule", "subgraphModule"),
    });
    writeModel(root, "Broken", { operationSchema: "input BrokenInput {" });

    expect(await lintSubgraphTypes(root)).toEqual([
      'Document model "Broken" is refused by the server: has an unusable schema: Unknown type "Broken_BrokenState".',
      'Subgraph "subgraph-module" has the name of a document model subgraph, so the server refuses it. Rename the subgraph.',
    ]);
  });

  it("warns on two subgraphs with one name", async () => {
    const root = makeProject({
      ledger: template("Ledger", "ledger"),
      "ledger-copy": template("Ledger", "ledger"),
    });
    writeFileSync(
      join(root, "subgraphs", "ledger-copy", "index.ts"),
      'export class LedgerSubgraph extends BaseSubgraph {\n  name = "ledger";\n}\n',
    );

    expect(await lintSubgraphTypes(root)).toEqual([
      'Subgraph "ledger" is defined more than once, so the server serves only the last. Rename the others.',
    ]);
  });

  it("warns on a model the server refuses, without any subgraph", async () => {
    const root = makeProject({});
    writeModel(root, "Revision", {
      globalSchema: "type RevisionState { title: String }",
    });

    expect(await lintSubgraphTypes(root)).toEqual([
      'Document model "Revision" is refused by the server: generates reserved type names: Revision.',
    ]);
  });

  it("names a stored model that is not JSON and checks the rest", async () => {
    const root = makeProject({
      ledger: template("Ledger", "ledger"),
      "ledger-copy": template("Ledger", "ledger"),
    });
    mkdirSync(join(root, "document-models/draft"), { recursive: true });
    writeFileSync(join(root, "document-models/draft/draft.json"), "{oops");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(await lintSubgraphTypes(root)).toHaveLength(1);
      expect(warn.mock.calls).toEqual([
        [
          "⚠ document-models/draft/draft.json is not valid JSON, so the subgraph name check skips it.",
        ],
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  it("skips a schema built from substitutions", async () => {
    const root = makeProject({
      ledger:
        'import { gql } from "graphql-tag";\nconst sdl = `type Revision { id: ID }`;\nexport const schema = gql`${sdl}`;\n',
    });

    expect(await lintSubgraphTypes(root)).toEqual([]);
  });

  it("checks only the name of a code-first subgraph, and the schema-first one beside it", async () => {
    const root = makeProject({
      "subgraph-module": template("SubgraphModule", "subgraphModule"),
      ledger: schemaFile(`
        type Operation {
          id: ID
        }
        type Query {
          ledger: Operation
        }
      `),
    });
    // Its schema.ts still holds SDL the lint would refuse; only its name
    // is checked.
    writeFileSync(
      join(root, "subgraphs", "subgraph-module", "index.ts"),
      'import { Subgraph } from "@powerhousedao/reactor-api";\n\nexport class SubgraphModuleSubgraph extends Subgraph {\n  static override readonly subgraphName = "subgraph-module";\n}\n',
    );

    expect(await lintSubgraphTypes(root)).toEqual([
      'Subgraph "ledger" defines Operation (owned by "document-model schema"), so the supergraph leaves it out. Rename them in its schema.ts.',
      'Subgraph "subgraph-module" has the name of a document model subgraph, so the server refuses it. Rename the subgraph.',
    ]);
  });
  it("reads a code-first subgraph's name from a module in a subfolder that its index.ts re-exports", async () => {
    const root = makeProject({
      tools: template("Tools", "tools"),
    });
    const dir = join(root, "subgraphs", "tools");
    mkdirSync(join(dir, "src"));
    writeFileSync(
      join(dir, "index.ts"),
      'export { ToolsSubgraph } from "./src/tools.js";\n',
    );
    writeFileSync(
      join(dir, "src", "tools.ts"),
      'import { Subgraph } from "@powerhousedao/reactor-api";\n\nexport class ToolsSubgraph extends Subgraph {\n  static override readonly subgraphName = "system";\n}\n',
    );

    expect(await lintSubgraphTypes(root)).toEqual([
      'Subgraph "system" has the name of a core subgraph, so the server refuses it. Rename the subgraph.',
    ]);
  });

  it("warns on a subgraph named like a defineDocumentModel model", async () => {
    const root = makeProject({ invoice: template("Invoice", "invoice") });
    writeCodeFirstModel(root, "Invoice", [["title"]]);

    expect(await lintSubgraphTypes(root)).toEqual([
      'Subgraph "invoice" has the name of a document model subgraph, so the server refuses it. Rename the subgraph.',
    ]);
  });

  it("warns on a type any version of a defineDocumentModel model generates", async () => {
    const root = makeProject({
      billing: schemaFile(`
        type Invoice_InvoiceState {
          id: ID
        }
        type Query {
          billing: Invoice_InvoiceState
        }
      `),
      tools: template("Tools", "tools"),
    });
    writeCodeFirstModel(root, "Invoice", [["title"], ["title", "note"]]);

    expect(await lintSubgraphTypes(root)).toEqual([
      'Subgraph "billing" defines Invoice_InvoiceState (owned by "invoice"), so the supergraph leaves it out. Rename them in its schema.ts.',
    ]);
  });

  it("checks stored and defineDocumentModel models of one project together", async () => {
    const root = makeProject({
      "subgraph-module": template("SubgraphModule", "subgraphModule"),
      invoice: template("Invoice", "invoice"),
    });
    writeModel(root, "Broken", { operationSchema: "input BrokenInput {" });
    writeCodeFirstModel(root, "Invoice", [["title"]]);

    const warnings = await lintSubgraphTypes(root);

    expect(warnings.sort()).toEqual([
      'Document model "Broken" is refused by the server: has an unusable schema: Unknown type "Broken_BrokenState".',
      'Subgraph "invoice" has the name of a document model subgraph, so the server refuses it. Rename the subgraph.',
      'Subgraph "subgraph-module" has the name of a document model subgraph, so the server refuses it. Rename the subgraph.',
    ]);
  });

  it("checks the models that load when a model module throws", async () => {
    const root = makeProject({
      "subgraph-module": template("SubgraphModule", "subgraphModule"),
      invoice: template("Invoice", "invoice"),
    });
    writeCodeFirstModel(root, "Invoice", [["title"]]);
    mkdirSync(join(root, "document-models", "failing"));
    writeFileSync(
      join(root, "document-models", "failing", "index.ts"),
      'import { defineDocumentModel } from "document-model";\n\nexport const Failing = defineDocumentModel;\nthrow new Error("not ready");\n',
    );

    const warnings = await lintSubgraphTypes(root);

    expect(warnings.sort()).toEqual([
      'Subgraph "invoice" has the name of a document model subgraph, so the server refuses it. Rename the subgraph.',
      'Subgraph "subgraph-module" has the name of a document model subgraph, so the server refuses it. Rename the subgraph.',
    ]);
  });
});

describe("findSubgraphNameConflict", () => {
  it("refuses a new subgraph named like the package's model subgraph", async () => {
    const root = makeProject({});

    expect(await findSubgraphNameConflict(root, "SubgraphModule")).toBe(
      'Subgraph name "subgraph-module" is already used by the document model "Subgraph Module", so Switchboard would refuse to serve this subgraph. Choose another name, such as "subgraph-module-api".',
    );
  });

  it("refuses a new subgraph named like a defineDocumentModel model", async () => {
    const root = makeProject({});
    writeCodeFirstModel(root, "Invoice", [["title"]]);

    expect(await findSubgraphNameConflict(root, "Invoice")).toBe(
      'Subgraph name "invoice" is already used by the document model "Invoice", so Switchboard would refuse to serve this subgraph. Choose another name, such as "invoice-api".',
    );
  });

  it("refuses a new subgraph named like a core subgraph", async () => {
    const root = makeProject({});

    expect(await findSubgraphNameConflict(root, "system")).toBe(
      'Subgraph name "system" is already used by a built-in subgraph, so Switchboard would refuse to serve this subgraph. Choose another name, such as "system-api".',
    );
  });

  it("accepts a name of its own", async () => {
    const root = makeProject({});

    expect(
      await findSubgraphNameConflict(root, "subgraph-module-api"),
    ).toBeUndefined();
  });

  it("leaves an existing subgraph to the lint", async () => {
    const root = makeProject({
      "subgraph-module": template("SubgraphModule", "subgraphModule"),
    });
    writeFileSync(join(root, "subgraphs", "subgraph-module", "index.ts"), "");

    expect(
      await findSubgraphNameConflict(root, "subgraph-module"),
    ).toBeUndefined();
  });
});

describe("findModelNameConflict", () => {
  it("names the subgraph that has the model's name, in either form", () => {
    const root = makeProject({
      sales: template("Orders", "orders"),
      billing: template("Billing", "billing"),
    });
    writeFileSync(
      join(root, "subgraphs", "sales", "index.ts"),
      'export class OrdersSubgraph extends BaseSubgraph {\n  name = "orders";\n}\n',
    );
    writeFileSync(
      join(root, "subgraphs", "billing", "index.ts"),
      'import { Subgraph } from "@powerhousedao/reactor-api";\n\nexport class BillingSubgraph extends Subgraph {\n  static override readonly subgraphName = "bill-of-sale";\n}\n',
    );

    expect(findModelNameConflict(root, "Orders")).toContain(
      'needs the subgraph name "orders", which subgraphs/sales already uses',
    );
    expect(findModelNameConflict(root, "BillOfSale")).toContain(
      'needs the subgraph name "bill-of-sale", which subgraphs/billing already uses',
    );
    expect(findModelNameConflict(root, "Billing")).toBeUndefined();
  });

  it("ignores a directory without an index.ts, and a project without subgraphs", () => {
    const root = makeProject({ orders: template("Orders", "orders") });

    expect(findModelNameConflict(root, "Orders")).toBeUndefined();
    expect(findModelNameConflict(makeProject({}), "Orders")).toBeUndefined();
  });
});
