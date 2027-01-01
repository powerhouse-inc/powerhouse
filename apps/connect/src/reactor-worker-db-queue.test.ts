import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Static, because the handlers are closures in the worker's top-level ReactorHost.
const WORKER = fileURLToPath(new URL("./reactor.worker.ts", import.meta.url));

describe("reactor.worker RPC db queries", () => {
  const source = readFileSync(WORKER, "utf8");

  it("passes both worker-owned connections into their dialect queues", () => {
    expect(source).toContain(
      "queryThroughDialect(owned.reactorDb, sql, params)",
    );
    expect(source).toMatch(
      /getRelationalDb: async \(\) => \{[^}]*return store\.kysely;/,
    );
    expect(source).not.toContain("onDbOp:");
  });

  it("never issues RPC SQL at a raw PGlite client", () => {
    const offenders = [
      ...source.matchAll(/(?:relational|owned)\.(?:pg|reactorPg)\.query\(/g),
    ].map((match) => match[0]);
    expect(offenders).toEqual([]);
  });
});
