import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AGENTS_DIR, renderWrapper, WRAPPERS } from "../scripts/agents-sync.ts";
import { REPO_DIR } from "./pages.ts";

describe("Claude Code wrappers", () => {
  it.each(WRAPPERS)("$path matches $source", (wrapper) => {
    const file = join(REPO_DIR, wrapper.path);
    const message = `${wrapper.path} differs from apps/academy/agents/${wrapper.source}: run \`pnpm agents:sync\` in apps/academy`;
    expect(existsSync(file), message).toBe(true);
    expect(readFileSync(file, "utf-8"), message).toBe(renderWrapper(wrapper));
  });

  it("wraps every instruction file", () => {
    const sources = new Set(WRAPPERS.map((wrapper) => wrapper.source));
    expect(
      readdirSync(AGENTS_DIR).filter((name) => !sources.has(name)),
    ).toEqual([]);
  });
});
