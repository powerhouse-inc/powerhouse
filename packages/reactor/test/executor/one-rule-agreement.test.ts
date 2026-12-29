import {
  type SampleDocument,
  addItem,
  sampleStateReducer,
  Sample,
} from "document-model/test/sample";
import {
  baseReducerVersion,
  deriveScope,
} from "@powerhousedao/shared/document-model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import type { InProcessReactorModule } from "../../src/core/types.js";
import { JobStatus } from "../../src/shared/types.js";
import {
  createBaseReducer3Document,
  createSampleDocument,
  createUndoV3ReactorBuilder,
} from "../factories.js";
import {
  assertOneRuleAgreement,
  seedLongStream,
  storedRows,
  timeColdRebuild,
} from "./one-rule-agreement.js";

let module: InProcessReactorModule | undefined;

afterEach(() => {
  module?.reactor.kill();
  module = undefined;
});

async function settled(jobId: string): Promise<string | undefined> {
  await vi.waitUntil(
    async () => {
      const { status } = await module!.reactor.getJobStatus(jobId);
      return status === JobStatus.READ_READY || status === JobStatus.FAILED;
    },
    { timeout: 10_000 },
  );
  const job = await module!.reactor.getJobStatus(jobId);
  return job.status === JobStatus.FAILED
    ? (job.error?.message ?? "failed")
    : undefined;
}

describe("base-reducer 2", () => {
  // A stream without skips or RETRACTs applies whole under either rule.
  it("the one-rule harness agrees on a stream without undo", async () => {
    module = await new ReactorBuilder()
      .withDocumentModelSources([Sample])
      .withWriteCacheConfig({ keyframeInterval: 2 })
      .buildModule();
    const document = createSampleDocument({
      signaturePolicy: "legacy",
      protocolVersions: { "base-reducer": 2 },
    });
    const docId = document.header.id;
    expect(await settled((await module.reactor.create(document)).id)).toBe(
      undefined,
    );
    for (const id of ["a", "b", "c"]) {
      const job = await module.reactor.execute(docId, "main", [
        addItem({ id, name: id }),
      ]);
      expect(await settled(job.id)).toBeUndefined();
    }

    const { expected } = await assertOneRuleAgreement({ module, document });
    expect((expected as SampleDocument["state"]["global"]).items).toHaveLength(
      3,
    );
  });
});

describe("base-reducer 3", () => {
  it("rebuilds a long stream in time linear in its rows", async () => {
    const times: Record<number, number> = {};
    for (const count of [1000, 4000]) {
      module?.reactor.kill();
      module = await createUndoV3ReactorBuilder().buildModule();
      const document = createBaseReducer3Document({
        signaturePolicy: "legacy",
      });
      const docId = document.header.id;
      expect(baseReducerVersion(document.header)).toBe(3);
      expect(await settled((await module.reactor.create(document)).id)).toBe(
        undefined,
      );
      await seedLongStream(module, document, count);

      const rows = await storedRows(module, docId);
      expect(rows).toHaveLength(count);
      module.writeCache.invalidate(docId);
      const rebuilt = await module.writeCache.getState(docId, "global", "main");
      const derived = deriveScope(
        document,
        rows,
        () => sampleStateReducer as never,
      ).document;
      expect((rebuilt as SampleDocument).state.global).toEqual(
        (derived as SampleDocument).state.global,
      );

      times[count] = await timeColdRebuild(module, docId);
    }

    // Quadratic would be about 16 times; the floor absorbs timer noise.
    const [short, long] = [times[1000], times[4000]];
    expect(
      long,
      `1k rows: ${short.toFixed(1)}ms, 4k rows: ${long.toFixed(1)}ms`,
    ).toBeLessThan(10 * Math.max(short, 25));
  }, 120_000);
});
