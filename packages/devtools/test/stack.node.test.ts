import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readStack } from "../src/server/stack.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true });
});

/** The project `readStack` sees for a package.json of `text`, or none. */
function projectOf(text?: string) {
  const root = mkdtempSync(join(tmpdir(), "ph-devtools-stack-"));
  roots.push(root);
  if (text !== undefined) writeFileSync(join(root, "package.json"), text);
  return readStack({ projectRoot: root }).project;
}

describe("the project in GET info", () => {
  it.each([
    ["a string", { license: "MIT" }, "MIT"],
    ["the old object form", { license: { type: "ISC" } }, "ISC"],
    ["nothing", {}, null],
    ["a number", { license: 3 }, null],
  ])("reads a license given as %s", (_what, fields, license) => {
    expect(projectOf(JSON.stringify({ name: "p", ...fields }))).toEqual({
      name: "p",
      version: null,
      license,
    });
  });

  it.each([
    ["no package.json", undefined],
    ["a package.json that is not JSON", "{"],
  ])("knows nothing with %s", (_what, text) => {
    expect(projectOf(text)).toEqual({
      name: null,
      version: null,
      license: null,
    });
  });
});
