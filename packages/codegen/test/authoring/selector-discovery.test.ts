import type * as childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { prepareLiveIndexSelectorSources } from "../../src/codegen/index-selectors/build.js";
import { discoveryInputs } from "../../src/codegen/index-selectors/discovery-inputs.js";

let child: EventEmitter;
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof childProcess>()),
  fork: () => child,
}));

let root: string;
beforeEach(() => {
  child = new EventEmitter();
  root = mkdtempSync(join(tmpdir(), "ph-selector-discovery-"));
  mkdirSync(join(root, "document-models"));
  writeFileSync(join(root, "document-models/index.ts"), "export {};");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it.each([
  '{"compilerOptions":{"paths":',
  '{"compilerOptions":{"paths":{"lib":null}}}',
  '{"compilerOptions":{"paths":{"lib":[false]}}}',
])("keeps watching a malformed tsconfig until repair (%s)", (config) => {
  const file = join(root, "tsconfig.json");
  const model = join(root, "document-models/index.ts");
  const text = 'import "lib";';
  writeFileSync(model, text);
  writeFileSync(file, config);
  const before = discoveryInputs(root);
  expect(before.configs.has(file)).toBe(true);
  before.source(model);
  writeFileSync(file, '{"compilerOptions":{"paths":{"lib":["./lib"]}}}');
  const after = discoveryInputs(root);
  expect(after.configs.has(file)).toBe(true);
  expect(after.files.get(file)).not.toEqual(before.files.get(file));
  after.source(model);
});

it("observes the actual installed base config even when its first read fails", () => {
  const pkg = join(root, "node_modules/@acme/config");
  mkdirSync(pkg, { recursive: true });
  writeFileSync(
    join(pkg, "package.json"),
    '{"name":"@acme/config","version":"1.0.0"}',
  );
  writeFileSync(
    join(root, "tsconfig.json"),
    '{"extends":"@acme/config/base.json"}',
  );
  const file = join(pkg, "base.json");
  writeFileSync(file, '{"compilerOptions":{"paths":');
  const before = discoveryInputs(root);
  expect(before.configs.has(file)).toBe(true);
  expect(before.files.has(join(pkg, "index.ts"))).toBe(false);
  writeFileSync(file, '{"compilerOptions":{"paths":{"lib":["./src"]}}}');
  const after = discoveryInputs(root);
  expect(after.configs.has(file)).toBe(true);
  expect(after.configs.has(join(pkg, "base.json.json"))).toBe(false);
  expect(after.files.get(file)).not.toEqual(before.files.get(file));
});

it("tracks missing model and inherited config files without watching unrelated package manifests", () => {
  writeFileSync(
    join(root, "tsconfig.json"),
    JSON.stringify({ extends: ["./configs/base", "@studio/missing-config"] }),
  );
  writeFileSync(
    join(root, "document-models/index.ts"),
    [
      'import * as bill from "../models/bill/index.js";',
      'import * as pkg from "../node_modules/pkg/index.js";',
      'export * from "../../outside/index.js";',
    ].join("\n"),
  );
  const send = process.send
    ? vi.spyOn(process, "send").mockReturnValue(true)
    : undefined;
  try {
    const { files, configs } = discoveryInputs(root);
    expect(configs.has(join(root, "configs/base"))).toBe(true);
    expect(configs.has(join(root, "configs/base.json"))).toBe(true);
    expect(files.has(join(root, "package.json"))).toBe(false);
    expect(files.has(join(root, "node_modules/unrelated/package.json"))).toBe(
      false,
    );
    const installed = join(root, "node_modules/@studio/missing-config");
    expect(configs.has(join(installed, "package.json"))).toBe(true);
    expect(files.get(join(installed, "tsconfig.json"))).toBe("");
    expect(files.get(join(root, "models/bill/index.ts"))).toBe("");
    expect(files.get(join(root, "models/bill/index.js"))).toBe("");
    expect(files.has(join(root, "node_modules/pkg/index.ts"))).toBe(false);
    expect(files.has(join(root, "../outside/index.ts"))).toBe(false);
  } finally {
    send?.mockRestore();
  }
});

it("waits for the child to release its project directory before returning a reply", async () => {
  const pending = prepareLiveIndexSelectorSources(root);
  child.emit("message", { selectors: [], files: [] });
  expect(await Promise.race([pending, setImmediate("waiting")])).toBe(
    "waiting",
  );
  child.emit("close", 0, null);
  await expect(pending).resolves.toMatchObject({ files: new Map() });
});

it("waits for close even when abort reports an error first", async () => {
  const failure = new Error("Discovery aborted");
  const pending = prepareLiveIndexSelectorSources(root).catch(
    (error: unknown) => error,
  );
  child.emit("error", failure);
  expect(await Promise.race([pending, setImmediate("waiting")])).toBe(
    "waiting",
  );
  child.emit("close", null, "SIGKILL");
  expect(await pending).toBe(failure);
});

it("retains first reads on early exit and rejects the failed discovery", async () => {
  const seen = vi.fn();
  const pending = prepareLiveIndexSelectorSources(root, undefined, seen);
  child.emit("message", { input: ["/first.ts", "v1"] });
  child.emit("message", { input: 42 });
  child.emit("message", { input: ["/helper.ts", "v2"] });
  expect(seen).not.toHaveBeenCalled();
  child.emit("close", 2, null);
  await expect(pending).rejects.toThrow(/exited/);
  expect(seen.mock.calls).toEqual([
    ["/first.ts", "v1"],
    ["/helper.ts", "v2"],
  ]);
});

it("rejects a reply from a child that subsequently fails", async () => {
  const pending = prepareLiveIndexSelectorSources(root);
  child.emit("message", { selectors: [], files: [] });
  child.emit("close", 1, null);
  await expect(pending).rejects.toThrow(/exited/);
});

it("reports a timeout even if a reply arrived before the child stalled", async () => {
  const pending = prepareLiveIndexSelectorSources(root);
  child.emit("message", { selectors: [], files: [] });
  child.emit("close", null, "SIGKILL");
  await expect(pending).rejects.toThrow(/timed out/);
});
