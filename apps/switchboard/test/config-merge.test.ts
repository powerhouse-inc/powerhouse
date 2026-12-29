import type { ILogger } from "document-model";
import { describe, expect, it } from "vitest";
import { binSwitchboardConfig } from "../src/config/bin.js";
import { switchboardConfigFromEnv } from "../src/config/from-env.js";
import {
  callerOverEnv,
  mergeSwitchboardConfig,
  switchboardConfigSchema,
  type SwitchboardConfig,
  type SwitchboardConfigInput,
} from "../src/config/schema.js";

type Env = Record<string, string | undefined>;

const silent = { warn: () => undefined } as unknown as ILogger;

function resolved(
  env: Env,
  caller: SwitchboardConfigInput,
  declaredComposition = false,
): SwitchboardConfig {
  return switchboardConfigSchema.parse(
    callerOverEnv(switchboardConfigFromEnv(env, { logger: silent }), caller, {
      declaredComposition,
    }),
  );
}

/** As `resolved`, for a caller that boots a declared plugin composition. */
function declared(env: Env, caller: SwitchboardConfigInput): SwitchboardConfig {
  return resolved(env, caller, true);
}

describe("mergeSwitchboardConfig", () => {
  it("lets a later layer win per key and keeps the rest", () => {
    expect(
      mergeSwitchboardConfig(
        { server: { port: 1, basePath: "/a" }, logLevel: "debug" },
        { server: { port: 2 } },
        { server: { port: undefined } },
      ),
    ).toEqual({ server: { port: 2, basePath: "/a" }, logLevel: "debug" });
  });

  it("replaces arrays, maps and the attachment storage whole", () => {
    const s3 = {
      kind: "s3" as const,
      s3: {
        endpoint: "e",
        region: "r",
        bucket: "b",
        accessKeyId: "a",
        secretAccessKey: "s",
        prefix: "p",
        forcePathStyle: false,
        uploadTtlSeconds: 1,
        downloadTtlSeconds: 1,
      },
    };
    const processorConfig = new Map([["b", 2]]);
    expect(
      mergeSwitchboardConfig(
        {
          auth: { admins: ["0xa", "0xb"] },
          attachments: { storage: s3 },
          processorConfig: new Map([["a", 1]]),
        },
        {
          auth: { admins: ["0xc"] },
          attachments: { storage: { kind: "filesystem" } },
          processorConfig,
        },
      ),
    ).toEqual({
      auth: { admins: ["0xc"] },
      attachments: { storage: { kind: "filesystem" } },
      processorConfig,
    });
  });
});

