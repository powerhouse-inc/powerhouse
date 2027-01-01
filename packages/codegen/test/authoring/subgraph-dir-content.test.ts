import { REACTOR_API_PACKAGE } from "@powerhousedao/shared/clis";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  type SubgraphDirContent,
  subgraphDirContent,
  subgraphDirContents,
} from "../../src/utils/index.mjs";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/** A package with `files` written under it; returns its `subgraphs/`. */
function subgraphsOf(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "ph-subgraph-dir-content-"));
  dirs.push(dir);
  mkdirSync(join(dir, "subgraphs"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return join(dir, "subgraphs");
}

const RA = REACTOR_API_PACKAGE;
const HELPERS = `export const shout = (text: string) => text.toUpperCase();
export function rows() {
  return [];
}
`;

describe("subgraphDirContent", () => {
  it.each<{
    readonly case: string;
    readonly files: Record<string, string>;
    readonly expected: SubgraphDirContent;
  }>([
    {
      case: "a Subgraph subclass",
      files: {
        "subgraphs/x/index.ts": `import { Subgraph } from "${RA}";\nexport class X extends Subgraph {}\n`,
      },
      expected: { kind: "class" },
    },
    {
      case: "an anonymous default class extending Subgraph",
      files: {
        "subgraphs/x/index.ts": `import { Subgraph } from "${RA}";\nexport default class extends Subgraph {}\n`,
      },
      expected: { kind: "class" },
    },
    {
      case: "a defineIndexSubgraph call",
      files: {
        "subgraphs/x/index.ts": `import { defineIndexSubgraph } from "${RA}";\n\nexport const X = defineIndexSubgraph({});\n`,
      },
      expected: { kind: "index-subgraph", line: 3 },
    },
    {
      case: "a defineIndexSubgraph call under another name",
      files: {
        "subgraphs/x/index.ts": `import { defineIndexSubgraph as indexed } from "${RA}";\nexport const X = indexed({});\n`,
      },
      expected: { kind: "index-subgraph", line: 2 },
    },
    {
      case: "a class extending a defineIndexSubgraph call",
      files: {
        "subgraphs/x/index.ts": `import { defineIndexSubgraph } from "${RA}";\nexport class X extends defineIndexSubgraph({}) {}\n`,
      },
      expected: { kind: "index-subgraph", line: 2 },
    },
    {
      case: "a BaseSubgraph class whose comment names defineIndexSubgraph",
      files: {
        "subgraphs/x/index.ts": `// Not built with defineIndexSubgraph.\nimport { BaseSubgraph } from "${RA}";\nexport class X extends BaseSubgraph {}\n`,
      },
      expected: { kind: "legacy-class" },
    },
    {
      case: "defineIndexSubgraph imported from a module of the directory",
      files: {
        "subgraphs/x/index.ts": `import { defineIndexSubgraph } from "./define.js";\nexport const X = defineIndexSubgraph({});\n`,
        "subgraphs/x/define.ts":
          "export const defineIndexSubgraph = (x: object) => x;\n",
      },
      expected: { kind: "helpers" },
    },
    {
      case: "defineIndexSubgraph imported from another package",
      files: {
        "subgraphs/x/index.ts":
          'import { defineIndexSubgraph } from "@acme/subgraphs";\nexport const X = defineIndexSubgraph({});\n',
      },
      expected: { kind: "helpers" },
    },
    {
      case: "a class extending BaseSubgraph",
      files: {
        "subgraphs/x/index.ts": `import { BaseSubgraph } from "${RA}";\nexport class X extends BaseSubgraph {}\n`,
      },
      expected: { kind: "legacy-class" },
    },
    {
      case: "a class extending an aliased BaseSubgraph",
      files: {
        "subgraphs/x/index.ts": `import { BaseSubgraph as Base } from "${RA}";\nexport class X extends Base {}\n`,
      },
      expected: { kind: "legacy-class" },
    },
    {
      case: "a class extending a local base that reaches BaseSubgraph",
      files: {
        "subgraphs/x/index.ts": `import { BaseSubgraph } from "${RA}";\nclass Base extends BaseSubgraph {}\nexport class X extends Base {}\n`,
      },
      expected: { kind: "legacy-class" },
    },
    {
      case: "a class extending a base from the directory that reaches BaseSubgraph",
      files: {
        "subgraphs/x/index.ts": `import { Base } from "./base.js";\nexport class X extends Base {}\n`,
        "subgraphs/x/base.ts": `import { BaseSubgraph as B } from "${RA}";\nexport class Base extends B {}\n`,
      },
      expected: { kind: "legacy-class" },
    },
    {
      case: "an anonymous default class extending BaseSubgraph",
      files: {
        "subgraphs/x/index.ts": `import { BaseSubgraph } from "${RA}";\nexport default class extends BaseSubgraph {}\n`,
      },
      expected: { kind: "legacy-class" },
    },
    {
      case: "a BaseSubgraph class re-exported from its directory",
      files: {
        "subgraphs/x/index.ts": 'export { RowSubgraph } from "./row.js";\n',
        "subgraphs/x/row.ts": `import { BaseSubgraph } from "${RA}";\nexport class RowSubgraph extends BaseSubgraph {}\n`,
      },
      expected: { kind: "legacy-class" },
    },
    {
      case: "an aliased BaseSubgraph class re-exported with export *",
      files: {
        "subgraphs/x/index.ts": 'export * from "./row.js";\n',
        "subgraphs/x/row.ts": `import { BaseSubgraph as B } from "${RA}";\nexport class RowSubgraph extends B {}\n`,
      },
      expected: { kind: "legacy-class" },
    },
    {
      case: "export * from outside the directory",
      files: {
        "subgraphs/x/index.ts": 'export * from "../shared/index.js";\n',
      },
      expected: {
        kind: "legacy-class",
        outside: { name: "*", specifier: "../shared/index.js", line: 1 },
      },
    },
    {
      case: "a value imported from outside the directory, then exported",
      files: {
        "subgraphs/x/index.ts":
          'import { Row } from "../../shared/row.js";\n\nexport { Row };\n',
      },
      expected: {
        kind: "legacy-class",
        outside: { name: "Row", specifier: "../../shared/row.js", line: 3 },
      },
    },
    {
      case: "a re-export of a missing file of the directory",
      files: {
        "subgraphs/x/index.ts": 'export { A, B } from "./missing.js";\n',
      },
      expected: {
        kind: "legacy-class",
        outside: { name: "A, B", specifier: "./missing.js", line: 1 },
      },
    },
    {
      case: "a class extending a base from outside the directory",
      files: {
        "subgraphs/x/index.ts":
          'import { Base } from "../../base.js";\nexport class X extends Base {}\n',
      },
      expected: { kind: "legacy-class" },
    },
    {
      case: "a plain object",
      files: {
        "subgraphs/x/index.ts":
          'export const x = { typeDefs: "type Query { a: Int }", resolvers: {} };\n',
      },
      expected: { kind: "plain-object" },
    },
    {
      case: "a plain object through a const",
      files: {
        "subgraphs/x/index.ts":
          'const subgraph = { typeDefs: "", resolvers: {} };\nexport default subgraph;\n',
      },
      expected: { kind: "plain-object" },
    },
    {
      case: "a plain object with satisfies",
      files: {
        "subgraphs/x/index.ts":
          'type S = { typeDefs: string; resolvers: object };\nexport const x = { typeDefs: "", resolvers: {} } satisfies S;\n',
      },
      expected: { kind: "plain-object" },
    },
    {
      case: "a plain object with shorthand typeDefs",
      files: {
        "subgraphs/x/index.ts":
          'import { typeDefs } from "./schema.js";\nconst resolvers = {};\nexport const x = { typeDefs, resolvers };\n',
        "subgraphs/x/schema.ts": 'export const typeDefs = "";\n',
      },
      expected: { kind: "plain-object" },
    },
    {
      case: "a plain object as the default export",
      files: {
        "subgraphs/x/index.ts":
          'export default { typeDefs: "", resolvers: {} } as const;\n',
      },
      expected: { kind: "plain-object" },
    },
    {
      case: "a plain object re-exported from its directory",
      files: {
        "subgraphs/x/index.ts": 'export { x } from "./subgraph.js";\n',
        "subgraphs/x/subgraph.ts":
          'export const x = { typeDefs: "", resolvers: {} };\n',
      },
      expected: { kind: "plain-object" },
    },
    {
      case: "an object with typeDefs only",
      files: {
        "subgraphs/x/index.ts": 'export const x = { typeDefs: "" };\n',
      },
      expected: { kind: "helpers" },
    },
    {
      case: "helpers only",
      files: { "subgraphs/x/index.ts": HELPERS },
      expected: { kind: "helpers" },
    },
    {
      case: "an empty index.ts",
      files: { "subgraphs/x/index.ts": "" },
      expected: { kind: "helpers" },
    },
    {
      case: "no index.ts",
      files: { "subgraphs/x/helpers.ts": HELPERS },
      expected: { kind: "helpers" },
    },
    {
      case: "modules that re-export each other",
      files: {
        "subgraphs/x/index.ts": 'export * from "./a.js";\n',
        "subgraphs/x/a.ts": 'export * from "./b.js";\nexport const a = 1;\n',
        "subgraphs/x/b.ts": 'export * from "./a.js";\nexport const b = 2;\n',
      },
      expected: { kind: "helpers" },
    },
  ])("$case is $expected.kind", ({ files, expected }) => {
    expect(subgraphDirContent(subgraphsOf(files), "x")).toEqual(expected);
  });
});

describe("subgraphDirContents", () => {
  it("lists each directory with an index.ts, sorted by name", () => {
    const subgraphs = subgraphsOf({
      "subgraphs/b/index.ts": HELPERS,
      "subgraphs/a/index.ts": `import { BaseSubgraph } from "${RA}";\nexport class A extends BaseSubgraph {}\n`,
      "subgraphs/c/helpers.ts": HELPERS,
    });
    expect(subgraphDirContents(subgraphs)).toEqual([
      { dirName: "a", content: { kind: "legacy-class" } },
      { dirName: "b", content: { kind: "helpers" } },
    ]);
  });
});

describe("static index subgraph discovery", () => {
  it.each([
    [
      'import * as api from "@powerhousedao/reactor-api";\nconst key = "defineIndexSubgraph";\nexport const Mail = api[key]({});',
      3,
    ],
    [
      'import * as api from "@powerhousedao/reactor-api";\nexport const Mail = api.defineIndexSubgraph({})',
      2,
    ],
    [
      'import { defineIndexSubgraph as create } from "@powerhousedao/reactor-api";\nconst make = create;\nexport class Mail extends make({}) {}',
      3,
    ],
    [
      'import * as api from "@powerhousedao/reactor-api";\nconst {defineIndexSubgraph: make} = api;\nexport const Mail = make({});',
      3,
    ],
    [
      'const {defineIndexSubgraph: make} = require("@powerhousedao/reactor-api");\nmodule.exports = make({});',
      2,
    ],
    [
      'const api = require("@powerhousedao/reactor-api");\nmodule.exports = (0, api.defineIndexSubgraph)({});',
      2,
    ],
    [
      'const api = await import("@powerhousedao/reactor-api");\nexport const Mail = api["defineIndexSubgraph"]({})',
      2,
    ],
    [
      'import { Subgraph, defineIndexSubgraph } from "@powerhousedao/reactor-api";\nexport class A extends Subgraph {}\nexport const B = defineIndexSubgraph({});',
      3,
    ],
    [
      'const k = Symbol.for("powerhouse.subgraph.index");\nexport class Mail { static [k] = true; }',
      1,
    ],
    [
      'export type { IndexQuery as Query } from "@powerhousedao/reactor-api";',
      1,
    ],
    [
      'export type Query = import("@powerhousedao/reactor-api").IndexQuery<{}>;',
      1,
    ],
    [
      'import type * as api from "@powerhousedao/reactor-api";\nexport type Query = api.IndexQuery<{}>;',
      2,
    ],
    [
      'const { IndexAccess: A } = require("@powerhousedao/reactor-api/graphql");',
      1,
    ],
    [
      'const { defineIndexSubgraph } = await import("@powerhousedao/reactor-api");',
      1,
    ],
  ])("finds a retired reference without executing %s", (source, line) => {
    const dir = subgraphsOf({ "subgraphs/mail/index.ts": source });
    expect(subgraphDirContent(dir, "mail")).toEqual({
      kind: "index-subgraph",
      line,
    });
  });

  it("follows a default, re-export, namespace and subclass across package entries", () => {
    const dir = subgraphsOf({
      "package.json": JSON.stringify({
        name: "app",
        exports: { "./helpers": "./helpers.ts" },
      }),
      "subgraphs/mail/index.ts":
        'import { Base } from "./base.js"; export class Mail extends Base {}',
      "subgraphs/mail/base.ts":
        'import * as make from "app/helpers";\nexport const Base = make.build({});',
      "helpers.ts": 'export { default as build } from "./factory.js";',
      "factory.ts":
        'export { defineIndexSubgraph as default } from "@powerhousedao/reactor-api";',
    });
    expect(subgraphDirContent(dir, "mail")).toEqual({
      kind: "index-subgraph",
      line: 2,
    });
  });

  it("follows path aliases without evaluating code in the barrel", () => {
    const dir = subgraphsOf({
      "tsconfig.json": JSON.stringify({
        compilerOptions: { paths: { "@local/*": ["./src/*"] } },
      }),
      "subgraphs/mail/index.ts": 'export * from "@local/mail";',
      "src/mail.ts":
        'throw new Error("do not execute");\nimport * as api from "@powerhousedao/reactor-api";\nexport const Mail = api.defineIndexSubgraph({});',
    });
    expect(subgraphDirContent(dir, "mail")).toEqual({
      kind: "index-subgraph",
      line: 3,
    });
  });

  it("ignores lookalike properties, local functions, strings, and shadows", () => {
    const dir = subgraphsOf({
      "subgraphs/mail/index.ts": `import * as actual from "@powerhousedao/reactor-api";
const defineIndexSubgraph = (x: object) => x;
const api = { defineIndexSubgraph };
const other = { for: (marker: string) => marker };
other.for("powerhouse.subgraph.index");
type Local = { IndexQuery: {} };
type LocalQuery = Local["IndexQuery"];
function make(actual: typeof api) { return actual.defineIndexSubgraph({}); }
export const value = api.defineIndexSubgraph({ name: "powerhouse.subgraph.index" });`,
    });
    expect(subgraphDirContent(dir, "mail")).toEqual({ kind: "helpers" });
  });
});
