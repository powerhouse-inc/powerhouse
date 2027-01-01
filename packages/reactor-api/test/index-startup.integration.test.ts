import {
  ChannelScheme,
  EventBus,
  ReactorBuilder,
  ReactorClientBuilder,
} from "@powerhousedao/reactor";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assert, expect, it, vi } from "vitest";
import { getDbClient } from "../src/utils/db.js";
import type { PGliteLike } from "../src/pglite/pglite-like.js";
import { initializeAndStartAPI } from "../src/server.js";
import { makeHarnessLogger } from "./utils/graphql-manager-harness.js";

async function freePort() {
  const probe = createServer();
  await new Promise<void>((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const address = probe.address();
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  assert(address && typeof address !== "string");
  return address.port;
}

it("opens the local store before analytics starts its pool timeout and cleans up a failed open", async () => {
  const dir = await mkdtemp(join(tmpdir(), "index-cold-"));
  const dbPath = join(dir, "cold");
  const opening = Promise.withResolvers<void>();
  const waiting = Promise.withResolvers<void>();
  const close = vi.fn(() => Promise.resolve());
  class OpeningStore implements PGliteLike {
    readonly ready = false;
    readonly closed = false;
    readonly close = close;
    get waitReady() {
      waiting.resolve();
      return opening.promise;
    }
    query(): Promise<never> {
      return Promise.reject(new Error("store is still opening"));
    }
    exec(): Promise<never> {
      return Promise.reject(new Error("store is still opening"));
    }
    isInTransaction() {
      return false;
    }
  }
  const db = new OpeningStore();
  const pgliteFactory = () => db;
  const { knex } = getDbClient(dbPath, pgliteFactory);
  const sql = vi.spyOn(knex, "raw");
  try {
    const start = initializeAndStartAPI(
      () => Promise.reject(new Error("unexpected client initialization")),
      {
        port: await freePort(),
        server: { host: "127.0.0.1" },
        logger: makeHarnessLogger(),
        mcp: false,
        dbPath,
        pgliteFactory,
      },
      "switchboard",
    );
    const outcome = expect(start).rejects.toThrow("cold open failed");
    await waiting.promise;
    const attempted = sql.mock.calls.length;
    opening.reject(new Error("cold open failed"));
    await outcome;
    expect(attempted).toBe(0);
    expect(close).toHaveBeenCalledOnce();
  } finally {
    await knex.destroy();
    await rm(dir, { recursive: true, force: true });
  }
}, 60000);

it("reuses the port and on-disk store after a rejected route and waits for concurrent shutdown", async () => {
  const port = await freePort();
  const root = await mkdtemp(join(tmpdir(), "index-host-"));
  const modules: Awaited<ReturnType<ReactorClientBuilder["buildModule"]>>[] =
    [];
  const start = (rejectRoute: boolean) =>
    initializeAndStartAPI(
      async (models) => {
        const module = await new ReactorClientBuilder()
          .withReactorBuilder(
            new ReactorBuilder()
              .withEventBus(new EventBus())
              .withDocumentModelSources(models)
              .withChannelScheme(ChannelScheme.SWITCHBOARD),
          )
          .buildModule();
        modules.push(module);
        return { module };
      },
      {
        port,
        dbPath: join(root, "read-store"),
        server: { host: "127.0.0.1" },
        logger: makeHarnessLogger(),
        mcp: false,
        indexes: {
          routes: rejectRoute
            ? [{ kind: "graphql", fields: [["billing", "Typo.invoices"]] }]
            : [],
        },
      },
      "switchboard",
    );
  try {
    await expect(start(true)).rejects.toThrow(
      "Unknown publication billing.Typo.invoices",
    );
    const api = await start(false);
    const stop = vi.spyOn(api.graphqlManager, "shutdown");
    try {
      expect(api.httpServer.listening).toBe(true);
      expect(api.port).toEqual(port);
      const first = api.dispose();
      const second = api.dispose();
      await second;
      expect(api.httpServer.listening).toBe(false);
      await first;
      expect(stop).toHaveBeenCalledOnce();
    } finally {
      await api.dispose();
    }
  } finally {
    await Promise.all(modules.map((m) => m.reactorModule?.shutdown()));
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
