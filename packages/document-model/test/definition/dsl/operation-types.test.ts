import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  compileConsumer,
  consumerCompilers,
} from "../helpers/consumer-project.js";

const compilers = Object.keys(
  consumerCompilers,
) as (keyof typeof consumerCompilers)[];

describe.each(
  ["operation-input-types", "operation-types"].flatMap((fixture) =>
    compilers.map((compiler) => [fixture, compiler] as const),
  ),
)("%s on TypeScript %s", (fixture, compiler) => {
  const read = (name: string) =>
    readFileSync(
      new URL(`../fixtures/${fixture}/${name}`, import.meta.url),
      "utf8",
    );
  const { declaration, diagnostics } = compileConsumer(
    { "consumer.ts": read("consumer.ts"), "use.ts": read("use.ts") },
    compiler,
  );

  it("passes every case, and every must-fail case fails", () => {
    expect(diagnostics).toStrictEqual([]);
  });

  it("publishes neither an operation's key type nor an `any` input", () => {
    expect(declaration).not.toContain("KeyedOperationToken");
    expect(declaration).not.toContain("NoInfer");
    expect(declaration).not.toContain("ModelOperationToken<any");
  });
});
