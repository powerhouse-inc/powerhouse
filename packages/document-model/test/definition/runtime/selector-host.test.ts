import { Worker } from "node:worker_threads";
import {
  defineDocumentModel,
  markModelIndexSelector,
  materialize,
  ph,
  projectModelIndex,
  sealIndexSelectorProgram,
  validateModelIndex,
  type IndexHandle,
} from "@powerhousedao/shared/definition";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  IndexSelectorHost,
  SelectorWorkerUnavailable,
  type IndexSelectorHostOptions,
} from "../../../src/index-selector-host/index.js";
import { SelectorPool } from "../../../src/index-selector-host/pool.js";
import { verifySelectorHost } from "../../../src/index-selector-host/probe.js";
import { createSelectorWorker } from "../../../src/index-selector-host/transport.js";

const program = sealIndexSelectorProgram({
  id: ["test/review", 1, "byRisk", "select"],
  revision: 1,
  toolchain: "test",
  body: [
    "array",
    [
      [
        "if",
        [
          "binary",
          ">",
          ["get", ["slot", 0], ["literal", "score"]],
          ["literal", 80],
        ],
        ["literal", "HIGHER"],
        ["literal", "LOW"],
      ],
    ],
  ],
});
const declaration = vi.fn(
  ({ score }: { score: number }): readonly ["HIGHER" | "LOW"] => [
    score > 80 ? "HIGHER" : "LOW",
  ],
);
const review = defineDocumentModel({
  name: "Review",
  id: program.id[0],
  description: "",
  extension: "review",
  version: 1,
  author: { name: "Test" },
  scopes: {
    global: {
      schema: ph.object("ReviewState", {
        fields: { score: ph.Int({ required: true }) },
      }),
      initialValue: { score: 80 },
    },
  },
});
const Review = materialize(
  review.version({
    modules: [],
    indexes: ({ doc, index }) => ({
      byRisk: index.compute({
        revision: 1,
        key: [ph.enum("Risk", { values: ["HIGHER", "LOW"] })],
        inputs: { score: doc.state.global.score },
        select: markModelIndexSelector(declaration, program.programDigest),
      }),
    }),
  }),
);
const byRisk: IndexHandle = Review.indexes.byRisk;
validateModelIndex(byRisk, Review);
const selector = byRisk.selector!;
const request = { handle: byRisk, selector, input: { score: 81 } };
const hosts = new Set<IndexSelectorHost>();
async function launched(options?: IndexSelectorHostOptions | false) {
  const host = new IndexSelectorHost(options);
  hosts.add(host);
  await host.start([program]);
  return host;
}
afterEach(async () => {
  await Promise.all(Array.from(hosts, (host) => host.shutdown()));
  hosts.clear();
});

