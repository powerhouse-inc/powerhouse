/**
 * Two real copies of reactor-api in one process: the host runs from source
 * (copy A) and a package's classes extend a copy of the built package
 * loaded from another directory (copy B). Copy B describes and validates
 * its own classes through the protocol symbol; copy A never needs its
 * compile records.
 */
import { ph, SUBGRAPH_PROTOCOL } from "document-model";
import { parse } from "graphql";
import { cp, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { SchemaBuilder } from "../src/graphql/subgraph-class/schema-builder.js";
import { Subgraph } from "../src/graphql/subgraph-class/subgraph.js";
import type { SubgraphArgs, SubgraphClass } from "../src/graphql/types.js";
import { type SubgraphHost, startSubgraphHost } from "./utils/subgraph-host.js";

type CopyB = {
  Subgraph: typeof Subgraph;
};

let root = "";
let copyB: CopyB;

beforeAll(async () => {
  const own = resolve(import.meta.dirname, "..");
  // Inside this package's node_modules, copy B resolves its dependencies
  // from the same node_modules as copy A, with no link to follow.
  const cache = join(own, "node_modules", ".cache");
  await mkdir(cache, { recursive: true });
  root = await realpath(await mkdtemp(join(cache, "reactor-api-copy-b-")));
  const dir = join(root, "reactor-api");
  await cp(join(own, "dist"), join(dir, "dist"), { recursive: true });
  await cp(join(own, "package.json"), join(dir, "package.json"));
  copyB = (await import(
    /* @vite-ignore */ pathToFileURL(join(dir, "dist/index.mjs")).href
  )) as CopyB;
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

let host: SubgraphHost | undefined;
afterEach(async () => {
  await host?.close();
  host = undefined;
});

function fromCopyB() {
  class FromCopyB extends copyB.Subgraph {
    static override readonly subgraphName = "from-copy-b";
    static override getSchema(schema: SchemaBuilder<FromCopyB>) {
      return [
        schema.query("copy", {
          type: ph.String({ required: true }),
          resolve: ({ subgraph }) => subgraph.label(),
        }),
      ];
    }
    label() {
      return `served by ${this.name}`;
    }
  }
  return FromCopyB;
}

describe("a Subgraph class from another copy of reactor-api", () => {
  it("serves a v2 publication and refuses a downgraded copy with identical SDL", async () => {
    class Published extends copyB.Subgraph {
      static override readonly subgraphName = "from-copy-b";
      static override getSchema(schema: SchemaBuilder<Published>) {
        return schema.indexQueries("reports", {
          typeName: "Reports",
          fields: { version: { public: true, constant: "1" } },
        });
      }
    }
    class Downgraded extends Published {}
    const protocol = Published[SUBGRAPH_PROTOCOL];
    expect(protocol.version).toBe(2);
    Object.defineProperty(Downgraded, SUBGRAPH_PROTOCOL, {
      value: { ...protocol, version: 1 },
    });
    host = await startSubgraphHost({
      indexes: {
        routes: [
          { kind: "graphql", fields: [["from-copy-b", "Reports.version"]] },
        ],
      },
    });
    await expect(
      host.manager.registerSubgraph(Downgraded, "graphql"),
    ).rejects.toThrow();
    await host.manager.registerSubgraph(Published, "graphql");
    await host.manager.updateRouter(true);
    host.manager.validateIndexRoutes();
    expect(await host.post("/graphql", "{ reports { version } }")).toEqual({
      data: { reports: { version: "1" } },
    });
  });

  it("is described, constructed and served by its own copy on this host", async () => {
    const FromCopyB = fromCopyB();
    host = await startSubgraphHost();
    await host.manager.registerSubgraph(
      FromCopyB as unknown as SubgraphClass,
      "graphql",
    );
    await host.manager.updateRouter(true);
    expect(await host.post("/graphql/from-copy-b", "{ copy }")).toEqual({
      data: { copy: "served by from-copy-b" },
    });
  });

  it("is validated by its own copy, which this copy cannot do", async () => {
    const FromCopyB = fromCopyB();
    const instance = new FromCopyB({} as SubgraphArgs);
    expect(FromCopyB[SUBGRAPH_PROTOCOL].validate(instance)).toEqual({
      ok: true,
    });
    expect(Subgraph[SUBGRAPH_PROTOCOL].validate(instance)).toEqual({
      ok: false,
      message:
        "the instance was not constructed by this copy's Subgraph constructor",
    });

    instance.typeDefs = parse("type Query { other: String }");
    host = await startSubgraphHost();
    await expect(
      host.manager.registerSubgraphInstance(instance, "graphql"),
    ).rejects.toMatchObject({
      name: "SubgraphError",
      message:
        "Refusing FromCopyB after construction: `typeDefs` differs from what the Subgraph constructor assigned from getSchema. A `Subgraph` class declares its schema in getSchema only; remove the field initializer, field declaration or assignment that sets `typeDefs`.",
    });
  });
});