describe("callerOverEnv keeps each key's precedence", () => {
  it("lets the caller win an ordinary key", () => {
    const config = resolved(
      {
        PH_REGISTRY_URL: "https://env",
        PH_PGLITE_WORKERS: "true",
        PH_WORKFLOWS_ENABLED: "1",
        DATABASE_URL: "/env/read",
        PH_REACTOR_DATABASE_URL: "/env/reactor",
      },
      {
        packages: { registryUrl: "https://caller" },
        storage: {
          pglite: { workers: false },
          readModel: { url: "/caller" },
          reactor: { url: "/caller" },
        },
        features: { workflows: false },
      },
    );
    expect(config.packages.registryUrl).toBe("https://caller");
    expect(config.storage.pglite.workers).toBe(false);
    expect(config.features.workflows).toBe(false);
    expect(config.storage.readModel.url).toBe("/caller");
    expect(config.storage.reactor.url).toBe("/caller");
  });

  it("falls back to the env where the caller says nothing", () => {
    const config = resolved(
      { PH_PGLITE_WORKERS: "false", PH_WORKFLOWS_ENABLED: "0" },
      {},
    );
    expect(config.storage.pglite.workers).toBe(false);
    expect(config.features.workflows).toBe(false);
  });

  it("lets DOCUMENT_MODEL_SUBGRAPHS_ENABLED win over the caller", () => {
    expect(
      resolved(
        { DOCUMENT_MODEL_SUBGRAPHS_ENABLED: "false" },
        { features: { documentModelSubgraphs: true } },
      ).features.documentModelSubgraphs,
    ).toBe(false);
    expect(
      resolved({}, { features: { documentModelSubgraphs: false } }).features
        .documentModelSubgraphs,
    ).toBe(false);
  });

  it("lets reactor-api's overriding auth env vars win over the caller", () => {
    const { auth } = resolved(
      {
        AUTH_ENABLED: "false",
        ADMINS: "0xEnv",
        RESOLVE_CALLER_IDENTITY: "false",
        REQUIRE_AUTHENTICATED_CALLER: "false",
        REQUIRE_AUTHENTICATED_CALLER_EXEMPT_PATHS: "/env",
        ATTACHMENT_READS_FOLLOW_DOCUMENT_POLICY: "false",
        DEFAULT_PROTECTION: "false",
      },
      {
        auth: {
          enabled: true,
          admins: ["0xcaller"],
          resolveIdentity: true,
          requireAuthenticatedCaller: true,
          requireAuthenticatedCallerExemptPaths: ["/caller"],
          attachmentReadsFollowDocumentPolicy: true,
          defaultProtection: true,
        },
      },
    );
    expect(auth).toMatchObject({
      enabled: false,
      admins: ["0xenv"],
      resolveIdentity: false,
      requireAuthenticatedCaller: false,
      requireAuthenticatedCallerExemptPaths: ["/env"],
      attachmentReadsFollowDocumentPolicy: false,
      // An ordinary key: the caller wins.
      defaultProtection: true,
    });
  });

  it("lets each ACCESS env var win over the caller's access, key by key", () => {
    const { auth } = resolved(
      {
        ACCESS: "licensed",
        VETRA_GATE_TOKEN: "vgt_env",
      },
      {
        auth: {
          access: {
            mode: "open",
            gateUrl: "https://vetra.example/gate",
            gateToken: "vgt_caller",
          },
        },
      },
    );
    expect(auth.access).toEqual({
      mode: "licensed",
      gateUrl: "https://vetra.example/gate",
      gateToken: "vgt_env",
    });
  });

  it("keeps the caller's access when no ACCESS env var is set", () => {
    const { auth } = resolved(
      {},
      { auth: { access: { mode: "licensed", gateToken: "vgt_caller" } } },
    );
    expect(auth.access).toEqual({ mode: "licensed", gateToken: "vgt_caller" });
  });

  it.each([
    [{}, undefined, true],
    [{ MCP_ENABLED: "false" }, undefined, false],
    [{ MCP_ENABLED: "false" }, true, false],
    [{ MCP_ENABLED: "true" }, false, false],
    [{ MCP_ENABLED: "yes" }, undefined, true],
    [{}, false, false],
  ] as const)(
    "MCP: env %o with the caller's %s mounts it: %s",
    (env, mcp, mounted) => {
      expect(resolved(env, { features: { mcp } }).features.mcp ?? true).toBe(
        mounted,
      );
    },
  );

  it.each([
    [{}, undefined, true],
    [{ INSPECTION_ENABLED: "false" }, undefined, false],
    [{ INSPECTION_ENABLED: "false" }, true, false],
    [{ INSPECTION_ENABLED: "true" }, false, false],
    [{ INSPECTION_ENABLED: "0" }, undefined, true],
    [{ INSPECTION_ENABLED: "true" }, undefined, true],
  ] as const)(
    "inspection: env %o with the caller's %s mounts it: %s",
    (env, enabled, mounted) => {
      expect(
        resolved(env, { inspection: { enabled } }).inspection.enabled,
      ).toBe(mounted);
    },
  );

  it("lets PH_WORKFLOWS_ENABLED switch workflows off under a declared composition", () => {
    const env = { PH_WORKFLOWS_ENABLED: "false" };
    expect(declared(env, {}).features.workflows).toBe(false);
    expect(
      declared(env, { features: { workflows: true } }).features.workflows,
    ).toBe(false);
  });

  it("ignores an env true for MCP_ENABLED and PH_WORKFLOWS_ENABLED under a declared composition", () => {
    const env = { MCP_ENABLED: "true", PH_WORKFLOWS_ENABLED: "true" };
    const host = declared(env, {});
    expect(host.features.mcp).toBeUndefined();
    expect(host.features.workflows).toBeUndefined();
    const withCaller = declared(env, {
      features: { mcp: false, workflows: true },
    });
    expect(withCaller.features.mcp).toBe(false);
    expect(withCaller.features.workflows).toBe(true);
    // Not carved: the same under both compositions.
    expect(
      declared({ ...env, INSPECTION_ENABLED: "false" }, {}).inspection.enabled,
    ).toBe(false);
  });

  it("FEATURE_PLUGIN_HOST_ENABLED declares nothing any more", () => {
    const env = {
      FEATURE_PLUGIN_HOST_ENABLED: "1",
      MCP_ENABLED: "true",
      PH_WORKFLOWS_ENABLED: "true",
    };
    const config = resolved(env, {});
    expect(config.features.mcp).toBe(true);
    expect(config.features.workflows).toBe(true);
  });
});

