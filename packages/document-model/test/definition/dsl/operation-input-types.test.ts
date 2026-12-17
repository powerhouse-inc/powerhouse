import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  compileConsumer,
  consumerCompilers,
} from "../helpers/consumer-project.js";

const fixture = (name: string) =>
  readFileSync(
    new URL(`../fixtures/operation-input-types/${name}`, import.meta.url),
    "utf8",
  );

describe.each(
  Object.keys(consumerCompilers) as (keyof typeof consumerCompilers)[],
)("operation input types on TypeScript %s", (compiler) => {
  it("passes every case, and every must-fail case fails", () => {
    const { diagnostics } = compileConsumer(
      { "consumer.ts": fixture("consumer.ts"), "use.ts": fixture("use.ts") },
      compiler,
    );
    expect(diagnostics).toStrictEqual([]);
  });
});
