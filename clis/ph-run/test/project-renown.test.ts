import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { RunnerContext } from "@powerhousedao/host-core";
import type { SwitchboardConfigInput } from "@powerhousedao/switchboard/config";
import type * as SwitchboardServer from "@powerhousedao/switchboard/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as connectRunner from "../src/runners/connect.js";
import * as switchboardRunner from "../src/runners/switchboard.js";

/**
 * A project's hosts follow the project's Renown (`auth.renown.url` of its
 * powerhouse.config.json): its switchboard checks credentials there, so the
 * OS user's `ph login` there operates it, and its Connect signs in there.
 * `RENOWN_URL` wins, and so does a Renown the host names itself. The
 * switchboard is stopped at its door: the test reads what it was given.
 */

const state = vi.hoisted(() => ({
  configs: [] as SwitchboardConfigInput[],
  NotStarted: class NotStarted extends Error {},
}));
const { NotStarted } = state;

vi.mock("@powerhousedao/switchboard/server", async (importOriginal) => {
  const actual = await importOriginal<typeof SwitchboardServer>();
  return {
    ...actual,
    startSwitchboard: (config: SwitchboardConfigInput) => {
      state.configs.push(config);
      return Promise.reject(new state.NotStarted("not started"));
    },
  };
});

const COMPANY = "https://renown.acme.example";
const OTHER = "https://renown.other.example";

let base: string;
/** A project tied to the company's Renown, as `ph init --renown` leaves it. */
let tied: string;
/** A project that names no Renown. */
let plain: string;
/** A project whose Connect names a Renown of its own, by hand. */
let edited: string;

function write(file: string, value: unknown) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value));
}

beforeAll(() => {
  base = mkdtempSync(path.join(tmpdir(), "ph-run-project-renown-"));
  tied = path.join(base, "tied");
  plain = path.join(base, "plain");
  write(path.join(tied, "powerhouse.config.json"), {
    auth: { admins: [], renown: { url: `${COMPANY}/` } },
    connect: { renown: { url: COMPANY } },
  });
  write(path.join(plain, "powerhouse.config.json"), {});
  edited = path.join(base, "edited");
  write(path.join(edited, "powerhouse.config.json"), {
    auth: { renown: { url: COMPANY } },
    connect: { renown: { url: OTHER } },
  });
  // A package's own config file, as Studio's switchboard names one.
  write(path.join(base, "own", "config.json"), {
    auth: { renown: { url: OTHER } },
  });
  write(path.join(base, "empty", "config.json"), {});
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true, maxRetries: 10 });
});

const ctx = (
  projectRoot: string,
  env: Record<string, string> = {},
): RunnerContext => ({ projectRoot, verb: "run", env });

/** The Renown the switchboard is given for `switchboard` in `projectRoot`. */
async function switchboardRenown(
  projectRoot: string,
  switchboard: SwitchboardConfigInput = {},
  env: Record<string, string> = {},
): Promise<string | undefined> {
  state.configs.length = 0;
  const host = switchboardRunner.hostSchema.parse({
    name: "switchboard",
    runner: { module: "@powerhousedao/ph-cli/runners/switchboard", port: 0 },
    config: {
      switchboard: { packages: { disableLocal: true }, ...switchboard },
    },
  });
  await expect(
    switchboardRunner.run(host, ctx(projectRoot, env)),
  ).rejects.toBeInstanceOf(NotStarted);
  return state.configs.at(0)?.auth?.renown?.url;
}

