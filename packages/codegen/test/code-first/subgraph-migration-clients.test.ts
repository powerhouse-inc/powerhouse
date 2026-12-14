import { parse } from "graphql";
import {
  mkdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { migrateSubgraph } from "../../src/codegen/index.js";
import { mutationOnlyTypes } from "../../src/codegen/subgraph-migration/operation-types.js";
import {
  reactorApiDir,
  removePackage,
  subgraphPackage,
  typeCheck,
} from "./package.js";

type Files = Readonly<Record<string, string>>;

const legacyIndex = (sdl: string, members = "") =>
  `import { BaseSubgraph } from "@powerhousedao/reactor-api";
import { gql } from "graphql-tag";
import { getResolvers } from "./resolvers.js";

export class RowSubgraph extends BaseSubgraph {
  name = "row";
  typeDefs = gql\`${sdl}\`;
  resolvers = getResolvers(this);
${members}}
`;

async function convert(files: Files, importedFromOutside: string[] = []) {
  const migration = await migrateSubgraph({
    dirName: "row",
    files: new Map(
      Object.entries(files).map(([path, text]) => [
        `subgraphs/row/${path}`,
        text,
      ]),
    ),
    importedFromOutside: new Set(importedFromOutside),
  });
  if (migration.kind !== "converted") {
    throw new Error(JSON.stringify(migration.refusals, null, 2));
  }
  const after = new Map(
    migration.files.map(({ path, after }) => [
      path.slice("subgraphs/row/".length),
      after,
    ]),
  );
  return {
    index: after.get("index.ts") ?? "",
    after,
    notes: migration.notes,
    files: migration.files,
  };
}

const resolversOf = (body: string, preamble = "") =>
  `import type { BaseSubgraph } from "@powerhousedao/reactor-api";
${preamble}
export const getResolvers = (subgraph: BaseSubgraph) => {
  const reactor = subgraph.reactorClient;
  return ${body};
};
`;

/**
 * The facade's writes, with the arguments a call passes before the signal the
 * rewrite cannot forward to a read-back; `undefined` passes them all.
 */
const FACADE_WRITES: readonly (readonly [string, number | undefined])[] = [
  ["create", 2],
  ["createEmpty", 2],
  ["upgradeDocument", 3],
  ["execute", 3],
  ["undo", 3],
  ["redo", 3],
  ["rename", 3],
  ["setPreferredEditor", 3],
  ["addRelationship", 5],
  ["updateRelationship", 5],
  ["removeRelationship", 4],
  ["deleteDocument", undefined],
  ["deleteDocuments", undefined],
  ["executeBatch", undefined],
  ["isDocumentIdTaken", undefined],
  ["evaluateActions", undefined],
  ["undoRedoTargets", undefined],
  ["undoRedoAvailability", undefined],
  ["loadBatch", undefined],
];

const FACADE_READS = [
  "getDocumentModelModules",
  "getDocumentModelModule",
  "getDocumentModelModuleForDocument",
  "get",
  "getMany",
  "resolveIdOrSlug",
  "getOperations",
  "getOutgoingRelationships",
  "getIncomingRelationships",
  "getOutgoingRelationshipEdges",
  "getIncomingRelationshipEdges",
  "find",
  "isServed",
  "getCreateSignaturePolicy",
  "getCreateProtocolVersions",
  "newDocument",
  "getJobStatus",
  "waitForJob",
  "subscribe",
] as const;

const argumentsOf = (method: string, count: number | undefined) =>
  count === undefined
    ? `...args.${method}`
    : Array.from({ length: count }, (_, at) => `args.${method}[${at}]`).join(
        ", ",
      );

/** Type-checks `files` as a strict project, then the converted output. */
async function typeChecksBeforeAndAfter(
  files: Files,
  converted: Awaited<ReturnType<typeof convert>>["files"],
) {
  const dir = await subgraphPackage();
  try {
    symlinkSync(
      realpathSync(join(reactorApiDir, "node_modules/graphql-tag")),
      join(dir, "node_modules", "graphql-tag"),
      "junction",
    );
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, "subgraphs/row", path)), {
        recursive: true,
      });
      writeFileSync(join(dir, "subgraphs/row", path), text);
    }
    typeCheck(dir);
    for (const { path, after } of converted) {
      if (after === null) rmSync(join(dir, path));
      else writeFileSync(join(dir, path), after);
    }
    typeCheck(dir);
  } finally {
    removePackage(dir);
  }
}