describe("isolated installed selector runtime", () => {
  it.each([
    { ok: true, value: ["not the canonical enumeration"] },
    { ok: true, value: [], detail: "unexpected worker data" },
    { ok: false, issue: "UNKNOWN" },
  ])(
    "refuses a worker that fails the public fixture with %j",
    async (reply) => {
      const close = vi.fn(() => Promise.resolve());
      const pool = new SelectorPool(1, 500, (receive) => {
        queueMicrotask(() => receive({ ready: true }));
        return { send: () => queueMicrotask(() => receive(reply)), close };
      });
      try {
        expect(await verifySelectorHost(pool)).toBe(false);
      } finally {
        await pool.close();
      }
      expect(close).toHaveBeenCalledOnce();
    },
  );
  it("probes again after a tab becomes available without requiring a package reload", async () => {
    let opened = 0;
    const host = new IndexSelectorHost({}, (receive, lost) => {
      if (opened++ === 0) {
        lost();
        return { send: vi.fn(), close: async () => {} };
      }
      receive({ ready: true });
      return {
        send: ({ program }) =>
          receive({
            ok: true,
            value:
              program.id[0] === "powerhouse/selector-probe"
                ? ["2", "10", "title", "\uE000", "\u{10000}"]
                : ["HIGHER"],
          }),
        close: async () => {},
      };
    });
    hosts.add(host);
    await host.start([program]);
    expect(host.needsProbe).toBe(true);
    expect(host.bind([program])).toBeUndefined();
    await Promise.all([host.ensureAvailable(), host.ensureAvailable()]);
    expect(host.needsProbe).toBe(false);
    await expect(host.bind([program])!(request)).resolves.toEqual(["HIGHER"]);
    expect(opened).toBe(2);
  });
  it("does not retry an executor that fails conformance", async () => {
    const spawn = vi.fn((receive: (value: unknown) => void) => {
      receive({ ready: true });
      return {
        send: () => receive({ ok: true, value: [] }),
        close: async () => {},
      };
    });
    const host = new IndexSelectorHost({}, spawn);
    hosts.add(host);
    await host.start([program]);
    expect(host.needsProbe).toBe(false);
    await host.start([program]);
    expect(host.available).toBe(false);
    expect(spawn).toHaveBeenCalledOnce();
  });
  it("treats a full queue as temporary host pressure and drains it on shutdown", async () => {
    const pool = new SelectorPool(1, 500, () => ({
      send: vi.fn(),
      close: () => Promise.resolve(),
    }));
    const task = {
      selector,
      handle: byRisk,
      program,
      encoded: "{}",
      limits: {},
    };
    const tasks = Array.from({ length: 129 }, () => pool.run(task));
    const drained = Promise.allSettled(tasks);
    try {
      await expect(pool.run(task)).rejects.toBeInstanceOf(
        SelectorWorkerUnavailable,
      );
    } finally {
      await pool.close();
    }
    expect(
      (await drained).every((result) => result.status === "rejected"),
    ).toBe(true);
  });
  it("does not record a selector deadline when the worker is being replaced", async () => {
    const pool = new SelectorPool(1, 20, (receive) => {
      receive({ ready: true });
      return { send: vi.fn(), reconnecting: () => true, close: async () => {} };
    });
    try {
      await expect(
        pool.run({
          selector,
          handle: byRisk,
          program,
          encoded: "{}",
          limits: {},
        }),
      ).rejects.toBeInstanceOf(SelectorWorkerUnavailable);
    } finally {
      await pool.close();
    }
  });
  it("runs canonical, repeated projections in separate workers without invoking package callbacks", async () => {
    const host = await launched({ concurrency: 2 });
    expect(host.available).toBe(true);
    const selectorExecutor = host.bind([program]);
    const instances = [81, 80, 81, 80].map((score) => {
      const doc = Review.utils.createDocument();
      return projectModelIndex(
        byRisk,
        { header: doc.header, state: { ...doc.state, global: { score } } },
        { selectorExecutor },
      );
    });
    const results = await Promise.all(instances);
    expect(results.map((p) => p.entries[0]?.key)).toEqual([
      ["HIGHER"],
      ["LOW"],
      ["HIGHER"],
      ["LOW"],
    ]);
    expect(declaration).not.toHaveBeenCalled();
  }, 30_000);
  it("declines unavailable capabilities and rejects mismatched release artifacts", async () => {
    const disabled = await launched(false);
    expect(disabled.available).toBe(false);
    expect(disabled.bind([program])).toBeUndefined();
    const host = await launched();
    expect(() => host.bind([{ ...program, artifactDigest: "bad" }])).toThrow();
    const unknown = sealIndexSelectorProgram({ ...program, revision: 2 });
    expect(() => host.bind([unknown])).toThrow();
    const execute = host.bind([program])!;
    await expect(
      execute({ ...request, selector: { ...selector, revision: 2 } }),
    ).rejects.toMatchObject({ issue: "REVISION" });
    await expect(
      execute({ ...request, handle: { ...byRisk, name: "foreign" } }),
    ).rejects.toMatchObject({ issue: "REVISION" });
    await expect(
      execute({ ...request, input: { score: 81, privateField: true } }),
    ).rejects.toMatchObject({ issue: "INPUT" });
    const getter = vi.fn(() => 81);
    await expect(
      execute({
        ...request,
        input: Object.defineProperty({}, "score", {
          get: getter,
          enumerable: true,
        }),
      }),
    ).rejects.toMatchObject({ issue: "INPUT" });
    expect(getter).not.toHaveBeenCalled();
    await expect(execute(request)).resolves.toEqual(["HIGHER"]);
    await host.start([unknown]);
    await expect(execute(request)).rejects.toMatchObject({ issue: "REVISION" });
  });
  it.each([
    { instructions: 2 },
    { bytes: 8 },
    { inputBytes: 5 },
    { outputBytes: 5 },
  ])("rejects a contribution exceeding %j", async (options) => {
    const host = await launched(options);
    await expect(host.bind([program])!(request)).rejects.toMatchObject({
      issue: "LIMIT",
    });
    expect(host.available).toBe(true);
  });
  it("cancels queued and running work, replaces its worker, and drains on shutdown", async () => {
    const host = await launched();
    const execute = host.bind([program])!;
    const running = new AbortController();
    const queued = new AbortController();
    const first = execute({ ...request, signal: running.signal });
    const second = execute({ ...request, signal: queued.signal });
    queued.abort();
    running.abort();
    await expect(first).rejects.toBe(running.signal.reason);
    await expect(second).rejects.toBe(queued.signal.reason);
    await expect(execute(request)).resolves.toEqual(["HIGHER"]);
    const pending = expect(execute(request)).rejects.toMatchObject({
      issue: "CAPABILITY",
    });
    await host.shutdown();
    await pending;
    await expect(execute(request)).rejects.toMatchObject({
      issue: "CAPABILITY",
    });
  });
  it("terminates a stalled worker and runs the next job in a fresh runtime", async () => {
    let starts = 0;
    const pool = new SelectorPool(1, 50, (receive, lost) => {
      if (starts++ > 0) return createSelectorWorker(receive, lost);
      const worker = new Worker(
        new URL("./selector-host-stall.fixture.ts", import.meta.url),
        { execArgv: [] },
      );
      worker.on("message", receive);
      worker.on("error", lost);
      return {
        send: (task) => worker.postMessage(task),
        async close() {
          await worker.terminate();
        },
      };
    });
    const task = {
      selector,
      handle: byRisk,
      program,
      limits: {},
      encoded: JSON.stringify(request.input),
    };
    try {
      await expect(pool.run(task)).rejects.toMatchObject({ issue: "LIMIT" });
      await expect(pool.run(task, undefined, 2_000)).resolves.toEqual([
        "HIGHER",
      ]);
      expect(starts).toBe(2);
    } finally {
      await pool.close();
    }
  });
});