describe("an env false always wins", () => {
  it("MCP_ENABLED=false beats a caller's mcp, default and declared composition", () => {
    const caller = { features: { mcp: true } };
    expect(resolved({ MCP_ENABLED: "false" }, caller).features.mcp).toBe(false);
    expect(declared({ MCP_ENABLED: "false" }, caller).features.mcp).toBe(false);
    expect(declared({ MCP_ENABLED: "false" }, {}).features.mcp).toBe(false);
  });

  it("MCP_ENABLED=false beats the bin's own features.mcp", () => {
    const config = switchboardConfigSchema.parse(
      binSwitchboardConfig(
        { MCP_ENABLED: "false" },
        { migratePglite: false, logger: silent },
      ),
    );
    expect(config.features.mcp).toBe(false);
  });

  it("DOCUMENT_MODEL_SUBGRAPHS_ENABLED=false beats a caller's, default and declared composition", () => {
    const caller = { features: { documentModelSubgraphs: true } };
    const env = { DOCUMENT_MODEL_SUBGRAPHS_ENABLED: "false" };
    expect(resolved(env, caller).features.documentModelSubgraphs).toBe(false);
    expect(declared(env, caller).features.documentModelSubgraphs).toBe(false);
  });

  it("PH_WORKFLOWS_ENABLED=false beats a caller's, default and declared composition", () => {
    const caller = { features: { workflows: true } };
    expect(
      resolved({ PH_WORKFLOWS_ENABLED: "false" }, caller).features.workflows,
    ).toBe(false);
    expect(
      declared({ PH_WORKFLOWS_ENABLED: "false" }, caller).features.workflows,
    ).toBe(false);
  });

  it("PH_PRIVACY_ENABLED=false beats a caller's, default and declared composition", () => {
    const caller = {
      features: {
        privacy: { enabled: true, deploymentSecret: "x".repeat(32) },
      },
    };
    const env = { PH_PRIVACY_ENABLED: "false" };
    expect(resolved(env, caller).features.privacy.enabled).toBe(false);
    expect(declared(env, caller).features.privacy.enabled).toBe(false);
    expect(
      resolved({ PH_PRIVACY_ENABLED: "true" }, caller).features.privacy.enabled,
    ).toBe(true);
  });

  it("INSPECTION_ENABLED=false beats a caller's, default and declared composition", () => {
    const caller = { inspection: { enabled: true } };
    const env = { INSPECTION_ENABLED: "false" };
    expect(resolved(env, caller).inspection.enabled).toBe(false);
    expect(declared(env, caller).inspection.enabled).toBe(false);
  });
});

describe("startSwitchboard", () => {
  it("refuses the old options shape instead of booting on defaults", async () => {
    const { startSwitchboard } = await import("../src/server.mjs");
    await expect(
      startSwitchboard({ port: 0, dbPath: "x" } as SwitchboardConfigInput),
    ).rejects.toThrow("unknown config keys: port, dbPath");
  });
});

describe("packages.hostValidation", () => {
  it("defaults to log", () => {
    expect(resolved({}, {}).packages.hostValidation).toBe("log");
  });

  it("reads PH_HOST_VALIDATION and a caller's config", () => {
    expect(
      resolved({ PH_HOST_VALIDATION: " refuse " }, {}).packages.hostValidation,
    ).toBe("refuse");
    expect(
      resolved({}, { packages: { hostValidation: "refuse" } }).packages
        .hostValidation,
    ).toBe("refuse");
  });

  it("refuses an unknown PH_HOST_VALIDATION", () => {
    expect(() => resolved({ PH_HOST_VALIDATION: "strict" }, {})).toThrow(
      'PH_HOST_VALIDATION must be "log" or "refuse", got "strict"',
    );
  });
});

describe("packages.modelsOnly", () => {
  const ENV = { PH_SWITCHBOARD_PACKAGES_MODELS_ONLY: "@powerhousedao/vetra" };

  it("defaults to none, and blank is unset", () => {
    expect(resolved({}, {}).packages.modelsOnly).toEqual([]);
    expect(
      resolved({ PH_SWITCHBOARD_PACKAGES_MODELS_ONLY: " " }, {}).packages
        .modelsOnly,
    ).toEqual([]);
  });

  it("reads PH_SWITCHBOARD_PACKAGES_MODELS_ONLY, and a caller's list replaces it whole", () => {
    expect(resolved(ENV, {}).packages.modelsOnly).toEqual([
      "@powerhousedao/vetra",
    ]);
    expect(
      resolved(ENV, { packages: { modelsOnly: ["@acme/models"] } }).packages
        .modelsOnly,
    ).toEqual(["@acme/models"]);
  });
});
