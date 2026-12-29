import { undo } from "@powerhousedao/shared/document-model";
import { baseLoadFromFile, baseSaveToFile } from "document-model/node";
import {
  Sample,
  setSampleName,
  setSampleDescription,
} from "document-model/test/sample";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

describe("document archives", () => {
  let tempDir: string;
  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "sample-zip-"));
    return () => rmSync(tempDir, { recursive: true, force: true });
  });

  it("restores state, operation hashes and timestamps", async () => {
    const doc = Sample.reducer(
      Sample.utils.createDocument(),
      setSampleName({ name: "test" }),
    );
    const path = await baseSaveToFile(doc, tempDir, "sample", "test");
    expect(path).toBe(join(tempDir, "test.sample.phd"));
    const loaded = await baseLoadFromFile(path, Sample.reducer);
    expect(loaded.state.global.name).toBe("test");
    expect(loaded.operations.global).toMatchObject([
      {
        hash: doc.operations.global![0].hash,
        index: 0,
        skip: 0,
        action: {
          input: { name: "test" },
          scope: "global",
          type: "SET_SAMPLE_NAME",
        },
        timestampUtcMs: doc.operations.global![0].timestampUtcMs,
      },
    ]);
  });

  it("omits cached resulting states from exported operations", async () => {
    let doc = Sample.utils.createDocument();
    for (const action of [
      setSampleName({ name: "test" }),
      setSampleDescription({ description: "desc-test" }),
      setSampleName({ name: "name-test" }),
    ]) {
      doc = Sample.reducer(doc, action, undefined, {
        reuseOperationResultingState: true,
      });
    }
    expect(doc.operations.global).toHaveLength(3);
    for (const operation of doc.operations.global!) {
      expect(operation.resultingState).toBeDefined();
    }
    const path = await baseSaveToFile(doc, tempDir, "sample", "cached");
    const loaded = await baseLoadFromFile(path, Sample.reducer);
    expect(loaded.operations.global).toHaveLength(3);
    for (const operation of loaded.operations.global!) {
      expect(operation.resultingState).toBeUndefined();
    }
  });

  it("preserves undo state on load", async () => {
    const named = Sample.reducer(
      Sample.utils.createDocument(),
      setSampleName({ name: "test" }),
    );
    const doc = Sample.reducer(named, undo());
    expect(doc.state.global.name).toBe("");
    const path = await baseSaveToFile(doc, tempDir, "sample", "undo");
    const loaded = await baseLoadFromFile(path, Sample.reducer);
    expect(loaded.state.global.name).toBe("");
    expect(loaded.operations.global).toMatchObject([
      { index: 0, action: { scope: "global", type: "SET_SAMPLE_NAME" } },
      { index: 1, action: { scope: "global" } },
    ]);
    expect(JSON.parse(JSON.stringify(loaded))).toStrictEqual(
      JSON.parse(JSON.stringify({ ...doc, clipboard: [] })),
    );
  });
});
