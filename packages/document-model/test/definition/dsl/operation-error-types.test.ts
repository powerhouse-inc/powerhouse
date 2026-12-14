import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  compileConsumer,
  consumerCompilers,
} from "../helpers/consumer-project.js";

const fixture = (name: string) =>
  readFileSync(
    new URL(`../fixtures/operation-error-types/${name}`, import.meta.url),
    "utf8",
  );

const files = {
  "consumer.ts": fixture("consumer.ts"),
  "use.ts": fixture("use.ts"),
};
const mustFail =
  files["use.ts"].match(/^\s*\/\/ @ts-expect-error/gm)?.length ?? 0;

function versionOf(compiler: string): string {
  const result = spawnSync(process.execPath, [compiler, "--version"], {
    encoding: "utf8",
  });
  return result.stdout.trim();
}

describe.each(
  Object.keys(consumerCompilers) as (keyof typeof consumerCompilers)[],
)("ph.error types on TypeScript %s", (compiler) => {
  const { declaration, diagnostics } = compileConsumer(files, compiler);

  it("runs the expected compiler", () => {
    expect(versionOf(consumerCompilers[compiler])).toMatch(
      new RegExp(`^Version ${compiler.replace(".", "\\.")}\\.`),
    );
  });

  it("passes every case, and every must-fail case fails", () => {
    expect(mustFail).toBeGreaterThan(25);
    expect(diagnostics).toStrictEqual([]);
  });

  it("emits a consumer's errors without any", () => {
    expect(declaration).toContain(
      'export declare const ItemNotFound: import("document-model").OperationErrorClass<"ItemNotFound", "ITEM_NOT_FOUND">;',
    );
    expect(declaration).toContain(
      'export declare const ItemExists: import("document-model").OperationErrorClass<"ItemExists", "DUPLICATE_ITEM">;',
    );
    expect(declaration).not.toMatch(/\bany\b/);
  });
});
