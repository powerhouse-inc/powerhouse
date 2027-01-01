import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  mergeSwitchboardConfig,
  switchboardConfigLayerSchema,
  switchboardConfigSchema,
  type SwitchboardConfigInput,
} from "../src/config/schema.js";

describe("switchboardConfigSchema", () => {
  it("fills every default from an empty layer", () => {
    const config = switchboardConfigSchema.parse({});
    expect(config.logLevel).toBe("info");
    expect(config.server).toEqual({
      port: 4001,
      strictPort: false,
      basePath: "/",
      gatewayAdapter: "apollo",
      dev: false,
    });
    expect(config.storage).toEqual({
      reactor: {},
      readModel: {},
      inMemory: false,
      pglite: { fsync: true, workers: true, vacuumFull: { mode: "off" } },
      migratePglite: false,
    });
    expect(config.protocol).toEqual({
      featureFlags: {
        documentDecisions: false,
        authEnforcement: false,
        authGroups: false,
        authConditions: false,
      },
      createSignaturePolicy: "v2-required",
      unsupportedStoredDocuments: "refuse",
      legacyProcessorIds: true,
      catchUpPriority: "dynamic",
      processorTiming: "basic",
      processorTimingWindowMs: 60_000,
      processorSlowBatchMs: 1_000,
      processorTimingLogMs: 0,
    });
    expect(config.telemetry).toEqual({
      memory: {
        enabled: false,
        intervalMs: 30_000,
        outputs: ["memory", "file"],
        file: { maxMb: 10, keep: 5 },
        ringSize: 720,
        consoleIntervalMs: 300_000,
        workers: true,
        windowMin: 30,
      },
    });
    expect(config.workers).toEqual({
      executor: { count: 0, poolSize: 2, acquireTimeoutMs: 5000 },
      hostPoolSize: 16,
      projection: { enabled: false, poolSize: 8 },
    });
    expect(config.inspection).toEqual({ enabled: true, admin: false });
    expect(config.features).toEqual({
      documentModelSubgraphs: true,
      privacy: { enabled: false },
    });
    expect(config.attachments).toEqual({ storage: { kind: "filesystem" } });
    expect(config.auth.documentPermissions).toEqual({ enabled: false });
    expect(config.auth.access).toEqual({ mode: "open" });
  });

  it("refuses ACCESS=members like any other unknown value", () => {
    expect(() =>
      switchboardConfigSchema.parse({ auth: { access: { mode: "members" } } }),
    ).toThrow(
      "ACCESS=members is not supported: use ACCESS=open (the default) or ACCESS=licensed",
    );
  });

  it("refuses an unknown ACCESS by name", () => {
    expect(() =>
      switchboardConfigSchema.parse({ auth: { access: { mode: "everyone" } } }),
    ).toThrow("ACCESS=everyone is not supported");
  });

  it("keeps the defaults beside a nested value a layer sets", () => {
    const layer: SwitchboardConfigInput = {
      workers: { executor: { count: "auto" } },
      storage: { pglite: { vacuumFull: { mode: "quiet" } } },
    };
    const config = switchboardConfigSchema.parse(layer);
    expect(config.workers.executor).toEqual({
      count: "auto",
      poolSize: 2,
      acquireTimeoutMs: 5000,
    });
    expect(config.workers.hostPoolSize).toBe(16);
    expect(config.storage.pglite).toEqual({
      fsync: true,
      workers: true,
      vacuumFull: { mode: "quiet" },
    });
  });

  it("leaves undoV3 to the reactor unless a layer sets it", () => {
    expect(
      switchboardConfigSchema.parse({}).protocol.featureFlags,
    ).not.toHaveProperty("undoV3");
    expect(
      switchboardConfigSchema.parse({
        protocol: { featureFlags: { undoV3: false } },
      }).protocol.featureFlags.undoV3,
    ).toBe(false);
  });

  it.each<[string, SwitchboardConfigInput]>([
    ["a port out of range", { server: { port: 70000 } }],
    ["a fractional worker count", { workers: { executor: { count: 1.5 } } }],
    ["a host pool of 0", { workers: { hostPoolSize: 0 } }],
    ["a catch-up level above 7", { protocol: { catchUpPriority: 8 } }],
    [
      "an unknown timing level",
      { protocol: { processorTiming: "full" as never } },
    ],
    [
      "a sampling interval under a second",
      { telemetry: { memory: { intervalMs: 10 } } },
    ],
    [
      "an unknown memory output",
      { telemetry: { memory: { outputs: ["otel" as never] } } },
    ],
    [
      "an unknown signature policy",
      { protocol: { createSignaturePolicy: "v3" as "legacy" } },
    ],
    ["a PG major it does not ship", { storage: { forcePgVersion: 15 as 16 } }],
    [
      "a models-only package that is not a list",
      { packages: { modelsOnly: "@powerhousedao/vetra" as never } },
    ],
    [
      "a sync session that is not the data folder's",
      { sync: { session: "instance" as never } },
    ],
    ["an empty sync project dir", { sync: { projectDir: "" } }],
  ])("refuses %s", (_name, layer) => {
    expect(switchboardConfigSchema.safeParse(layer).success).toBe(false);
  });

  it("loads no package for its models only unless packages.modelsOnly names it", () => {
    expect(switchboardConfigSchema.parse({}).packages.modelsOnly).toEqual([]);
    expect(
      switchboardConfigSchema.parse({
        packages: {
          list: ["@acme/app"],
          modelsOnly: ["@powerhousedao/vetra", "/pkgs/models"],
        },
      }).packages,
    ).toMatchObject({
      list: ["@acme/app"],
      modelsOnly: ["@powerhousedao/vetra", "/pkgs/models"],
    });
  });

  it("signs outgoing sync with the app key only when sync.session names it", () => {
    expect(switchboardConfigSchema.parse({}).sync).toEqual({});
    expect(
      switchboardConfigSchema.parse({
        sync: { session: "data-folder", projectDir: "/work/app" },
      }).sync,
    ).toEqual({ session: "data-folder", projectDir: "/work/app" });
    const refused = switchboardConfigSchema.safeParse({
      sync: { session: "instance" },
    });
    expect(refused.error?.issues[0]?.message).toBe(
      'sync.session (PH_SWITCHBOARD_SYNC_SESSION) "instance" is not supported: use data-folder, or leave it unset',
    );
  });
});

