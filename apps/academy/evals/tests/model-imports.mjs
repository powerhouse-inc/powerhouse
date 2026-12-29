// Use the prepared project image to verify the actual Vitest injection.
import assert from "node:assert/strict";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { runtime, suite } from "../subscriptions/images.ts";

const task = "document-model";
const condition = "docs";
const image = "ph-evals-trial:published-" + runtime(task) + "-docs";

for (const entry of [
  "document-model/core",
  "@powerhousedao/shared/definition",
]) {
  test(`checks reducer assertions when the builder comes from ${entry}`, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "academy-import-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    for (const item of [
      "base",
      "subscriptions",
      "task-metadata.ts",
      "package.json",
      "tasks/" + task,
    ]) {
      cpSync(join(suite, item), join(dir, item), { recursive: true });
    }
    const file = join(
      dir,
      "tasks",
      task,
      "solution/files/document-models/reading-list/v1/definition.ts",
    );
    const original = readFileSync(file, "utf8");
    const modified = original.replace(
      'import { defineDocumentModel, ph } from "document-model";',
      `import { defineDocumentModel } from "${entry}";\nimport { ph } from "document-model";`,
    );
    assert.notEqual(modified, original);
    writeFileSync(file, modified);

    const { trial } = await import(
      pathToFileURL(join(dir, "subscriptions/trial.ts"))
    );
    const images = {
      out: dir,
      docs: { hash: "test" },
      trial: async () => image,
    };
    for (const actor of ["oracle", "broken-tests-assert-nothing"]) {
      const result = await trial(
        images,
        { task, actor, condition, attempt: 1 },
        "test",
      );
      assert.ifError(result.error);
      assert.equal(result.reward, actor === "oracle" ? 1 : 0, result.reason);
      if (actor === "oracle") continue;

      // Both mutants must run. A missing hook would also score zero.
      const report = join(
        dir,
        "trials",
        task,
        condition,
        actor,
        "1/verifier/hidden.json",
      );
      const failures = JSON.parse(readFileSync(report, "utf8"))
        .testResults.flatMap((suite) => suite.assertionResults)
        .filter((check) => check.status === "failed");
      assert.equal(failures.length, 2);
      const messages = failures
        .flatMap((check) => check.failureMessages)
        .join("\n");
      assert.match(messages, /No assertion caught drop/);
      assert.match(messages, /No assertion caught swap/);
    }
  });
}