describe("a project's switchboard", () => {
  it("checks credentials at the project's Renown", async () => {
    expect(await switchboardRenown(tied)).toBe(COMPANY);
  });

  it("names none for a project that names none", async () => {
    expect(await switchboardRenown(plain)).toBeUndefined();
  });

  it("takes RENOWN_URL over the project's", async () => {
    expect(await switchboardRenown(tied, {}, { RENOWN_URL: OTHER })).toBe(
      OTHER,
    );
  });

  it("keeps a Renown its host names", async () => {
    expect(
      await switchboardRenown(tied, { auth: { renown: { url: OTHER } } }),
    ).toBe(OTHER);
  });

  it("keeps the Renown of the config file its host names, and follows the project past one that names none", async () => {
    // The server reads the file's auth.renown.url under the config.
    expect(
      await switchboardRenown(tied, {
        configFile: path.join(base, "own", "config.json"),
      }),
    ).toBeUndefined();
    // Studio's switchboard: its package's empty config file, the project's Renown.
    expect(
      await switchboardRenown(tied, {
        configFile: path.join(base, "empty", "config.json"),
      }),
    ).toBe(COMPANY);
  });
});

describe("a project's switchboard that signs its sync with the app key", () => {
  async function syncGiven(
    sync: SwitchboardConfigInput["sync"],
  ): Promise<SwitchboardConfigInput["sync"]> {
    state.configs.length = 0;
    const host = switchboardRunner.hostSchema.parse({
      name: "switchboard",
      runner: { module: "@powerhousedao/ph-cli/runners/switchboard", port: 0 },
      config: {
        switchboard: {
          packages: { disableLocal: true },
          ...(sync ? { sync } : {}),
        },
      },
    });
    await expect(switchboardRunner.run(host, ctx(tied))).rejects.toBeInstanceOf(
      NotStarted,
    );
    return state.configs.at(0)?.sync;
  }

  it("signs with the founding key of the project it runs in", async () => {
    expect(await syncGiven({ session: "data-folder" })).toEqual({
      session: "data-folder",
      projectDir: tied,
    });
  });

  it("keeps a project its host names, and adds none without the session", async () => {
    const other = path.join(base, "other");
    expect(
      await syncGiven({ session: "data-folder", projectDir: other }),
    ).toEqual({ session: "data-folder", projectDir: other });
    expect(await syncGiven(undefined)).toBeUndefined();
  });
});

describe("a project's Connect", () => {
  const connect = (host: Record<string, unknown> = {}) =>
    connectRunner.hostSchema.parse({
      name: "connect",
      runner: { module: "@powerhousedao/ph-cli/runners/connect" },
      ...host,
    });

  it("signs in at the project's Renown", () => {
    expect(connectRunner.callerOverride(connect(), ctx(tied))?.renown).toEqual({
      url: COMPANY,
    });
    // Beside what the host names of Renown, other than its URL.
    expect(
      connectRunner.callerOverride(
        connect({ config: { renown: { namespace: "vetra-studio" } } }),
        ctx(tied),
      )?.renown,
    ).toEqual({ namespace: "vetra-studio", url: COMPANY });
  });

  it("adds nothing for a project that names no Renown", () => {
    expect(connectRunner.callerOverride(connect(), ctx(plain))).toBeUndefined();
  });

  it("signs in at the Renown the project names for Connect, over its auth Renown", () => {
    expect(
      connectRunner.callerOverride(connect(), ctx(edited))?.renown?.url,
    ).toBe(OTHER);
    // The environment still wins over both.
    expect(
      connectRunner.callerOverride(
        connect(),
        ctx(edited, { RENOWN_URL: "https://renown.env.example" }),
      )?.renown?.url,
    ).toBe("https://renown.env.example");
  });

  it("takes RENOWN_URL over the project's", () => {
    expect(
      connectRunner.callerOverride(connect(), ctx(tied, { RENOWN_URL: OTHER }))
        ?.renown?.url,
    ).toBe(OTHER);
  });

  it("keeps a Renown its host names, in its config or its reactor block", () => {
    expect(
      connectRunner.callerOverride(
        connect({ config: { renown: { url: OTHER } } }),
        ctx(tied),
      )?.renown?.url,
    ).toBe(OTHER);
    expect(
      connectRunner.callerOverride(
        connect({ reactor: { renown: { url: OTHER } } }),
        ctx(tied),
      )?.renown?.url,
    ).toBe(OTHER);
  });
});
