import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import type * as FileSystem from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hash, readPackage } from "../src/services/migrate-indexes/files.js";
import {
  commitMigration,
  MigrationConflict,
  recoverMigration,
} from "../src/services/migrate-indexes/transaction.js";
import { snapshot, writeProject } from "./migrate-subgraphs-project.js";

const { beforeRename } = vi.hoisted(() => ({
  beforeRename: vi.fn<(to: string) => void>(),
}));
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof FileSystem>();
  return {
    ...fs,
    renameSync(from: string, to: string) {
      beforeRename(to);
      fs.renameSync(from, to);
    },
  };
});

const digest = hash("reviewed changes");
const first = {
  path: "subgraphs/old/index.ts",
  before: "old\n",
  after: "new\n",
};
const created = {
  path: "indexes/moved/index.ts",
  before: null,
  after: "export const plan = 1;\n",
};
const last = {
  path: "subgraphs/index.ts",
  before: "entry\n",
  after: "updated\n",
};
const edits = [first, created, last];
const transaction = ".ph-index-migration";
let root: string;
beforeEach(() => {
  beforeRename.mockReset();
  root = writeProject({
    [first.path]: first.before,
    [last.path]: last.before,
    "migration/parity.json": "{}",
  });
  chmodSync(join(root, first.path), 0o640);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function pending(pid: number) {
  mkdirSync(join(root, transaction));
  const journal = {
    formatVersion: 1,
    planDigest: digest,
    pid,
    edits: edits.map((edit) => ({ ...edit, mode: 0o640 })),
    directories: ["indexes", "indexes/moved"],
  };
  writeFileSync(join(root, transaction, "pending"), JSON.stringify(journal));
  writeFileSync(join(root, first.path), first.after);
  mkdirSync(join(root, "indexes/moved"), { recursive: true });
  writeFileSync(join(root, created.path), created.after);
}

describe("recoverable package migration", () => {
  it("restores earlier files, modes and created directories after an actual partial installation", () => {
    const before = snapshot(root);
    beforeRename.mockImplementation((to) => {
      if (to !== join(root, last.path)) return;
      expect(readFileSync(join(root, first.path), "utf8")).toBe(first.after);
      expect(readFileSync(join(root, created.path), "utf8")).toBe(
        created.after,
      );
      throw new Error("interrupted write");
    });
    expect(() =>
      commitMigration(root, readPackage(root), edits, digest),
    ).toThrow("interrupted write");
    expect(snapshot(root)).toStrictEqual(before);
    expect(existsSync(join(root, "indexes"))).toBe(false);
    expect(existsSync(join(root, transaction))).toBe(false);
    if (process.platform !== "win32")
      expect(statSync(join(root, first.path)).mode & 0o777).toBe(0o640);
  });

  it("refuses drift anywhere in the reviewed package before the first replacement", () => {
    const files = readPackage(root);
    writeFileSync(join(root, "migration/parity.json"), '{"changed":true}');
    const before = snapshot(root);
    expect(() => commitMigration(root, files, edits, digest)).toThrow(
      MigrationConflict,
    );
    expect(beforeRename).not.toHaveBeenCalled();
    expect(snapshot(root)).toStrictEqual(before);
  });

  it("keeps an outside edit made during apply while undoing this migration's own writes", () => {
    beforeRename.mockImplementationOnce(() => {
      writeFileSync(join(root, last.path), "outside edit\n");
    });
    expect(() =>
      commitMigration(root, readPackage(root), edits, digest),
    ).toThrow(MigrationConflict);
    expect(readFileSync(join(root, last.path), "utf8")).toBe("outside edit\n");
    expect(readFileSync(join(root, first.path), "utf8")).toBe(first.before);
    expect(existsSync(join(root, "indexes"))).toBe(false);
    expect(existsSync(join(root, transaction))).toBe(false);
  });

  it("verifies the complete result before marking the unit committed", () => {
    const files = readPackage(root);
    beforeRename.mockImplementation((to) => {
      if (to === join(root, last.path))
        writeFileSync(join(root, "migration/parity.json"), "changed");
    });
    expect(() => commitMigration(root, files, edits, digest)).toThrow(
      MigrationConflict,
    );
    expect(readFileSync(join(root, first.path), "utf8")).toEqual(first.before);
    expect(readFileSync(join(root, last.path), "utf8")).toEqual(last.before);
    expect(existsSync(join(root, "indexes"))).toBe(false);
    expect(readFileSync(join(root, "migration/parity.json"), "utf8")).toEqual(
      "changed",
    );
  });

  it("never recovers over a live writer", () => {
    pending(process.pid);
    const before = snapshot(root);
    expect(() =>
      recoverMigration(root, { dryRun: false, json: true, expectPlan: digest }),
    ).toThrow("running");
    expect(snapshot(root)).toStrictEqual(before);
  });

  it("requires a matching digest for interrupted managed recovery, and dry runs never recover", () => {
    const before = snapshot(root);
    pending(2_147_483_647);
    const partial = snapshot(root);
    expect(() => recoverMigration(root, { dryRun: true })).toThrow("dry run");
    expect(() =>
      recoverMigration(root, {
        dryRun: false,
        json: true,
        expectPlan: hash("other"),
      }),
    ).toThrow("--expect-plan");
    expect(snapshot(root)).toStrictEqual(partial);
    recoverMigration(root, { dryRun: false, json: true, expectPlan: digest });
    expect(snapshot(root)).toStrictEqual(before);
    expect(existsSync(join(root, "indexes"))).toBe(false);
  });

  it("recognizes a finished commit even if cleanup was interrupted", () => {
    pending(2_147_483_647);
    writeFileSync(join(root, last.path), last.after);
    renameSync(
      join(root, transaction, "pending"),
      join(root, transaction, "committed"),
    );
    const expected = snapshot(root);
    delete expected[transaction + "/committed"];
    recoverMigration(root, { dryRun: false, json: true, expectPlan: digest });
    expect(snapshot(root)).toStrictEqual(expected);
    expect(existsSync(join(root, transaction))).toBe(false);
  });

  it.each([
    "subgraphs/../package.json",
    "package.json",
    ".ph-index-migration/pending",
    "node_modules/example/index.ts",
    "subgraphs/../../outside.ts",
  ])(
    "preserves files if the journal requests an invalid recovery path %s",
    (path) => {
      pending(2_147_483_647);
      const file = join(root, transaction, "pending");
      writeFileSync(file, readFileSync(file, "utf8").replace(first.path, path));
      const before = snapshot(root);
      expect(() =>
        recoverMigration(root, {
          dryRun: false,
          json: true,
          expectPlan: digest,
        }),
      ).toThrow("Invalid migration journal");
      expect(snapshot(root)).toStrictEqual(before);
    },
  );

  it("rolls back if a linked entry appears after the input check", () => {
    beforeRename.mockImplementationOnce(() => {
      symlinkSync(
        join(root, "migration"),
        join(root, "subgraphs/new"),
        "junction",
      );
    });
    expect(() =>
      commitMigration(root, readPackage(root), edits, digest),
    ).toThrow("symbolic link");
    expect(readFileSync(join(root, first.path), "utf8")).toBe(first.before);
    expect(readFileSync(join(root, last.path), "utf8")).toBe(last.before);
    expect(existsSync(join(root, created.path))).toBe(false);
    expect(existsSync(join(root, "subgraphs/new/parity.json"))).toBe(true);
    expect(existsSync(join(root, transaction))).toBe(false);
  });

  it("preserves conflicting work and the journal, while recovering other files", () => {
    pending(2_147_483_647);
    writeFileSync(join(root, first.path), "new work\n");
    expect(() =>
      recoverMigration(root, { dryRun: false, json: true, expectPlan: digest }),
    ).toThrow(first.path);
    expect(readFileSync(join(root, first.path), "utf8")).toBe("new work\n");
    expect(existsSync(join(root, created.path))).toBe(false);
    expect(existsSync(join(root, transaction, "pending"))).toBe(true);
  });

  it("does not write through symlinked source directories", () => {
    symlinkSync(join(root, "migration"), join(root, "indexes"), "junction");
    const before = snapshot(root);
    expect(() =>
      commitMigration(root, readPackage(root), edits, digest),
    ).toThrow("symbolic link");
    expect(snapshot(root)).toStrictEqual(before);
  });
});