describe("ph migrate --subgraphs client rewrite", () => {
  it("gives every facade call the result type it had, through ctx.clients", async () => {
    const reads = FACADE_READS.map(
      (method) =>
        `const read_${method}: Result<"${method}"> = await reactor.${method}(...args.${method});`,
    );
    const writes = FACADE_WRITES.map(
      ([method, count]) =>
        `const write_${method}: Result<"${method}"> = await reactor.${method}(${argumentsOf(method, count)});`,
    );
    const used = (names: readonly string[]) => `void [${names.join(", ")}];`;
    const files = {
      "index.ts": legacyIndex(
        "type Query { reads: Int, drive: Int } type Mutation { writes: Int }",
      ),
      "resolvers.ts": resolversOf(
        `{
    Query: {
      reads: async () => {
        ${reads.join("\n        ")}
        ${used(FACADE_READS.map((method) => `read_${method}`))}
        return 1;
      },
      drive: async () => {
        const node: Awaited<ReturnType<Facade["drives"]["getNode"]>> = await reactor.drives.getNode(...driveArgs);
        const viaRead: Result<"find"> = await reactor.read.find(...args.find);
        void [node, viaRead];
        return 1;
      },
    },
    Mutation: {
      writes: async () => {
        ${writes.join("\n        ")}
        ${used(FACADE_WRITES.map(([method]) => `write_${method}`))}
        return 1;
      },
    },
  }`,
        `type Facade = BaseSubgraph["reactorClient"];
type Result<M extends keyof Facade> = Facade[M] extends (...args: never[]) => infer R ? Awaited<R> : never;
type Args<M extends keyof Facade> = Facade[M] extends (...args: infer A) => unknown ? A : never;
declare const args: { [M in keyof Facade]: Args<M> };
declare const driveArgs: Parameters<Facade["drives"]["getNode"]>;`,
      ),
    };
    const { index, notes, files: converted } = await convert(files);
    expect(index).not.toMatch(/\.reactorClient\b|\breactor\./);
    const flat = index.replace(/\s+/g, "");
    for (const method of FACADE_READS) {
      expect(flat).toContain(`ctx.clients.read.${method}(`);
    }
    for (const [method] of FACADE_WRITES) {
      expect(flat).toContain(`ctx.clients.write.${method}(`);
    }
    expect(flat).toContain("ctx.clients.read.drives.getNode(");
    expect(notes.join("\n")).not.toContain("reactorClient");

    await typeChecksBeforeAndAfter(files, converted);
  }, 240_000);

  it("keeps an annotated alias, and types an any client's write callbacks", async () => {
    const files = {
      "index.ts": legacyIndex(
        "type Query { annotated: Int } type Mutation { made: String, removed: Boolean, batch: Int }",
      ),
      "resolvers.ts": `import type { BaseSubgraph } from "@powerhousedao/reactor-api";
export const getResolvers = (subgraph: BaseSubgraph) => {
  const loose = (subgraph as any).reactorClient;
  return {
    Query: {
      annotated: async () => {
        const client: BaseSubgraph["reactorClient"] = subgraph.reactorClient;
        return (await client.find({ type: "a" })).results.length;
      },
    },
    Mutation: {
      made: async () => {
        const doc = loose.createEmpty("x/y", {});
        return (await doc).header.id;
      },
      removed: async () => {
        await loose.deleteDocument("1");
        return true;
      },
      batch: async () => (await loose.executeBatch({ jobs: [] })).jobs.length,
    },
  };
};
`,
    };
    const { index, notes, files: converted } = await convert(files);
    expect(index).toContain(
      'const client: BaseSubgraph["reactorClient"] = this.reactorClient;',
    );
    expect(
      notes.find((text) => text.includes("Rewrite these uses by hand")),
    ).toContain("Query.annotated uses reactorClient as a value");
    const flat = index.replace(/\s+/g, "");
    expect(flat).toContain(".then((handle:any)=>handle.document())");
    expect(flat).toContain(".then(async(handle:any)=>{awaithandle.readable;})");
    expect(flat).toContain(".then(async(batch:any)=>{");
    await typeChecksBeforeAndAfter(files, converted);
  }, 240_000);

  it("reaches the facade through aliases, destructuring and this, inside callbacks too", async () => {
    const { index } = await convert({
      "index.ts": legacyIndex(
        "type Query { a: Int, b: Int, c: Int } type Mutation { make: String }",
        '  async onSetup() { await this.reactorClient.find({ type: "x" }); }\n',
      ),
      "resolvers.ts": resolversOf(`{
    Query: {
      a: async () => (await reactor.find({ type: "a" })).results.length,
      b: async () => {
        const { reactorClient } = subgraph;
        const ids = ["1", "2"];
        return (await Promise.all(ids.map((id) => subgraph.reactorClient.get(id)))).length + (reactorClient ? 0 : 1);
      },
      c: async () => (await reactor.read.getDocumentModelModules()).results.length,
    },
    Mutation: {
      make: async () => (await reactor.createEmpty("x/y", {})).header.id,
    },
  }`),
    });
    expect(index).toContain('await ctx.clients.read.find({ type: "a" })');
    expect(index).toContain("ids.map((id) => ctx.clients.read.get(id))");
    expect(index).toContain("await ctx.clients.read.getDocumentModelModules()");
    expect(index).toContain(
      'await (await ctx.clients.write.createEmpty("x/y", {})).document()',
    );
    expect(index).toContain('await this.readClient.find({ type: "x" });');
    expect(index).toContain("const { reactorClient } = this;");
  });

  it("uses the context a resolver already takes, whatever its name or shape", async () => {
    const { index } = await convert({
      "index.ts": legacyIndex(
        "type Query { named: Int, shaped: Int, untyped: Int, one: Int }",
      ),
      "resolvers.ts": resolversOf(
        `{
    Query: {
      named: async (_: unknown, __: unknown, context: AppContext) =>
        (await reactor.find({ type: context.user ?? "x" })).results.length,
      shaped: async (_: unknown, __: unknown, { user }: AppContext) =>
        (await reactor.find({ type: user ?? "x" })).results.length,
      untyped: async (_: unknown, __: unknown, ctx) =>
        (await reactor.find({ type: String(ctx) })).results.length,
      one: async (parent: unknown) =>
        (await reactor.find({ type: String(parent) })).results.length,
    },
  }`,
        "type AppContext = { user?: string };",
      ),
    });
    expect(index).toContain('context: AppContext & Pick<Context, "clients">');
    expect(index).toContain("context.clients.read.find");
    expect(index).toContain(
      '{ user, clients }: AppContext & Pick<Context, "clients">',
    );
    expect(index).toContain("clients.read.find({ type: user");
    expect(index).toContain("ctx.clients.read.find({ type: String(ctx) })");
    expect(index).toMatch(
      /#one = async \(\s*parent: unknown,\s*_args: unknown,\s*ctx: Context,?\s*\)/,
    );
    expect(index).toMatch(
      /import \{[^}]*type Context[^}]*\} from "@powerhousedao\/reactor-api"/,
    );
  });

  it("writes in fields only a mutation reaches, and keeps a write a query can reach", async () => {
    const { index, notes } = await convert({
      "index.ts": legacyIndex(
        `type Query { shared: Shared, peek: String }
type Mutation { orders: OrderMutations, shared: Shared }
type OrderMutations { place: String }
type Shared { touch: String }`,
      ),
      "resolvers.ts": resolversOf(`{
    Query: {
      shared: () => ({}),
      peek: async () => (await reactor.createEmpty("x/y", {})).header.id,
    },
    Mutation: {
      orders: () => ({}),
      shared: () => ({}),
    },
    OrderMutations: {
      place: async () => (await reactor.createEmpty("x/y", {})).header.id,
    },
    Shared: {
      touch: async () => (await reactor.createEmpty("x/y", {})).header.id,
    },
  }`),
    });
    expect(index).toMatch(
      /#orderMutationsPlace = async \([^)]*ctx: Context[^)]*\) =>\s*\(\s*await \(await ctx\.clients\.write\.createEmpty/,
    );
    const note = notes.find((text) =>
      text.includes("still uses the deprecated reactorClient"),
    );
    expect(note).toContain(
      "Query.peek calls reactorClient.createEmpty, a write, in a field a query or subscription can resolve",
    );
    expect(note).toContain("Shared.touch calls reactorClient.createEmpty");
  });

  it("names each use it cannot rewrite faithfully", async () => {
    const { index, notes } = await convert({
      "index.ts": legacyIndex(
        "type Query { passed: Int } type Mutation { signal: String, facadeOnly: String }",
        '  async onSetup() { await this.reactorClient.createEmpty("x/y", {}); }\n',
      ),
      "resolvers.ts": resolversOf(
        `{
    Query: {
      passed: async () => count(reactor),
    },
    Mutation: {
      signal: async () => (await reactor.createEmpty("x/y", {}, new AbortController().signal)).header.id,
      facadeOnly: async () => (await reactor.createDocumentInDrive("d", {} as never)).header.id,
    },
  }`,
        "const count = (client: unknown) => (client ? 1 : 0);",
      ),
    });
    const note = notes.find((text) =>
      text.includes("Rewrite these uses by hand"),
    )!;
    expect(note).toContain(
      "Query.passed uses reactorClient as a value (passed, stored or compared)",
    );
    expect(note).toContain(
      "Mutation.signal passes a signal to reactorClient.createEmpty",
    );
    expect(note).toContain(
      "Mutation.facadeOnly calls reactorClient.createDocumentInDrive, which has no exact counterpart on the write half.",
    );
    expect(note).toContain("onSetup calls reactorClient.createEmpty, a write");
    expect(note.match(/Query\.passed/g)).toHaveLength(1);
    expect(index).toContain("readonly #reactor = this.reactorClient;");
  });

  it("points an alias that only reads at the read half", async () => {
    const { index, notes } = await convert({
      "index.ts": legacyIndex(
        "type Query { aliased: Int, renamed: Int } type Mutation { mixed: String }",
        '  async onSetup() { const client = this.reactorClient; await client.find({ type: "x" }); }\n',
      ),
      "resolvers.ts": resolversOf(`{
    Query: {
      aliased: async () => {
        const client = subgraph.reactorClient;
        const found = await client.find({ type: "a" });
        return found.results.length + (await client.read.getDocumentModelModules()).results.length;
      },
      renamed: async () => {
        const { reactorClient: rc } = subgraph;
        return (await rc.get("1")) ? 1 : 0;
      },
    },
    Mutation: {
      mixed: async () => {
        const client = subgraph.reactorClient;
        await client.find({ type: "a" });
        return (await client.createEmpty("x/y", {})).header.id;
      },
    },
  }`),
    });
    expect(index).toMatch(
      /const client = ctx\.clients\.read;\s*const found = await client\.find\(\{ type: "a" \}\);\s*return \(\s*found\.results\.length \+\s*\(await client\.getDocumentModelModules\(\)\)/,
    );
    expect(index).toContain("const rc = ctx.clients.read;");
    expect(index).toContain(
      'const client = this.readClient;\n    await client.find({ type: "x" });',
    );
    expect(index).toContain("const client = this.reactorClient;");
    expect(
      notes.find((text) => text.includes("Rewrite these uses by hand")),
    ).toContain(
      "Mutation.mixed uses reactorClient as a value (passed, stored or compared)",
    );
  });

  it("says why a Mutation field's write stays and what to pass by hand", async () => {
    const { notes } = await convert({
      "index.ts": legacyIndex(
        "type Mutation { restCtx: String, subject: String, both: String }",
      ),
      "resolvers.ts": resolversOf(`{
    Mutation: {
      restCtx: async (...rest: unknown[]) => (await reactor.createEmpty("x/y", {})).header.id + String(rest.length),
      subject: async () => (await reactor.execute("a", "main", [], undefined, { address: "0x" } as never)).header.id,
      both: async () => (await reactor.execute("a", "main", [], new AbortController().signal)).header.id,
    },
  }`),
    });
    const note = notes.find((text) =>
      text.includes("Rewrite these uses by hand"),
    )!;
    expect(note).toContain(
      "Mutation.restCtx calls reactorClient.createEmpty, a write, in a Mutation field whose context parameter the conversion cannot use",
    );
    expect(note).toContain(
      "Mutation.subject passes a subject to reactorClient.execute. Call ctx.clients.write.execute with the arguments up to the signal, then read back with handle.document({ subject }, signal).",
    );
    expect(note).toContain(
      "Mutation.both passes a signal to reactorClient.execute. Call ctx.clients.write.execute with it, then read back with handle.document(undefined, signal).",
    );
  });

  it("lists a test that hands the subgraph a reactorClient", async () => {
    const { notes } = await convert({
      "index.ts": legacyIndex("type Query { count: Int }"),
      "resolvers.ts": resolversOf(`{
    Query: { count: async () => (await reactor.find({ type: "a" })).results.length },
  }`),
      "tests/row.test.ts": `import { RowSubgraph } from "../index.js";
const reactorClient = { find: async () => ({ results: [1, 2] }) };
export const shorthand = new RowSubgraph({ reactorClient } as never);
export const assigned = new RowSubgraph({ "reactorClient": reactorClient } as never);
`,
    });
    const note = notes.find((text) =>
      text.startsWith("These lines name reactorClient"),
    )!;
    expect(note).toContain("subgraphs/row/tests/row.test.ts:3");
    expect(note).toContain("subgraphs/row/tests/row.test.ts:4");
  });

  it("keeps a client reached through `as any` typed any", async () => {
    const { index } = await convert({
      "index.ts": legacyIndex(
        "type Query { cast: Int, field: Int } type Mutation { make: String }",
        '  async onSetup() { await (this as any).reactorClient.find({ type: "x" }); }\n',
      ),
      "resolvers.ts": `import type { BaseSubgraph } from "@powerhousedao/reactor-api";
export const getResolvers = (subgraph: BaseSubgraph) => {
  const reactor = (subgraph as any).reactorClient;
  return {
    Query: {
      cast: async () => (await (subgraph as any).reactorClient.get("1")).state.global.count,
      field: async () => (await reactor.find({ type: "a" })).results[0].state.global.count,
    },
    Mutation: {
      make: async () => (await reactor.createEmpty("x/y", {})).state.global.id,
    },
  };
};
`,
    });
    const flat = index.replace(/\s+/g, "");
    expect(flat).toContain('(ctx.clients.readasany).get("1")');
    expect(flat).toContain('(ctx.clients.readasany).find({type:"a"})');
    expect(flat).toContain(
      '(await(ctx.clients.writeasany).createEmpty("x/y",{})).document()',
    );
    expect(flat).toContain('(thisasany).readClient.find({type:"x"})');
    expect(flat).not.toContain("readClientasany");
  });

  it("reads a write's document back whether or not the resolver awaits it", async () => {
    const { index } = await convert({
      "index.ts": legacyIndex(
        "type Mutation { returned: String, removed: Boolean, removedAll: Boolean, batch: Int }",
      ),
      "resolvers.ts": resolversOf(
        `{
    Mutation: {
      returned: () => reactor.createEmpty<Doc>("x/y", {}).then((doc) => doc.header.id),
      removed: async () => { await reactor.deleteDocument("a"); return true; },
      removedAll: async () => { await reactor.deleteDocuments(["a"]); return true; },
      batch: async () => (await reactor.executeBatch({ jobs: [] } as never)).jobs.length,
    },
  }`,
        'import type { PHDocument as Doc } from "document-model";',
      ),
    });
    expect(index).toContain(
      'ctx.clients.write\n      .createEmpty("x/y", {})\n      .then((handle) => handle.document<Doc>())',
    );
    expect(index).toContain(
      'ctx.clients.write.deleteDocument("a").then(async (handle) => {',
    );
    expect(index).toContain(
      "await Promise.all(handles.map((handle) => handle.readable));",
    );
    expect(index).toContain("return { jobs: batch.jobs };");
  });

  it("points a helper handed the subgraph at its readClient, and lists other files", async () => {
    const { index, notes } = await convert({
      "index.ts": legacyIndex(
        "type Query { a: Int } type Mutation { b: String }",
      ),
      "resolvers.ts": `import type { BaseSubgraph } from "@powerhousedao/reactor-api";
import { countAll } from "./helpers.js";

async function firstId(subgraph: BaseSubgraph) {
  return (await subgraph.reactorClient.find({ type: "x" })).results[0]?.header.id;
}

async function make(subgraph: BaseSubgraph) {
  return (await subgraph.reactorClient.createEmpty("x/y", {})).header.id;
}

export const getResolvers = (subgraph: BaseSubgraph) => ({
  Query: { a: async () => countAll(subgraph) + ((await firstId(subgraph)) ? 1 : 0) },
  Mutation: { b: () => make(subgraph) },
});
`,
      "helpers.ts": `import type { BaseSubgraph } from "@powerhousedao/reactor-api";
export const countAll = (subgraph: BaseSubgraph) => (subgraph.reactorClient ? 1 : 0);
`,
    });
    expect(index).toContain('await subgraph.readClient.find({ type: "x" })');
    expect(index).toContain(
      'await subgraph.reactorClient.createEmpty("x/y", {})',
    );
    const note = notes.find((text) =>
      text.startsWith("These lines name reactorClient"),
    )!;
    expect(note).toMatch(/subgraphs\/row\/index\.ts:\d+/);
    expect(note).toContain("subgraphs/row/helpers.ts:2");
    expect(note).toContain("A test that gives the subgraph a reactorClient");
  });

  it("names the calls that hand the subgraph to code outside its folder", async () => {
    const { notes } = await convert({
      "index.ts": legacyIndex("type Query { a: Int, b: Int, c: Int }"),
      "resolvers.ts": `import type { BaseSubgraph } from "@powerhousedao/reactor-api";
import { Audit, checkAccess, report } from "../../shared/access.js";
import { local } from "./local.js";

export const getResolvers = (subgraph: BaseSubgraph) => ({
  Query: {
    a: async () => ((await checkAccess(subgraph)) ? 1 : 0),
    b: () => local(subgraph),
    c: () => new Audit(subgraph).count + report({ sg: subgraph }),
  },
});
`,
      "local.ts": `import type { BaseSubgraph } from "@powerhousedao/reactor-api";
export const local = (subgraph: BaseSubgraph) => (subgraph.readClient ? 1 : 0);
`,
    });
    const note = notes.find((text) =>
      text.startsWith("RowSubgraph hands itself to code outside subgraphs/row"),
    )!;
    expect(note).toMatch(
      /subgraphs\/row\/index\.ts:\d+ passes it to checkAccess from \.\.\/\.\.\/shared\/access\.js/,
    );
    expect(note).toContain("passes it to Audit from ../../shared/access.js");
    expect(note).toContain("passes it to report from ../../shared/access.js");
    expect(note).not.toContain("local");
  });

  it("keeps Windows line endings", async () => {
    const crlf = (text: string) => text.replaceAll("\n", "\r\n");
    const { index } = await convert({
      "index.ts": crlf(legacyIndex("type Query { a: Int }")),
      "resolvers.ts": crlf(
        resolversOf(
          '{ Query: { a: async () => (await reactor.find({ type: "a" })).results.length } }',
        ),
      ),
    });
    expect(index).toContain("ctx.clients.read.find");
    expect(
      index
        .split("\n")
        .slice(0, -1)
        .every((line) => line.endsWith("\r")),
    ).toBe(true);
  });
});

