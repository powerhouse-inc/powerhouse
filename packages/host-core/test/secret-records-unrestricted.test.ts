// The records that hold a secret (a host's run record with its control token
// or sign-in secret, the supervisor's with its control token) on a medium
// where no file can be made the user's alone (exFAT, a share, Windows without
// its tools): nothing is written, and the host says why.
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as OwnerOnly from "../src/owner-only.js";
import {
  readRunRecord,
  writeRunRecord,
  type RunRecord,
} from "../src/run-record.js";
import {
  startSupervisor,
  SUPERVISOR_HOME_ENV,
  supervisorLockPath,
  supervisorRecordPath,
} from "../src/supervisor.js";

const asked = vi.hoisted(() => [] as unknown[]);

vi.mock("../src/owner-only.js", async (importOriginal) => {
  const real = await importOriginal<typeof OwnerOnly>();
  return {
    ...real,
    // Restricting fails here.
    writeOwnerOnlyFile: (
      file: string,
      text: string,
      o?: { onlyIfRestricted?: boolean },
    ) => {
      asked.push(o);
      if (o?.onlyIfRestricted) throw new real.NotOwnerOnlyError(file);
      return real.writeOwnerOnlyFile(file, text, o);
    },
  };
});

const temporary: string[] = [];
afterEach(() => {
  asked.length = 0;
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  temporary.push(dir);
  return dir;
}

const record = (over: Partial<RunRecord> = {}): RunRecord => ({
  version: 2,
  host: "dev",
  projectName: "lab",
  kind: "compound",
  verb: "dev",
  pid: process.pid,
  startedAt: "2026-11-27T00:00:00.000Z",
  members: {},
  ...over,
});

describe("records that hold a secret, where no file can be restricted", () => {
  it("writes no run record with a control token or sign-in secret, and says why", () => {
    const project = tempDir("ph-secret-record-");
    for (const extra of [
      { control: { endpoint: "pipe", token: "secret" } },
      { signIn: { secret: "secret" } },
    ]) {
      expect(() => writeRunRecord(project, record({ extra }))).toThrow(
        /dev\.json holds this host's control token or sign-in secret, and could not be limited to your user here .*nothing was written and the host does not start/,
      );
      expect(existsSync(path.join(project, ".ph", "run", "dev.json"))).toBe(
        false,
      );
    }
    expect(asked).toEqual([
      { onlyIfRestricted: true },
      { onlyIfRestricted: true },
    ]);

    // A record with no secret is written as before.
    writeRunRecord(project, record());
    expect(readRunRecord(project, "dev")).toMatchObject({ host: "dev" });
  });

  it("starts no supervisor whose record cannot be restricted, and leaves no lock", async () => {
    const env = { [SUPERVISOR_HOME_ENV]: tempDir("ph-supervisor-home-") };
    await expect(
      startSupervisor({ env, version: "0.0.0-test" }),
    ).rejects.toThrow(
      /holds the supervisor's control token, and could not be limited to your user here .*the supervisor does not start/,
    );
    expect(asked).toEqual([{ onlyIfRestricted: true }]);
    expect(existsSync(supervisorRecordPath(env))).toBe(false);
    expect(existsSync(supervisorLockPath(env))).toBe(false);
  });
});