describe("the config modules", () => {
  // The env mapping loads reactor-api from source: about 8 s on Windows
  // when no other test file has transformed it yet.
  it("load without the server", { timeout: 60_000 }, async () => {
    vi.doMock("../src/server.mjs", () => {
      throw new Error("the server was loaded");
    });
    await expect(import("../src/config/from-env.js")).resolves.toBeDefined();
    vi.doUnmock("../src/server.mjs");
  });
});

describe("switchboardConfigLayerSchema", () => {
  const layer = switchboardConfigLayerSchema(["server.port", "drive"]);

  it("keeps a layer as written, without defaults", () => {
    expect(layer.parse({})).toEqual({});
    expect(layer.parse({ auth: { enabled: true } })).toEqual({
      auth: { enabled: true },
    });
  });

  it("validates values and refuses unknown or omitted keys", () => {
    expect(
      layer.safeParse({ workers: { executor: { count: "auto" } } }),
    ).toMatchObject({ success: true });
    expect(
      layer.safeParse({ workers: { executor: { count: -1 } } }).success,
    ).toBe(false);
    expect(layer.safeParse({ auth: { enabeld: true } }).success).toBe(false);
    expect(layer.safeParse({ server: { port: 1 } }).success).toBe(false);
    expect(layer.safeParse({ drive: {} }).success).toBe(false);
    expect(layer.safeParse({ server: { basePath: "/x" } }).success).toBe(true);
  });

  it("takes the identity's Renown user file next to its keypair", () => {
    const identity = {
      keypairPath: "/id/.keypair.json",
      storagePath: "/id/.renown.json",
    };
    expect(layer.parse({ identity })).toEqual({ identity });
    expect(switchboardConfigSchema.parse({ identity }).identity).toEqual(
      identity,
    );
    expect(layer.safeParse({ identity: { storagePath: 1 } }).success).toBe(
      false,
    );
  });

  it("emits a JSON Schema once the map key is omitted", () => {
    const schema = z.toJSONSchema(
      switchboardConfigLayerSchema(["processorConfig"]),
      { io: "input" },
    );
    expect(schema).toMatchObject({ additionalProperties: false });
  });
});

describe("host index approvals", () => {
  const indexes = {
    routes: [
      { kind: "typed", plans: [["acme/invoice", 1, "byBalance"]] },
      { kind: "workflow", plans: [["@acme/billing", "byCountry"]] },
      { kind: "graphql", fields: [["billing", "BillingQueries.invoices"]] },
    ],
    audiences: { finance: { policy: "billing", version: 1 } },
    limits: { pageSize: 10, fields: 2, timeoutMs: 500 },
  } as const;

  it("preserves host approvals without creating defaults or merging old approvals", () => {
    expect(switchboardConfigSchema.parse({}).indexes).toBeUndefined();
    const layer = switchboardConfigLayerSchema().parse({ indexes });
    expect(switchboardConfigSchema.parse(layer).indexes).toEqual(indexes);
    expect(
      mergeSwitchboardConfig(layer, { indexes: { routes: [] } }).indexes,
    ).toEqual({ routes: [] });
  });

  it.each([
    { routes: [{ kind: "other", plans: [] }] },
    { routes: [{ kind: "typed", plans: [["acme/invoice", 0, "byBalance"]] }] },
    { routes: [{ kind: "graphql", fields: [["billing"]] }] },
    { routes: [{ kind: "graphql", fields: [], plans: [] }] },
    { audiences: { finance: { policy: "billing" } } },
    { audiences: { finance: { policy: "billing", version: 0 } } },
    { limits: { timeoutMs: 0 } },
    { admit: () => true },
    { authorize: () => true },
  ])("rejects malformed or executable approvals in host files %o", (value) => {
    expect(
      switchboardConfigLayerSchema().safeParse({ indexes: value }).success,
    ).toBe(false);
    expect(switchboardConfigSchema.safeParse({ indexes: value }).success).toBe(
      false,
    );
  });
});
