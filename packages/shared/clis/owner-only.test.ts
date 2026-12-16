import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createOwnerOnlyFile,
  fileAccessList,
  restrictFileToOwner,
  writeOwnerOnlyFile,
} from "./owner-only.js";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ph-owner-only-"));
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

function expectOwnerOnly(file: string) {
  if (process.platform === "win32") {
    expect(fileAccessList(file)).toHaveLength(1);
  } else {
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  }
}

describe("owner-only files", () => {
  it("writes and replaces a file only its user may read", () => {
    const file = path.join(dir, "secret.json");
    expect(writeOwnerOnlyFile(file, "one")).toBe(true);
    expect(writeOwnerOnlyFile(file, "two")).toBe(true);
    expect(fs.readFileSync(file, "utf8")).toBe("two");
    expectOwnerOnly(file);
    expect(fs.readdirSync(dir)).toEqual(["secret.json"]);
  });

  it.runIf(process.platform === "win32")(
    "removes explicit entries a new file was given, as on an elevated runner",
    () => {
      const file = path.join(dir, "key.json");
      fs.writeFileSync(file, "secret");
      const icacls = path.join(
        process.env.SystemRoot ?? "C:\\Windows",
        "System32",
        "icacls.exe",
      );
      // SYSTEM and Administrators, as a runner's default access list adds them.
      execFileSync(icacls, [file, "/grant", "*S-1-5-18:F", "*S-1-5-32-544:F"]);
      expect(fileAccessList(file).length).toBeGreaterThan(1);
      expect(restrictFileToOwner(file)).toBe(true);
      expectOwnerOnly(file);
    },
  );

  it("creates a file once: a second writer keeps the first one's text", () => {
    const file = path.join(dir, "key.json");
    expect(createOwnerOnlyFile(file, "first")).toEqual({
      created: true,
      restricted: true,
    });
    expect(createOwnerOnlyFile(file, "second").created).toBe(false);
    expect(fs.readFileSync(file, "utf8")).toBe("first");
    expectOwnerOnly(file);
    expect(fs.readdirSync(dir)).toEqual(["key.json"]);
  });

  it("leaves no draft when the text cannot be written", () => {
    const write = fs.writeFileSync.bind(fs);
    vi.spyOn(fs, "writeFileSync").mockImplementation(((
      target: fs.PathOrFileDescriptor,
      ...rest: unknown[]
    ) => {
      // The draft is written through its handle; a disk that is full.
      if (typeof target === "number") {
        throw new Error("ENOSPC: no space left on device");
      }
      return (write as (...args: unknown[]) => void)(target, ...rest);
    }) as typeof fs.writeFileSync);
    const file = path.join(dir, "key.json");
    expect(() => writeOwnerOnlyFile(file, "secret")).toThrow(/ENOSPC/);
    expect(fs.readdirSync(dir)).toEqual([]);
    expect(() => createOwnerOnlyFile(file, "secret")).toThrow(/ENOSPC/);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it.runIf(process.platform === "win32")(
    "creates the draft in a folder only the user may open, then removes the folder",
    () => {
      const opened: { draft: string; access: string[] }[] = [];
      const open = fs.openSync.bind(fs) as (
        target: fs.PathLike,
        flags?: fs.OpenMode,
        mode?: fs.Mode,
      ) => number;
      vi.spyOn(fs, "openSync").mockImplementation(((
        target: fs.PathLike,
        flags?: fs.OpenMode,
        mode?: fs.Mode,
      ) => {
        const fd = open(target, flags, mode);
        // Who may open the draft the moment it exists, before icacls runs on it.
        if (flags === "wx") {
          opened.push({
            draft: String(target),
            access: fileAccessList(String(target)),
          });
        }
        return fd;
      }) as typeof fs.openSync);
      const file = path.join(dir, "secret.json");
      const other = path.join(dir, "other.json");
      expect(writeOwnerOnlyFile(file, "one")).toBe(true);
      expect(createOwnerOnlyFile(other, "two")).toEqual({
        created: true,
        restricted: true,
      });
      expect(opened.map((o) => path.dirname(o.draft))).toEqual([
        `${file}.${process.pid}.d`,
        `${other}.${process.pid}.d`,
      ]);
      for (const { access } of opened) {
        expect(access).toHaveLength(1);
        expect(access[0]).toMatch(/:\(I\)\(F\)$/);
      }
      expect(fs.readdirSync(dir).sort()).toEqual(["other.json", "secret.json"]);
      expect(fs.readFileSync(file, "utf8")).toBe("one");
      expect(fs.readFileSync(other, "utf8")).toBe("two");
      expectOwnerOnly(file);
      expectOwnerOnly(other);
    },
  );
});
