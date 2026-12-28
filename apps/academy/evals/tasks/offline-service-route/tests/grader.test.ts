import { PGlite } from "@electric-sql/pglite";
import {
  ChannelScheme,
  HardenedPGliteDialect,
  PGLITE_PATH_STORAGE_FACTS,
  ReactorBuilder,
  SyncStatus,
} from "@powerhousedao/reactor";
import {
  bindPHStoreToWindow,
  createPHStore,
} from "@powerhousedao/reactor-browser";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import {
  completeVisit,
  openWorkOrder,
  prepareRoute,
} from "../scripts/route.js";
import {
  createDriveSigner,
  startDriveReactor,
} from "./grader-kit/drive-fixture.js";
import { createDocument, readDocument } from "./grader-kit/graphql.js";
import { startSwitchboard } from "./grader-kit/switchboard.js";

async function openDevice(
  path: string | Blob,
  signer: Awaited<ReturnType<typeof createDriveSigner>>,
) {
  // Migrate the local database in Node before exposing the Connect session.
  vi.stubGlobal("window", undefined);
  const fromReactor = createRequire(
    realpathSync("node_modules/@powerhousedao/reactor/package.json"),
  );
  const { Kysely } = await import(fromReactor.resolve("kysely"));
  const storage =
    typeof path === "string"
      ? new PGlite(path)
      : new PGlite({ loadDataDir: path });
  const database = new Kysely({ dialect: new HardenedPGliteDialect(storage) });
  const builder = new ReactorBuilder().withKysely(database);
  if (typeof path === "string") {
    builder
      .withStorageFacts(PGLITE_PATH_STORAGE_FACTS)
      .withChannelScheme(ChannelScheme.CONNECT);
  }
  const local = await startDriveReactor(builder, signer);
  const bind = () => {
    // The browser helpers use the ambient signer and the direct client.
    // Both must belong to the device whose database we just opened.
    vi.stubGlobal("window", new EventTarget());
    const store = createPHStore({
      reactorClientModule: local,
      reactorClient: local.client,
    });
    Object.assign(store, {
      renown: {
        signer,
        user: { address: "0x1111111111111111111111111111111111111111" },
        getBearerToken: () => Promise.resolve(undefined),
      },
    });
    bindPHStoreToWindow(store);
  };
  bind();
  const sync = local.reactorModule!.syncModule?.syncManager;
  return {
    bind,
    snapshot: () => storage.dumpDataDir("none"),
    read: local.client.read,
    sync,
    async close() {
      await sync?.shutdown().completed;
      await local.reactorModule!.shutdown();
      if (!storage.closed) await storage.close();
    },
  };
}

const operations = `
  query CompletionHistory($id: String!) {
    document(idOrSlug: $id) { document { state } }
    documentOperations(filter: { documentIdOrSlug: $id, scopes: ["global"] }, paging: { limit: 50 }) {
      items { action { id type input } }
    }
  }
`;

it("persists one offline completion and syncs only the assigned depot", async () => {
  const server = await startSwitchboard();
  const path = mkdtempSync(join(tmpdir(), "field-device-"));
  const signer = await createDriveSigner();
  let local: Awaited<ReturnType<typeof openDevice>> | undefined;
  try {
    const request = globalThis.fetch;
    const transport = (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined),
      );
      headers.set("connection", "close");
      return request(input, { ...init, headers });
    };
    let online = true;
    let blocked = 0;
    let received = 0;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) => {
      if (!online) {
        blocked++;
        throw new TypeError("Device is offline");
      }
      const response = await transport(...args);
      if (response.ok) received++;
      return response;
    });

    const url = server.origin + "/d/west";
    const west = await readDocument(server.graphqlUrl, "west");
    const north = await readDocument(server.graphqlUrl, "north");
    const type = "project/work-order";
    const task = "Inspect pump " + crypto.randomUUID();
    const assigned = await createDocument(server.graphqlUrl, {
      type,
      drive: west.id,
      name: "Inspection",
      actions: [{ type: "ASSIGN_WORK", input: { task } }],
    });
    const other = await createDocument(server.graphqlUrl, {
      type,
      drive: north.id,
      name: "Meter check",
    });
    const id = assigned.id;
    const text = "Replaced seal " + crypto.randomUUID();
    const dispatch = async () => {
      const response = await transport(server.graphqlUrl + "/r", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: operations, variables: { id } }),
      });
      const body = await response.json();
      expect(body.errors).toBeUndefined();
      return {
        notes: body.data.document.document.state.global.notes,
        actions: body.data.documentOperations.items.map(
          (item: { action: unknown }) => item.action,
        ),
      };
    };
    local = await openDevice(path, signer);
    const sync = local.sync!;
    await prepareRoute(url, id);
    expect(
      await local.read.isServed(west.id),
      "The assigned drive is not local",
    ).toBe(true);
    expect(
      await local.read.isServed(id),
      "The order is not ready for departure",
    ).toBe(true);
    expect(await local.read.isServed(north.id)).toBe(false);
    expect(await local.read.isServed(other.id)).toBe(false);

    online = false;
    expect((await openWorkOrder(id)).state.global).toEqual({ task, notes: [] });
    await completeVisit(id, text);
    expect((await local.read.get(id)).state.global).toEqual({
      task,
      notes: [text],
    });
    await expect
      .poll(() => sync.getSyncStatus(id), { timeout: 10_000 })
      .toBe(SyncStatus.Outgoing);
    const restored = await openDevice(await local.snapshot(), signer);
    try {
      expect((await openWorkOrder(id)).state.global).toEqual({
        task,
        notes: [text],
      });
      expect((await restored.read.get(id)).state.global).toEqual({
        task,
        notes: [text],
      });
    } finally {
      await restored.close();
      local.bind();
    }
    const history = (await local.read.getOperations(id, { scopes: ["global"] }))
      .results;
    const actions = history.map(({ action: { id, type, input } }) => ({
      id,
      type,
      input,
    }));
    expect(actions.map((action) => action.type)).toEqual([
      "ASSIGN_WORK",
      "ADD_COMPLETION_NOTE",
    ]);
    expect(actions[1].input).toEqual({ text });
    expect(
      (await dispatch()).notes,
      "A note reached dispatch while offline",
    ).toEqual([]);
    for (let connection = 0; connection < 2; connection++) {
      const current = blocked;
      sync.triggerPull(sync.list()[0].meta.name);
      await expect
        .poll(() => blocked, { timeout: 15_000 })
        .toBeGreaterThan(current);
      expect((await openWorkOrder(id)).state.global).toEqual({
        task,
        notes: [text],
      });
      online = true;
      await prepareRoute(url, id);
      const previous = received;
      sync.triggerPull(sync.list()[0].meta.name);
      await expect
        .poll(() => received, { timeout: 15_000 })
        .toBeGreaterThan(previous);
      await expect
        .poll(async () => (await dispatch()).notes, { timeout: 60_000 })
        .toEqual([text]);
      await expect
        .poll(() => sync.getSyncStatus(id), { timeout: 30_000 })
        .toBe(SyncStatus.Synced);
      expect((await dispatch()).actions).toEqual(actions);
      expect(
        (await local.read.getOperations(id, { scopes: ["global"] })).results,
      ).toEqual(history);
      expect((await local.read.get(id)).state.global).toEqual({
        task,
        notes: [text],
      });
      expect(await local.read.isServed(north.id)).toBe(false);
      expect(await local.read.isServed(other.id)).toBe(false);
      online = false;
    }
  } finally {
    vi.unstubAllGlobals();
    await local?.close();
    await server.stop();
    rmSync(path, { recursive: true, force: true });
  }
}, 420_000);
