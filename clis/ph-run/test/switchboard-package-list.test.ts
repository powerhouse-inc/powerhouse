import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { RunnerContext } from "@powerhousedao/host-core";
import type { SwitchboardConfigInput } from "@powerhousedao/switchboard/config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as switchboardRunner from "../src/runners/switchboard.js";
// Collect the real environment parser with this module, outside test and hook timeouts.
import "../src/services/switchboard.js";

/**
 * The package names in a package's switchboard `packages.list` (D5, C1 M2):
 * found from the package root, handed to the server by their real folders.
 * The server is stopped at its door: the test reads what it was given.
 */

const state = vi.hoisted(() => ({
  configs: [] as SwitchboardConfigInput[],
  NotStarted: class NotStarted extends Error {},
}));
const { NotStarted } = state;

vi.mock("@powerhousedao/switchboard/server", () => {
  return {
    initSwitchboardProcess: vi.fn(),
    startSwitchboard: (config: SwitchboardConfigInput) => {
      state.configs.push(config);
      return Promise.reject(new state.NotStarted("not started"));
    },
  };
});

function write(file: string, source: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, source);
}

const pkg = (dir: string, name: string) =>
  write(path.join(dir, "package.json"), JSON.stringify({ name }));

let base: string;
let project: string;
let tools: string;
let models: string;

beforeAll(() => {
  base = realpathSync(mkdtempSync(path.join(tmpdir(), "ph-sb-pkg-list-")));
  project = path.join(base, "lab");
  tools = path.join(base, "store", "tools");
  models = path.join(base, "store", "models");
  pkg(project, "lab");
  // @acme/tools has its dependencies to itself: one in its own folder, one
  // linked in from the store, as pnpm does. The project has neither.
  pkg(tools, "@acme/tools");
  pkg(path.join(tools, "node_modules", "plain-models"), "plain-models");
  pkg(models, "@acme/models");
  mkdirSync(path.join(tools, "node_modules", "@acme"), { recursive: true });
  symlinkSync(
    models,
    path.join(tools, "node_modules", "@acme", "models"),
    "junction",
  );
});

afterAll(() => {
  if (base) rmSync(base, { recursive: true, force: true, maxRetries: 10 });
});

const host = (list: string[], modelsOnly?: string[]) =>
  switchboardRunner.hostSchema.parse({
    name: "switchboard",
    runner: { module: "@powerhousedao/ph-cli/runners/switchboard", port: 0 },
    config: {
      switchboard: {
        packages: {
          disableLocal: true,
          list,
          ...(modelsOnly ? { modelsOnly } : {}),
        },
      },
    },
  });

/** The packages the server is given for `list` (and `modelsOnly`), from a package's host or not. */
async function packagesGiven(
  list: string[],
  hostPackage?: RunnerContext["hostPackage"],
  modelsOnly?: string[],
): Promise<SwitchboardConfigInput["packages"]> {
  state.configs.length = 0;
  await expect(
    switchboardRunner.run(host(list, modelsOnly), {
      projectRoot: project,
      ...(hostPackage ? { hostPackage } : {}),
      verb: "run",
      env: {},
    } satisfies RunnerContext),
  ).rejects.toBeInstanceOf(NotStarted);
  return state.configs.at(0)?.packages;
}

/** The list the server is given for `list`, from a package's host or not. */
async function listGiven(
  list: string[],
  hostPackage?: RunnerContext["hostPackage"],
): Promise<string[] | undefined> {
  return (await packagesGiven(list, hostPackage))?.list;
}

describe("a package switchboard's packages.list", () => {
  it("resolves each package name from the package root to its real folder; paths stay", async () => {
    const elsewhere = path.join(base, "elsewhere");
    expect(
      await listGiven([tools, "plain-models", "@acme/models", elsewhere], {
        name: "@acme/tools",
        root: tools,
      }),
    ).toEqual([
      tools,
      path.join(tools, "node_modules", "plain-models"),
      models,
      elsewhere,
    ]);
  });

  it("keeps a project host's names as written", async () => {
    expect(await listGiven(["plain-models", "@acme/models"])).toEqual([
      "plain-models",
      "@acme/models",
    ]);
  });

  it("refuses a name the package does not have installed, naming both", async () => {
    state.configs.length = 0;
    await expect(
      switchboardRunner.run(host(["@acme/nope"]), {
        projectRoot: project,
        hostPackage: { name: "@acme/tools", root: tools },
        verb: "run",
        env: {},
      } satisfies RunnerContext),
    ).rejects.toThrow(
      /@acme\/tools\/hosts\/switchboard\/host\.js: config\.switchboard\.packages\.list names "@acme\/nope", which is not installed in @acme\/tools/,
    );
    expect(state.configs).toEqual([]);
  });
});

describe("a package switchboard's packages.modelsOnly", () => {
  it("resolves each package name from the package root, as list does; paths stay", async () => {
    const elsewhere = path.join(base, "elsewhere");
    expect(
      await packagesGiven([tools], { name: "@acme/tools", root: tools }, [
        "@acme/models",
        "plain-models",
        elsewhere,
      ]),
    ).toMatchObject({
      list: [tools],
      modelsOnly: [
        models,
        path.join(tools, "node_modules", "plain-models"),
        elsewhere,
      ],
    });
  });

  it("maps a modelsOnly list with no list beside it", async () => {
    expect(
      await packagesGiven([], { name: "@acme/tools", root: tools }, [
        "@acme/models",
      ]),
    ).toMatchObject({ list: [], modelsOnly: [models] });
  });

  it("keeps a project host's names as written", async () => {
    expect(
      await packagesGiven(["plain-models"], undefined, ["@acme/models"]),
    ).toMatchObject({ list: ["plain-models"], modelsOnly: ["@acme/models"] });
  });

  it("refuses a name the package does not have installed, naming the key", async () => {
    state.configs.length = 0;
    await expect(
      switchboardRunner.run(host([], ["@acme/nope"]), {
        projectRoot: project,
        hostPackage: { name: "@acme/tools", root: tools },
        verb: "run",
        env: {},
      } satisfies RunnerContext),
    ).rejects.toThrow(
      /config\.switchboard\.packages\.modelsOnly names "@acme\/nope", which is not installed in @acme\/tools/,
    );
    expect(state.configs).toEqual([]);
  });
});

it("forwards explicit index approvals from this host only", async () => {
  state.configs.length = 0;
  const indexes = {
    routes: [
      { kind: "typed", plans: [["acme/invoice", 1, "byStatus"]] },
      { kind: "graphql", fields: [["billing", "BillingQueries.invoices"]] },
    ],
    limits: { pageSize: 25 },
  } as const;
  const member = host([]);
  const withIndexes = switchboardRunner.hostSchema.parse({
    ...member,
    config: { switchboard: { ...member.config?.switchboard, indexes } },
  });
  for (const value of [withIndexes, member]) {
    await expect(
      switchboardRunner.run(value, {
        projectRoot: project,
        verb: "run",
        env: {},
      }),
    ).rejects.toBeInstanceOf(NotStarted);
  }
  expect(state.configs.map((config) => config.indexes)).toEqual([
    indexes,
    undefined,
  ]);
});