describe("ph migrate --subgraphs resolvers.ts and lib.ts", () => {
  const sdl = "type Query { a: Int }";

  it("moves what the resolvers read into index.ts and removes the file", async () => {
    const { index, after, notes } = await convert({
      "index.ts": legacyIndex(sdl),
      "resolvers.ts": `import "./polyfill.js";
import { boot } from "./boot.js";
import { type Shape } from "./shape.js";
import { value } from "./value.js";

export type Row = { a: number };
const START = 1;
const SEEN = new Set(["a", "b"]);
type OnlySignature = { observed: number };

export const getResolvers = (_subgraph: OnlySignature) => ({
  Query: { a: (): Row["a"] => START + value + (SEEN.has("a") ? 1 : 0) },
});

export { START };
`,
    });
    expect(after.get("resolvers.ts")).toBeNull();
    expect(notes[0]).toBe(
      "subgraphs/row/resolvers.ts is removed; index.ts now declares what the resolvers read from it and imports its modules where it imported getResolvers.",
    );
    // Every module still loads where resolvers.ts loaded, in its order.
    const imports = index.slice(0, index.indexOf("@powerhousedao/reactor-api"));
    expect(imports.indexOf('import "./polyfill.js";')).toBeLessThan(
      imports.indexOf('import {} from "./boot.js";'),
    );
    expect(imports).toContain('import {} from "./shape.js";');
    expect(imports).toContain('import { value } from "./value.js";');
    expect(index).toContain("type Row = { a: number };");
    expect(index).toContain('const SEEN = new Set(["a", "b"]);');
    expect(index).not.toContain("OnlySignature");
    expect(index).not.toContain("{ boot }");
    expect(index).not.toContain("export { START }");
  });

  it.each([
    {
      name: "runs code as it loads",
      resolvers:
        "const started = Date.now(); export const getResolvers = () => ({ Query: { a: () => started } });",
      reason: "`const started = Date.now();` runs code as the module loads",
    },
    {
      name: "declares what the resolvers do not read",
      resolvers:
        "export const unused = 1; export const getResolvers = () => ({ Query: { a: () => 1 } });",
      reason: "it declares unused, which the resolvers do not read",
    },
    {
      name: "re-exports another module",
      resolvers:
        'export * from "./other.js"; export const getResolvers = () => ({ Query: { a: () => 1 } });',
      reason: '`export * from "./other.js";` loads another module as it loads',
    },
  ])("keeps resolvers.ts when it $name", async ({ resolvers, reason }) => {
    const { after, notes } = await convert({
      "index.ts": legacyIndex(sdl),
      "resolvers.ts": resolvers,
      "other.ts": "export const other = 1;",
    });
    expect(after.get("resolvers.ts")).not.toBeNull();
    expect(notes[0]).toBe(
      `subgraphs/row/resolvers.ts is kept because ${reason}, so it still loads where index.ts imported getResolvers. The subgraph no longer calls its getResolvers; once nothing else needs the file, move what index.ts imports from it into index.ts, then delete the file and the import.`,
    );
  });

  it("keeps resolvers.ts that a test reads", async () => {
    const { after, notes } = await convert({
      "index.ts": legacyIndex(sdl),
      "resolvers.ts":
        "export const getResolvers = () => ({ Query: { a: () => 1 } });",
      "resolvers.test.ts":
        'import { getResolvers } from "./resolvers.js"; void getResolvers;',
    });
    expect(after.get("resolvers.ts")).not.toBeNull();
    expect(notes[0]).toContain(
      "is kept because subgraphs/row/resolvers.test.ts also reads it",
    );
  });

  it("marks the kept file's reactorClient lines in the factory the subgraph no longer calls", async () => {
    const { after, notes } = await convert({
      "index.ts": legacyIndex(sdl),
      "resolvers.ts": `import type { BaseSubgraph } from "@powerhousedao/reactor-api";
export const count = (subgraph: BaseSubgraph) => subgraph.reactorClient.find({ type: "x" });
export const getResolvers = (subgraph: BaseSubgraph) => ({
  Query: { a: async () => (await subgraph.reactorClient.find({ type: "a" })).results.length },
});
`,
      "resolvers.test.ts":
        'import { count, getResolvers } from "./resolvers.js"; void count; void getResolvers;',
    });
    const kept = after.get("resolvers.ts")!.split("\n");
    const listed = [
      ...notes
        .find((text) => text.startsWith("These lines name reactorClient"))!
        .matchAll(/subgraphs\/row\/resolvers\.ts:(\d+)(.*)/g),
    ].map((match) => ({ line: kept[Number(match[1]) - 1], mark: match[2] }));
    expect(listed).toHaveLength(2);
    expect(listed.find(({ line }) => line.includes('type: "x"'))?.mark).toBe(
      "",
    );
    expect(listed.find(({ line }) => line.includes('type: "a"'))?.mark).toBe(
      ", in getResolvers, which the subgraph no longer calls",
    );
  });

  it("removes only the scaffold lib.ts nothing imports", async () => {
    const scaffold =
      "/**\n * This is a scaffold file meant for customization.\n * Delete the file and run the code generator again to have it reset\n */\n";
    const resolvers =
      "export const getResolvers = () => ({ Query: { a: () => 1 } });";
    const untouched = await convert({
      "index.ts": legacyIndex(sdl),
      "resolvers.ts": resolvers,
      "lib.ts": scaffold,
    });
    expect(untouched.after.get("lib.ts")).toBeNull();
    expect(untouched.notes).toContain(
      "subgraphs/row/lib.ts is removed: it held only the scaffold's comment, and nothing imports it.",
    );
    const modified = await convert({
      "index.ts": legacyIndex(sdl),
      "resolvers.ts": resolvers,
      "lib.ts": `${scaffold}export const helper = 1;\n`,
    });
    expect(modified.after.has("lib.ts")).toBe(false);
    const imported = await convert({
      "index.ts": legacyIndex(sdl),
      "resolvers.ts": resolvers,
      "lib.ts": scaffold,
      "tests/lib.test.ts": 'import "../lib.js";',
    });
    expect(imported.after.has("lib.ts")).toBe(false);
    const outside = await convert(
      {
        "index.ts": legacyIndex(sdl),
        "resolvers.ts": resolvers,
        "lib.ts": scaffold,
      },
      ["subgraphs/row/lib.ts"],
    );
    expect(outside.after.has("lib.ts")).toBe(false);
  });
});

describe("mutationOnlyTypes", () => {
  it("leaves out what a query, a subscription or an entity lookup reaches", () => {
    const types = mutationOnlyTypes(
      parse(`
        type Query { shared: Shared, item: Item }
        type Subscription { feed: Feed }
        type Mutation { ns: Ns, shared: Shared, feed: Feed, entity: Entity, item: Item }
        type Ns { result: Result, union: Either }
        type Result { value: Int }
        type Shared { value: Int }
        type Feed { value: Int }
        type Entity @key(fields: "id") { id: ID }
        interface Item { id: ID }
        type Impl implements Item { id: ID }
        union Either = Left | Right
        type Left { a: Int }
        type Right { b: Int }
      `),
    );
    expect([...types].sort()).toEqual([
      "Either",
      "Left",
      "Mutation",
      "Ns",
      "Result",
      "Right",
    ]);
  });
});
