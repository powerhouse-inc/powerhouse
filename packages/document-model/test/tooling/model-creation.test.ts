import { defineDocumentModelFamily, materialize } from "document-model";
import { describe, expect, it } from "vitest";
import type { ModelCreation } from "../../src/definition/tooling/definition-source-types.js";
import { withModelCreations } from "../../src/definition/tooling/model-creation.js";
import {
  TaskV1Definition,
  TaskV2Definition,
  taskUpgradeManifest,
} from "../definition/fixtures/family-model.js";

describe("model registration scope", () => {
  it("uses the captured version tuple even if the original list is reused", async () => {
    const versions = [TaskV1Definition, TaskV2Definition];
    const family = defineDocumentModelFamily({
      versions,
      upgradeManifest: taskUpgradeManifest,
    });
    versions.reverse();
    const records: ModelCreation[] = [];
    await withModelCreations(
      (creation) => records.push(creation),
      () => {
        materialize(TaskV1Definition);
        materialize(family);
        materialize(TaskV2Definition);
      },
    );
    expect(records.map((creation) => creation.version)).toEqual([1, 1, 2, 2]);
    const [one, first, second, two] = records;
    expect(one.materializedFrom).toBe(first.materializedFrom);
    expect(two.materializedFrom).toBe(second.materializedFrom);
    expect(one.materializedFrom).not.toBe(two.materializedFrom);
    expect(first.upgradeFamily).toBe(family);
    expect(second.upgradeFamily).toBe(family);
    expect(one.upgradeFamily).toBeUndefined();
  });

  it("isolates concurrent evaluations and resumes after dependency initialization", async () => {
    const loaded = Promise.withResolvers<void>();
    const other = Promise.withResolvers<void>();
    const first: number[] = [];
    const second: number[] = [];
    await Promise.all([
      withModelCreations(
        ({ version }) => first.push(version),
        async () => {
          materialize(TaskV1Definition);
          loaded.resolve();
          await withModelCreations(undefined, async () => {
            await other.promise;
            materialize(TaskV2Definition);
          });
          materialize(TaskV1Definition);
        },
      ),
      withModelCreations(
        ({ version }) => second.push(version),
        async () => {
          await loaded.promise;
          materialize(TaskV2Definition);
          other.resolve();
        },
      ),
    ]);
    expect(first).toEqual([1, 1]);
    expect(second).toEqual([2]);
  });

  it.each([true, false])(
    "ignores detached work after an import ends (failed=%s)",
    async (failed) => {
      const records: number[] = [];
      const late = Promise.withResolvers<void>();
      const work: Promise<unknown>[] = [];
      const evaluation = withModelCreations(
        ({ version }) => records.push(version),
        () => {
          materialize(TaskV1Definition);
          work.push(late.promise.then(() => materialize(TaskV2Definition)));
          if (failed) throw new Error("abandoned import");
        },
      );
      if (failed) await expect(evaluation).rejects.toThrow("abandoned import");
      else await evaluation;
      late.resolve();
      await Promise.all(work);
      expect(records).toEqual([1]);
    },
  );
});
