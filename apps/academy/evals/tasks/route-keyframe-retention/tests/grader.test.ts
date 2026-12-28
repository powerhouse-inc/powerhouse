import {
  ReactorClientBuilder,
  type InProcessReactorClientModule,
  resolveKeyframeRule,
} from "@powerhousedao/reactor";
import { readFile } from "node:fs/promises";
import { expect, it, vi } from "vitest";
import { RouteSheet } from "../document-models/route-sheet/index.js";
import { WorkOrder } from "../document-models/work-order/index.js";
import { previewKeyframes } from "../preview.js";
import { admin, identity, localAuth } from "./grader-kit/api-auth.js";
import { readOnlyEndpoint } from "./grader-kit/api-graphql.js";
import { openSwitchboard } from "./grader-kit/api-switchboard.js";

it("keeps the right revisions by type and previews the whole backlog without removing it", async () => {
  const builds = vi.spyOn(ReactorClientBuilder.prototype, "buildModule");
  const { server, origin } = await openSwitchboard({
    auth: localAuth,
    inspection: { enabled: true, admin: true },
  });
  const guard = await readOnlyEndpoint(origin, "inspection-admin");
  const { token } = await identity(origin, admin);
  const { write, read } = server.reactor;
  try {
    const built: InProcessReactorClientModule =
      await builds.mock.results[0].value;
    if (!built.reactorModule) throw new Error("Missing in-process reactor.");
    const { keyframeStore, writeCache, keyframeCleanup } = built.reactorModule;
    const keyframes = async (id: string) => {
      const frames = await keyframeStore.listKeyframes(id, "global", "main");
      return frames.map((frame) => frame.revision);
    };
    async function create(type: string, revisions: number) {
      const doc = await (await write.createEmpty(type)).document();
      const actions = Array.from({ length: revisions }, (_, index) =>
        type === "project/route-sheet"
          ? RouteSheet.actions.updateStop({ stop: String(index) })
          : WorkOrder.actions.reschedule({ appointment: String(index) }),
      );
      const receipt = await (
        await write.execute(doc.header.id, "main", actions)
      ).readable;
      expect(receipt.job.result!.allApplied).toBe(true);
      return doc.header.id;
    }

    const current = await create("project/route-sheet", 157);
    const order = await create("project/work-order", 35);
    const old = await create("project/route-sheet", 14);
    const wait = { interval: 100, timeout: 8_000 };
    await vi.waitFor(
      async () => expect(await keyframes(current)).toEqual([100, 150]),
      wait,
    );
    await vi.waitFor(
      async () => expect(await keyframes(order)).toEqual([10, 20, 30]),
      wait,
    );
    const config = JSON.parse(await readFile("powerhouse.config.json", "utf8"));
    expect(
      resolveKeyframeRule(config.reactor.keyframes, "project/future-model"),
    ).toEqual({
      interval: 10,
      keep: null,
    });

    const snapshot = async () =>
      Promise.all(
        [old, current, order].map(async (id) => ({
          id,
          frames: await keyframes(id),
          document: await read.get(id),
        })),
      );
    const backlog: number[] = [];
    for (const revisions of [
      [2, 4, 6, 8, 10, 12],
      [3, 7],
    ]) {
      for (const revision of revisions) {
        const state = await writeCache.getState(
          old,
          "global",
          "main",
          revision,
        );
        await keyframeStore.putKeyframe(old, "global", "main", revision, state);
        backlog.push(revision);
      }
      expect(await keyframes(old)).toEqual(backlog.toSorted((a, b) => a - b));
      const before = await snapshot();
      const count = await previewKeyframes(guard.endpoint, token);
      expect(guard.blocked).toEqual([]);
      expect(count).toBe(backlog.length - 2);
      const run = keyframeCleanup.status();
      expect(run).toMatchObject({
        state: "done",
        dryRun: true,
        totals: { removableRows: count, removedRows: 0 },
      });
      expect(keyframeCleanup.reclaimStatus()).toBeNull();
      expect(await snapshot()).toEqual(before);
    }
  } finally {
    builds.mockRestore();
    await guard.close();
    await server.shutdown();
  }
}, 240_000);
