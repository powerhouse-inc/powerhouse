import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  fileVersion,
  pathWithin,
  realPathThroughExistingParent,
} from "./real-paths.js";

const linkType = process.platform === "win32" ? "junction" : "dir";

let root: string;
beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "ph-real-paths-")));
  mkdirSync(join(root, "real"));
  symlinkSync(join(root, "real"), join(root, "alias"), linkType);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("realPathThroughExistingParent", () => {
  it("resolves a symlinked directory", () => {
    expect(realPathThroughExistingParent(join(root, "alias"))).toBe(
      join(root, "real"),
    );
  });

  it("keeps the missing tail under the real parent", () => {
    expect(
      realPathThroughExistingParent(join(root, "alias", "not", "yet.ts")),
    ).toBe(join(root, "real", "not", "yet.ts"));
  });

  it("follows a dangling symlink to where it points", () => {
    symlinkSync(
      join(root, "alias", "missing"),
      join(root, "real", "dangling"),
      linkType,
    );
    expect(
      realPathThroughExistingParent(join(root, "alias", "dangling", "a.ts")),
    ).toBe(join(root, "real", "missing", "a.ts"));
  });

  // An unprivileged Windows account cannot create this link.
  it.skipIf(process.platform === "win32")(
    "follows a relative dangling symlink from its own directory",
    () => {
      symlinkSync("../outside/x.ts", join(root, "real", "model.ts"));
      expect(
        realPathThroughExistingParent(join(root, "alias", "model.ts")),
      ).toBe(join(root, "outside", "x.ts"));
    },
  );

  it("throws on a symlink loop", () => {
    symlinkSync(join(root, "b"), join(root, "a"), linkType);
    symlinkSync(join(root, "a"), join(root, "b"), linkType);
    expect(() => realPathThroughExistingParent(join(root, "a"))).toThrow(
      /ELOOP/,
    );
  });
});

describe("pathWithin", () => {
  it.each([
    ["/p", "/p", ""],
    ["/p", "/p/src/a.ts", join("src", "a.ts")],
    ["/p", "/p/..a", "..a"],
    ["/p", "/p2/a.ts", null],
    ["/p", "/", null],
    ["/p/src", "/p", null],
  ])("%s holds %s: %s", (rootDir, path, expected) => {
    expect(pathWithin(rootDir, path)).toBe(expected);
  });
});

it("distinguishes adding, replacing and deleting a watched input", () => {
  const file = join(root, "model.ts");
  const pending = join(root, "save.ts");
  const files = [file, join(root, "unused.ts")];
  const before = fileVersion(files);
  writeFileSync(file, "one");
  const initial = fileVersion(files);
  expect(initial).not.toBe(before);
  expect(fileVersion(files)).toBe(initial);
  writeFileSync(pending, "two");
  renameSync(pending, file);
  expect(fileVersion(files)).not.toBe(initial);
  rmSync(file);
  expect(fileVersion(files)).toBe(before);
});
