import {
  supportsModelIndexes,
  type IndexPartitionInput,
} from "@powerhousedao/reactor";
import {
  bindPackageIndex,
  defineIndex,
  indexId,
  IndexQueryError,
  type IndexHandle,
} from "document-model";
import { describe, expect, it, vi } from "vitest";
import {
  RoutingReactorClient,
  type RoutedIndexOwner,
} from "../../src/index.js";
import { label, proof, route } from "./host.js";
import {
  Invoice,
  byDrive,
  byLabel,
  byTag,
  owners,
  privateLabel,
  revenue,
} from "./plans.js";

const unknown = { code: "INDEX_UNAVAILABLE" };
const denied = { code: "INDEX_DENIED" };
const missing = { code: "INDEX_CAPABILITY_MISSING" };
const invalid = { code: "INDEX_INVALID_QUERY" };
const stale = { code: "INDEX_CURSOR_STALE" };
const incomplete = { code: "INDEX_INCOMPLETE" };

function failure(documentId: string): IndexPartitionInput {
  return {
    documentId,
    dependency: byLabel.dependencies[0],
    failure: "PH-DM-INDEX-INPUT",
  };
}

describe("index route authorization", () => {
  it.each(["reader", "partition", "owner"] as const)(
    "revokes a custom %s while the last partition confirms its result",
    async (side) => {
      const { read, east, west, options } = route();
      east.inputs = [label("ea")];
      let revision = 0;
      const owner = options.owners.east;
      const bind = owner.bind!.bind(owner);
      owner.authorizationRevision = () => (side === "owner" ? revision : 0);
      owner.bind = async (...args) => {
        const reader = await bind(...args);
        const atBind = revision;
        return {
          ...reader,
          catalogCurrent: () => side !== "reader" || revision === atBind,
          async open(...input) {
            const opened = await reader.open(...input);
            const atOpen = revision;
            return {
              ...opened,
              catalogCurrent: () => side !== "partition" || revision === atOpen,
            };
          },
        };
      };
      west.validate = () => {
        if (!revision) {
          revision++;
          east.session = false;
        }
        return true;
      };
      await expect(read.queryIndex(byLabel, {})).rejects.toMatchObject(denied);
      expect(revision).toBe(1);
    },
  );

  it("rechecks the grant captured before a custom bind can change it", async () => {
    const { read, east, options } = route();
    const owner = options.owners.east;
    const original = owner.authorizeTransfer.bind(owner);
    let revision = 0;
    owner.authorizeTransfer = async (delegation, signal) => {
      const grant = await original(delegation, signal);
      return grant && { ...grant, authorizationRevision: () => revision };
    };
    const bind = owner.bind!.bind(owner);
    let opens = 0;
    owner.bind = async (...args) => {
      if (args[0].query && ++opens === 2) {
        revision++;
        east.session = false;
      }
      return bind(...args);
    };
    await expect(read.explainIndex(byLabel, {})).rejects.toMatchObject(denied);
    expect(revision).toBe(1);
  });

  it("retires all pages from a revoked snapshot and isolates retained data from a mutable adapter", async () => {
    const { read, east, west } = route();
    const pair = label("wb", "B", 20);
    east.inputs = [label("ea", "A"), label("ec", "C")];
    west.inputs = [pair];
    const first = await read.queryIndex(byLabel, { snapshot: true, limit: 1 });
    Object.assign(pair.hit!, { key: ["Z"], value: { amount: 100 } });
    const second = await first.next!();
    expect(second.results[0]).toMatchObject({
      key: ["B"],
      value: { amount: 20 },
    });
    west.current = false;
    await expect(second.next!()).rejects.toMatchObject(stale);
    west.current = true;
    await expect(first.next!()).rejects.toMatchObject(stale);
    await expect(second.next!()).rejects.toMatchObject(stale);
  });

  it("cancels in-flight access work on an authoritative refusal", async () => {
    const { options } = route();
    const entered = Promise.withResolvers<AbortSignal>();
    const { read } = route(byLabel, {
      owners: {
        east: {
          ...options.owners.east,
          authorizeTransfer(_request, signal) {
            entered.resolve(signal);
            return new Promise<false>((resolve) =>
              signal.addEventListener("abort", () => resolve(false), {
                once: true,
              }),
            );
          },
        },
        west: { ...options.owners.west, authorizeTransfer: () => false },
      },
    });
    await expect(read.queryIndex(byLabel)).rejects.toMatchObject(denied);
    expect((await entered.promise).aborted).toBe(true);
  });

  it("enforces the tightest owner deadline even for an adapter that waits on the shared signal", async () => {
    const { read, east, west } = route();
    west.entry = {
      ...west.entry,
      limits: { ...west.entry.limits, maxTimeoutMs: 50 },
    };
    east.beforeRead = (signal) =>
      new Promise((resolve) =>
        signal.addEventListener("abort", () => resolve(), { once: true }),
      );
    await expect(read.queryIndex(byLabel)).rejects.toMatchObject({
      code: "INDEX_TIMEOUT",
    });
    expect(
      west.requests.find((request) => request.query)?.query?.timeoutMs,
    ).toBe(50);
  });

  it("advertises only managed routes and rejects conflicting ownership or plans at registration", async () => {
    const { options, backends } = route();
    const unsupported = new RoutingReactorClient(backends);
    expect(supportsModelIndexes(unsupported)).toBe(false);
    expect(supportsModelIndexes(unsupported.read)).toBe(false);
    function install(handle: IndexHandle, replicas = owners) {
      return new RoutingReactorClient(backends, {
        indexes: {
          ...options,
          plans: [{ handle, owners: replicas, publication: "checked" }],
        },
      });
    }
    expect(() => install({ ...byLabel, scope: "local" })).toThrow(TypeError);
    expect(() => install({ ...byLabel, planDigest: "altered" })).toThrow(
      TypeError,
    );
    expect(() => install(byLabel, ["west", "west"])).toThrow(TypeError);
    expect(() => install(byLabel, [])).toThrow(TypeError);
    expect(() =>
      route(byLabel, {
        owners: { east: { ...options.owners.east, tenant: "other" } },
      }),
    ).toThrow(TypeError);
    await expect(
      route(byLabel, { owners: { east: options.owners.east } }).read.queryIndex(
        byLabel,
      ),
    ).rejects.toMatchObject(missing);
  });

  it("refuses unknown plans, lost sessions and disallowed audiences before parsing arguments", async () => {
    const { read, east, state } = route();
    await expect(read.queryIndex(byTag, { limit: -1 })).rejects.toMatchObject(
      denied,
    );
    expect(east.requests).toHaveLength(0);
    state.active = false;
    await expect(read.queryIndex(byLabel, { limit: -1 })).rejects.toMatchObject(
      denied,
    );
    await expect(read.inspectIndexes()).rejects.toMatchObject(denied);
    expect(east.requests).toHaveLength(0);
    const { options } = route(privateLabel);
    const restricted = route(privateLabel, {
      caller: () => ({ ...options.caller()!, audience: () => false }),
    });
    await expect(
      restricted.read.queryIndex(privateLabel, { limit: -1 }),
    ).rejects.toMatchObject(denied);
    expect((await restricted.read.inspectIndexes()).entries).toEqual([]);
    expect(restricted.west.requests).toHaveLength(0);
    const down = route();
    down.west.admitted = false;
    down.east.available = false;
    await expect(
      down.read.queryIndex(byLabel, { limit: -1 }),
    ).rejects.toMatchObject(denied);
    down.west.admitted = true;
    await expect(down.read.queryIndex(byLabel)).rejects.toMatchObject(unknown);
    const broken = route(byLabel, {
      caller: () => {
        throw new Error("private policy details");
      },
    });
    await expect(broken.read.inspectIndexes()).rejects.toMatchObject(unknown);
  });

  it("checks custom reader freshness at release and discards obsolete catalogs", async () => {
    const { read, east, options } = route();
    const owner = options.owners.east;
    const bind = owner.bind!.bind(owner);
    let change = true;
    owner.bind = async (...args) => ({
      ...(await bind(...args)),
      catalogCurrent() {
        if (!change) return true;
        change = false;
        east.admitted = false;
        return false;
      },
    });
    expect((await read.inspectIndexes()).entries).toEqual([]);
    expect(change).toBe(false);
  });

  it("ignores a stale catalog check for an entry another owner withholds", async () => {
    const { read, options, west } = route();
    const owner = options.owners.east;
    const bind = owner.bind!.bind(owner);
    const check = vi.fn(() => {
      throw new Error("unreachable catalog");
    });
    owner.bind = async (...args) => ({
      ...(await bind(...args)),
      catalogCurrent: check,
    });
    west.admitted = false;
    expect((await read.inspectIndexes()).entries).toEqual([]);
    expect(check).not.toHaveBeenCalled();
  });

  it("preserves the exact delegated context and refuses a service principal substitution", async () => {
    const { read, east, state } = route();
    state.subject = { address: "0xb" };
    await read.queryIndex(byLabel, {
      limit: 3,
      direction: "desc",
      timeoutMs: 3000,
    });
    const request = east.requests.find((item) => item.query);
    expect(request).toMatchObject({
      formatVersion: 1,
      host: "reporter",
      tenant: "billing",
      route: "typed",
      binding: "session-a",
      subject: { address: "0xb" },
      owner: "east",
      operation: "query",
      owners,
      id: indexId(byLabel),
      planDigest: byLabel.planDigest,
      kind: byLabel.kind,
      sources: byLabel.dependencies,
      expiresAt: state.expiresAt,
      query: {
        branch: "main",
        limit: 3,
        direction: "desc",
        consistency: "eventual",
      },
    });
    expect(request?.subject).not.toHaveProperty("key");
    expect(request?.deadline).toBeLessThanOrEqual(Date.now() + 3000);
    expect(Object.isFrozen(request?.query)).toBe(true);
    for (const subject of [
      {},
      { key: "app" },
      { address: "0xb", key: "app" },
    ]) {
      state.subject = subject;
      await read.queryIndex(byLabel);
      expect(east.requests.at(-1)?.subject).toEqual(subject);
    }
    const { options } = route();
    const impersonation: RoutedIndexOwner = {
      ...options.owners.east,
      authorizeTransfer: (request) => ({
        ...options.caller()!,
        binding: request.binding,
        subject: { key: "operator" },
      }),
    };
    const foreign = route(byLabel, {
      owners: { ...options.owners, east: impersonation },
    });
    await expect(foreign.read.queryIndex(byLabel)).rejects.toMatchObject(
      unknown,
    );
    expect(foreign.west.tokens).toHaveLength(0);
  });

  it("orders container, digest, cursor and proof checks without leaking participant details", async () => {
    const classify = vi.fn(() =>
      Promise.reject(new Error("private origin and raw key")),
    );
    const { read, east, west } = route(byDrive, { barriers: { classify } });
    const bad = { ...byDrive, planDigest: "stale" };
    const args = {
      driveId: "drive",
      cursor: "foreign",
      consistencyToken: proof("other"),
    };
    east.container = "unknown";
    west.container = "deny";
    await expect(read.queryIndex(bad, args)).rejects.toMatchObject(denied);
    west.container = "allow";
    await expect(read.queryIndex(bad, args)).rejects.toMatchObject(unknown);
    east.container = "allow";
    await expect(read.queryIndex(bad, args)).rejects.toMatchObject({
      code: "INDEX_PLAN_MISMATCH",
    });
    await expect(read.queryIndex(byDrive, args)).rejects.toMatchObject(stale);
    expect(classify).not.toHaveBeenCalled();
    await expect(
      read.queryIndex(byDrive, { ...args, cursor: undefined }),
    ).rejects.toMatchObject({
      ...unknown,
      message: new IndexQueryError("INDEX_UNAVAILABLE").message,
    });
    expect(classify).toHaveBeenCalledTimes(1);
    expect(east.tokens).toHaveLength(0);
    expect(west.tokens).toHaveLength(0);
  });

  it("intersects limits and supported query modes even for empty data", async () => {
    const { read, east, west } = route();
    east.entry = {
      ...east.entry,
      limits: { ...east.entry.limits, maxPageSize: 4, defaultPageSize: 3 },
    };
    west.entry = {
      ...west.entry,
      modes: {
        ...west.entry.modes,
        subscribe: false,
        snapshot: false,
        consistency: ["eventual"],
      },
    };
    const entry = (await read.inspectIndexes()).entries[0];
    expect(entry.defaults.limit).toBe(3);
    expect(entry.limits.maxPageSize).toBe(4);
    expect(entry.modes).toMatchObject({
      subscribe: false,
      snapshot: false,
      consistency: ["eventual"],
    });
    await expect(read.queryIndex(byLabel, { limit: 5 })).rejects.toMatchObject(
      invalid,
    );
    await expect(
      read.queryIndex(byLabel, { consistency: "complete" }),
    ).rejects.toMatchObject(missing);
    await expect(
      read.queryIndex(byLabel, { snapshot: true }),
    ).rejects.toMatchObject(missing);
    expect(west.tokens).toHaveLength(0);
    expect(await read.queryIndex(byLabel)).toEqual({
      results: [],
      coverage: "eventual",
      partial: false,
    });
    west.entry = { ...west.entry, modes: { ...west.entry.modes, kinds: [] } };
    await expect(read.queryIndex(byLabel)).rejects.toMatchObject(missing);
  });

  it("uses caller and owner restrictions together and requires exact membership proof", async () => {
    const { read, east, west, state, hidden, placements, router } = route();
    east.inputs = [label("eA"), label("eB"), label("eA"), label("wA", "stale")];
    west.inputs = [label("wA"), label("wB")];
    hidden.add("eB");
    west.denied.add("wB");
    router.setPlacement("eA", "west");
    expect(
      (await read.queryIndex(byLabel, { consistency: "complete" })).results.map(
        (row) => row.documentId,
      ),
    ).toEqual(["eA", "wA"]);
    east.inputs.push(label("eA", "conflicting"));
    await expect(read.queryIndex(byLabel)).rejects.toMatchObject(unknown);
    east.inputs.pop();
    placements.set("eA", undefined);
    await expect(read.queryIndex(byLabel)).rejects.toMatchObject(unknown);
    hidden.add("eA");
    expect(
      (await read.queryIndex(byLabel)).results.map((row) => row.documentId),
    ).toEqual(["wA"]);
    state.owners = ["east"];
    await expect(read.queryIndex(byLabel)).rejects.toMatchObject(unknown);
    state.owners = owners;
    state.available = false;
    await expect(read.queryIndex(byLabel)).rejects.toMatchObject(unknown);
    state.available = true;
    west.backend.health = "down";
    await expect(read.queryIndex(byLabel)).rejects.toMatchObject(unknown);
  });

  it("restricts failure probes to the requested public union arm", async () => {
    const both = bindPackageIndex(
      "@acme/test",
      defineIndex({
        name: "both",
        sources: { l: Invoice, r: Invoice },
        query: ({ db }) =>
          db
            .selectFrom("l")
            .select("l.label")
            .unionAll(db.selectFrom("r").select("r.label")),
        key: ["label"],
      }),
    );
    const { read, east, hidden } = route(both);
    const documentId = "e-bad";
    east.inputs = [
      {
        ...failure(documentId),
        dependency: both.dependencies.find((d) => d.alias === "l")!,
      },
    ];
    const probe = (arm: number) =>
      read.explainIndex(both, {}, { documentId, arm });
    await expect(probe(0)).resolves.toMatchObject({
      failure: { code: "PH-DM-INDEX-INPUT" },
    });
    await expect(probe(1)).resolves.toMatchObject({ failure: null });
    for (const arm of [null, undefined, -1, 0.5, 2]) {
      await expect(probe(arm as number)).rejects.toMatchObject(invalid);
    }
    hidden.add(documentId);
    await expect(probe(0)).resolves.toMatchObject({ failure: null });
  });

  it("rejects invalid probes only after route admission and captures valid probes as data", async () => {
    const { read, state, east } = route();
    east.inputs = [failure("e-bad")];
    const probe = { documentId: "e-bad" };
    const request = read.explainIndex(byLabel, {}, probe);
    probe.documentId = "ea";
    await expect(request).resolves.toMatchObject({
      failure: { code: "PH-DM-INDEX-INPUT" },
    });
    const get = vi.fn(() => "e-bad");
    const getter = Object.defineProperty({}, "documentId", {
      enumerable: true,
      get,
    });
    for (const invalidProbe of [
      null,
      { documentId: "e-bad", arm: null },
      { documentId: "e-bad", extra: 1 },
      getter,
    ]) {
      const call = () =>
        read.explainIndex(byLabel, {}, invalidProbe as { documentId: string });
      state.active = false;
      await expect(call()).rejects.toMatchObject(denied);
      state.active = true;
      await expect(call()).rejects.toMatchObject(invalid);
    }
    expect(get).not.toHaveBeenCalled();
  });

  it("propagates failures on every affected page and discloses only an authorized probe", async () => {
    const { read, east, west, hidden } = route();
    east.inputs = [failure("e-bad"), label("ea")];
    west.inputs = [label("wb"), failure("w-bad")];
    hidden.add("w-bad");
    for (const consistency of ["eventual", "complete"] as const) {
      const first = await read.queryIndex(byLabel, { limit: 1, consistency });
      expect(first).toMatchObject({ coverage: consistency, partial: true });
      expect(await first.next!()).toMatchObject({
        coverage: consistency,
        partial: true,
      });
      await expect(
        read.queryIndex(byLabel, { failOnProjectionError: true, consistency }),
      ).rejects.toMatchObject(incomplete);
    }
    await expect(
      read.queryIndex(byLabel, { snapshot: true }),
    ).rejects.toMatchObject(incomplete);
    expect(
      await read.queryIndex(byLabel, { eq: ["none"], consistency: "complete" }),
    ).toEqual({ results: [], coverage: "complete", partial: true });
    const describe = async (documentId: string) =>
      (await read.explainIndex(byLabel, {}, { documentId })).failure;
    expect(await describe("e-bad")).toEqual({
      code: "PH-DM-INDEX-INPUT",
      repair: "correctInput",
    });
    expect(await describe("w-bad")).toBeNull();
    expect(await describe("not-found")).toBeNull();
    expect(await describe("ea")).toBeNull();
    hidden.add("e-bad");
    expect(await read.queryIndex(byLabel, { snapshot: true })).toMatchObject({
      partial: false,
      coverage: "complete",
    });
    hidden.delete("e-bad");
    east.inputs = [{ ...failure("e-bad"), required: true }];
    await expect(
      read.queryIndex(byLabel, { failOnProjectionError: false }),
    ).rejects.toMatchObject(incomplete);
    const group = route(revenue);
    await expect(
      group.read.explainIndex(revenue, {}, { documentId: "ea" }),
    ).rejects.toMatchObject(invalid);
  });

  it("captures immutable arguments, strips no required barriers and binds each continuation", async () => {
    const { read, east, west, state, notify } = route();
    const original = { limit: 1, consistencyToken: proof("earlier") };
    const documentId = "east-private-invoice";
    east.inputs = [label(documentId, "A"), label("ec", "C")];
    west.inputs = [label("wb", "B")];
    const work = read.queryIndex(byLabel, original);
    original.limit = 3;
    original.consistencyToken = proof("changed after dispatch");
    const response = await work;
    expect(response.results).toHaveLength(1);
    expect(response.nextCursor).not.toContain(documentId);
    const cursor = response.nextCursor;
    const args = { limit: 1, cursor };
    expect(east.tokens).toEqual([["earlier"]]);
    expect(west.checks).toEqual([["earlier"]]);
    await read.queryIndex(byLabel, {
      ...args,
      consistencyToken: proof("later"),
    });
    expect(east.tokens.at(-1)).toEqual(["earlier", "later"]);
    await expect(
      read.queryIndex(byLabel, { ...args, limit: 2 }),
    ).rejects.toMatchObject(stale);
    await expect(
      read.queryIndex(byLabel, { ...args, direction: "desc" }),
    ).rejects.toMatchObject(stale);
    await expect(
      read.queryIndex(byLabel, {
        ...args,
        consistencyToken: { version: 1, coordinates: [], createdAtUtcIso: "" },
      }),
    ).rejects.toMatchObject(missing);
    state.binding = "session-b";
    await expect(read.queryIndex(byLabel, args)).rejects.toMatchObject(stale);
    await expect(response.next!()).rejects.toMatchObject(denied);
    state.binding = "session-a";
    state.subject = { address: "0x123", key: "app" };
    await expect(read.queryIndex(byLabel, args)).rejects.toMatchObject(stale);
    state.subject = { address: "0x123" };
    notify({ kind: "purge", documentId: "w-never-visible" });
    expect((await response.next!()).results[0].documentId).toBe("wb");
    state.epoch++;
    await expect(response.next!()).rejects.toMatchObject(stale);
  });

  it("reclassifies proof obligations and refuses partial evidence and late writes on a pinned cut", async () => {
    let revision = 0;
    const { read, east, west } = route(byLabel, {
      barriers: {
        classify(proof) {
          const required = { status: "required" as const, proofs: [proof] };
          const irrelevant = { status: "irrelevant" as const };
          if (proof === "unverifiable")
            return Promise.resolve(new Map([["east", required]]));
          return Promise.resolve(
            new Map<string, typeof required | typeof irrelevant>([
              ["east", required],
              ["west", revision++ === 0 ? irrelevant : required],
            ]),
          );
        },
      },
    });
    east.inputs = [label("ea", "A")];
    west.inputs = [label("wb", "B")];
    await expect(
      read.queryIndex(byLabel, { consistencyToken: proof("unverifiable") }),
    ).rejects.toMatchObject(unknown);
    const page = await read.queryIndex(byLabel, {
      limit: 1,
      snapshot: true,
      consistencyToken: proof("first"),
    });
    expect(west.tokens).toEqual([[], ["first"]]);
    const readCount = east.tokens.length;
    west.validate = (mode, proofs) =>
      mode === "snapshot" &&
      proofs.every((token) => token.indexBarrier === "first");
    expect((await page.next!()).results[0].documentId).toBe("wb");
    await expect(
      read.queryIndex(byLabel, {
        snapshot: true,
        limit: 1,
        cursor: page.nextCursor,
        consistencyToken: proof("later"),
      }),
    ).rejects.toMatchObject(stale);
    expect(east.tokens).toHaveLength(readCount);
  });

  it("holds one deadline over every owner, cancellation, projection and release", async () => {
    const { read, east } = route();
    const entered = Promise.withResolvers<AbortSignal>();
    east.beforeRead = async (signal) => {
      entered.resolve(signal);
      await new Promise<void>((resolve) =>
        signal.addEventListener("abort", () => resolve(), { once: true }),
      );
    };
    const controller = new AbortController();
    const work = read.queryIndex(byLabel, { signal: controller.signal });
    const receiver = await entered.promise;
    controller.abort();
    await expect(work).rejects.toMatchObject({ code: "INDEX_TIMEOUT" });
    expect(receiver.aborted).toBe(true);
    await expect(
      read.queryIndex(byLabel, { timeoutMs: 20 }),
    ).rejects.toMatchObject({ code: "INDEX_TIMEOUT" });
  });
});
