import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const destroy = vi.fn(() => Promise.resolve());

vi.mock("dotenv", () => ({ default: { config: vi.fn() } }));
vi.mock("@powerhousedao/shared/clis/project-env", () => ({
  isDotenvDisabled: () => true,
}));
vi.mock("@powerhousedao/shared/clis/deprecations", () => ({
  DEPRECATIONS_REMOVED_IN: "6.4.0",
  presentConfigKeys: () => [],
}));
vi.mock("pg", () => ({
  Pool: vi.fn(function () {
    return {};
  }),
}));
vi.mock("kysely", () => ({
  Kysely: vi.fn(function () {
    return { destroy };
  }),
  PostgresDialect: vi.fn(),
}));
vi.mock("@powerhousedao/config/node", () => ({ getConfig: () => ({}) }));
vi.mock("@powerhousedao/reactor", () => ({
  REACTOR_SCHEMA: "reactor",
  runMigrations: vi.fn(() =>
    Promise.resolve({ success: true, migrationsExecuted: ["001_init"] }),
  ),
  getMigrationStatus: vi.fn(() =>
    Promise.resolve([{ name: "001_init", executedAt: new Date(0) }]),
  ),
}));
vi.mock("@powerhousedao/reactor-drive", () => ({
  runReactorDriveMigrations: vi.fn(() =>
    Promise.resolve({ success: true, migrationsExecuted: [] }),
  ),
  getReactorDriveMigrationStatus: vi.fn(() => Promise.resolve([])),
}));

const PASSWORD = "s3cr3t-P@ss";
const URL = `postgresql://tenant_user:${encodeURIComponent(PASSWORD)}@db.internal:5432/tenant_db`;

// The switchboard image's entrypoint runs this script on every boot, so
// anything it prints lands in container stdout and the log store.
describe("the switchboard's migrate script output", () => {
  let printed: string[];
  const argv = process.argv;

  beforeEach(() => {
    vi.resetModules();
    destroy.mockClear();
    printed = [];
    const capture = (...args: unknown[]) => {
      printed.push(args.map(String).join(" "));
    };
    vi.spyOn(console, "log").mockImplementation(capture);
    vi.spyOn(console, "error").mockImplementation(capture);
    vi.stubEnv("PH_SWITCHBOARD_DATABASE_URL", URL);
  });

  afterEach(() => {
    process.argv = argv;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([["migrate"], ["status"]])(
    "never prints the database URL or password (%s)",
    async (command) => {
      process.argv = [
        argv[0],
        "migrate.mts",
        ...(command === "status" ? ["status"] : []),
      ];

      await import("../src/migrate.mjs");
      await vi.waitFor(() => expect(destroy).toHaveBeenCalled());

      const out = printed.join("\n");
      expect(out).not.toContain(URL);
      expect(out).not.toContain(PASSWORD);
      expect(out).not.toContain(encodeURIComponent(PASSWORD));
      expect(out).not.toContain("db.internal");
    },
  );
});
