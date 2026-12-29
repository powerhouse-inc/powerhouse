import {
  ChannelScheme,
  EventBus,
  ReactorBuilder,
  ReactorClientBuilder,
} from "@powerhousedao/reactor";
import type { DocumentModelModule, ILogger } from "document-model";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  reactorApiConfigFromEnv,
  type ReactorApiConfig,
} from "../src/api-config.js";
import { initializeAndStartAPI } from "../src/server.js";
import { DEFAULT_PERMISSION_CACHE_TTL_MS } from "../src/services/permission-cache.js";

function recordingLogger(): ILogger & { warnings: string[] } {
  const warnings: string[] = [];
  const noop = () => {};
  const logger = {
    level: "info",
    warnings,
    verbose: noop,
    debug: noop,
    info: noop,
    warn: (message: string) => warnings.push(message),
    error: noop,
    errorHandler: noop,
    child: () => logger,
  } as unknown as ILogger & { warnings: string[] };
  return logger;
}

const s3Env = {
  PH_ATTACHMENT_STORAGE: "s3",
  PH_ATTACHMENT_S3_ENDPOINT: "https://s3.example.com",
  PH_ATTACHMENT_S3_REGION: "eu-west-1",
  PH_ATTACHMENT_S3_BUCKET: "bucket",
  PH_ATTACHMENT_S3_ACCESS_KEY_ID: "key",
  PH_ATTACHMENT_S3_SECRET_ACCESS_KEY: "secret",
};

// Each row is what the server read from process.env before this mapping existed.
const rows: Array<[string, Record<string, string>, ReactorApiConfig]> = [
  ["nothing set", {}, {}],
  [
    "BASE_PATH",
    { BASE_PATH: "/reactor" },
    { server: { basePath: "/reactor" } },
  ],
  ["empty BASE_PATH is unset", { BASE_PATH: "" }, {}],
  [
    "GATEWAY_ADAPTER",
    { GATEWAY_ADAPTER: "stitching" },
    { server: { gatewayAdapter: "stitching" } },
  ],
  [
    "PUBLIC_URL",
    { PUBLIC_URL: "https://a.example" },
    { server: { publicUrl: "https://a.example" } },
  ],
  [
    "PUBLIC_URL over RENDER_EXTERNAL_URL",
    { PUBLIC_URL: "a.example", RENDER_EXTERNAL_URL: "b.example" },
    { server: { publicUrl: "a.example" } },
  ],
  [
    "RENDER_EXTERNAL_URL",
    { RENDER_EXTERNAL_URL: "b.example" },
    { server: { publicUrl: "b.example" } },
  ],
  [
    "empty PUBLIC_URL skips RENDER_EXTERNAL_URL for the Heroku domain",
    {
      PUBLIC_URL: "",
      RENDER_EXTERNAL_URL: "b.example",
      HEROKU_APP_DEFAULT_DOMAIN_NAME: "c.example",
    },
    { server: { publicUrl: "c.example" } },
  ],
  [
    "PUBLIC_URL_ALIASES, comma-separated",
    { PUBLIC_URL_ALIASES: " https://www.a.example, ,a.example:8443 " },
    {
      server: {
        publicUrlAliases: ["https://www.a.example", "a.example:8443"],
      },
    },
  ],
  ["blank PUBLIC_URL_ALIASES is unset", { PUBLIC_URL_ALIASES: " , " }, {}],
  ["AUTH_ENABLED=true", { AUTH_ENABLED: "true" }, { auth: { enabled: true } }],
  [
    "AUTH_ENABLED is exact",
    { AUTH_ENABLED: "TRUE" },
    { auth: { enabled: false } },
  ],
  [
    "ADMINS lowercases without trimming",
    { ADMINS: "0xAB, 0xCd" },
    { auth: { admins: ["0xab", " 0xcd"] } },
  ],
  ["empty ADMINS", { ADMINS: "" }, { auth: { admins: [""] } }],
  [
    "RESOLVE_CALLER_IDENTITY",
    { RESOLVE_CALLER_IDENTITY: "false" },
    { auth: { resolveIdentity: false } },
  ],
  [
    "REQUIRE_AUTHENTICATED_CALLER",
    { REQUIRE_AUTHENTICATED_CALLER: "true" },
    { auth: { requireAuthenticatedCaller: true } },
  ],
  [
    "REQUIRE_AUTHENTICATED_CALLER_EXEMPT_PATHS drops blanks",
    { REQUIRE_AUTHENTICATED_CALLER_EXEMPT_PATHS: " /a ,,/b," },
    { auth: { requireAuthenticatedCallerExemptPaths: ["/a", "/b"] } },
  ],
  [
    "ATTACHMENT_READS_FOLLOW_DOCUMENT_POLICY",
    { ATTACHMENT_READS_FOLLOW_DOCUMENT_POLICY: "true" },
    { auth: { attachmentReadsFollowDocumentPolicy: true } },
  ],
  [
    "DEFAULT_PROTECTION is case-insensitive",
    { DEFAULT_PROTECTION: "TRUE" },
    { auth: { defaultProtection: true } },
  ],
  [
    "DOCUMENT_PERMISSIONS_ENABLED",
    { DOCUMENT_PERMISSIONS_ENABLED: "true" },
    { auth: { documentPermissions: { enabled: true } } },
  ],
  [
    "DOCUMENT_PERMISSION_CACHE_TTL_MS",
    { DOCUMENT_PERMISSION_CACHE_TTL_MS: "5000" },
    { auth: { documentPermissions: { cacheTtlMs: 5000 } } },
  ],
  [
    "blank DOCUMENT_PERMISSION_CACHE_TTL_MS is unset",
    { DOCUMENT_PERMISSION_CACHE_TTL_MS: " " },
    {},
  ],
  [
    "SKIP_CREDENTIAL_VERIFICATION",
    { SKIP_CREDENTIAL_VERIFICATION: "true" },
    { auth: { skipCredentialVerification: true } },
  ],
  [
    "CREDENTIAL_VERIFICATION_CACHE_TTL_MS",
    { CREDENTIAL_VERIFICATION_CACHE_TTL_MS: "0" },
    { auth: { credentialCacheTtlMs: 0 } },
  ],
  [
    "WS_CREDENTIAL_RECHECK_INTERVAL_MS",
    { WS_CREDENTIAL_RECHECK_INTERVAL_MS: "250" },
    { auth: { wsRecheckMs: 250 } },
  ],
  [
    "PH_CREDENTIAL_REFRESH_INTERVAL in milliseconds",
    { PH_CREDENTIAL_REFRESH_INTERVAL: "30000" },
    { auth: { credentialRefreshMs: 30_000 } },
  ],
  [
    "PH_CREDENTIAL_REFRESH_INTERVAL as a duration",
    { PH_CREDENTIAL_REFRESH_INTERVAL: "5m" },
    { auth: { credentialRefreshMs: 300_000 } },
  ],
  [
    "PH_CREDENTIAL_REFRESH_INTERVAL=0 turns the refresh off",
    { PH_CREDENTIAL_REFRESH_INTERVAL: "0" },
    { auth: { credentialRefreshMs: 0 } },
  ],
  ["ACCESS=open", { ACCESS: "open" }, { auth: { access: { mode: "open" } } }],
  [
    "ACCESS=licensed with the gate",
    {
      ACCESS: "licensed",
      VETRA_GATE_URL: "https://vetra.example/gate/check",
      VETRA_GATE_TOKEN: "vgt_token",
      VETRA_APP_ID: "app-1",
      ACCESS_GATE_GRACE_MS: "3600000",
    },
    {
      auth: {
        access: {
          mode: "licensed",
          gateUrl: "https://vetra.example/gate/check",
          gateToken: "vgt_token",
          appId: "app-1",
          graceMs: 3_600_000,
        },
      },
    },
  ],
  [
    "ACCESS is case-insensitive and trimmed",
    { ACCESS: " Licensed " },
    { auth: { access: { mode: "licensed" } } },
  ],
  [
    "an unknown ACCESS is kept for the boot to refuse",
    { ACCESS: "members" },
    { auth: { access: { mode: "members" } } },
  ],
  ["empty ACCESS is unset", { ACCESS: "" }, {}],
  [
    "ACCESS_GATE_GRACE_MS=0",
    { ACCESS_GATE_GRACE_MS: "0" },
    { auth: { access: { graceMs: 0 } } },
  ],
  [
    "INSPECTION_ADMIN_ENABLED",
    { INSPECTION_ADMIN_ENABLED: "true" },
    { inspection: { admin: true } },
  ],
  [
    "PH_ATTACHMENT_STORAGE=filesystem",
    { PH_ATTACHMENT_STORAGE: "filesystem" },
    { attachments: { storage: { kind: "filesystem" } } },
  ],
  [
    "PH_ATTACHMENT_STORAGE=s3",
    s3Env,
    {
      attachments: {
        storage: {
          kind: "s3",
          s3: {
            endpoint: "https://s3.example.com",
            region: "eu-west-1",
            bucket: "bucket",
            accessKeyId: "key",
            secretAccessKey: "secret",
            prefix: "attachments",
            forcePathStyle: false,
            uploadTtlSeconds: 900,
            downloadTtlSeconds: 300,
          },
        },
      },
    },
  ],
];

describe("reactorApiConfigFromEnv", () => {
  it.each(rows)("%s", (_name, env, expected) => {
    const logger = recordingLogger();
    expect(reactorApiConfigFromEnv(env, logger)).toEqual(expected);
    expect(logger.warnings).toEqual([]);
  });

  it("warns that GATEWAY_ADAPTER=apollo was removed and leaves the default", () => {
    const logger = recordingLogger();
    expect(
      reactorApiConfigFromEnv({ GATEWAY_ADAPTER: "apollo" }, logger),
    ).toEqual({});
    expect(logger.warnings).toEqual([
      expect.stringContaining(
        'GATEWAY_ADAPTER="apollo" is no longer supported',
      ),
    ]);
  });

  it.each([
    ["GATEWAY_ADAPTER", "graphql-mesh", {}],
    ["DOCUMENT_PERMISSION_CACHE_TTL_MS", "soon", {}],
    ["DOCUMENT_PERMISSION_CACHE_TTL_MS", "-5", {}],
    ["CREDENTIAL_VERIFICATION_CACHE_TTL_MS", "-1", {}],
    ["WS_CREDENTIAL_RECHECK_INTERVAL_MS", "often", {}],
    ["WS_CREDENTIAL_RECHECK_INTERVAL_MS", " ", {}],
    ["PH_CREDENTIAL_REFRESH_INTERVAL", "soon", {}],
    ["PH_CREDENTIAL_REFRESH_INTERVAL", "-1", {}],
    ["PH_CREDENTIAL_REFRESH_INTERVAL", "2d", {}],
    ["ACCESS_GATE_GRACE_MS", "a day", {}],
    ["ACCESS_GATE_GRACE_MS", "-1", {}],
    ["ACCESS_GATE_GRACE_MS", "1.5", {}],
  ])(
    "warns on an invalid %s=%j and leaves it unset",
    (key, value, expected) => {
      const logger = recordingLogger();
      expect(reactorApiConfigFromEnv({ [key]: value }, logger)).toEqual(
        expected,
      );
      expect(logger.warnings).toHaveLength(1);
      expect(logger.warnings[0]).toContain(key);
    },
  );

  it("throws on an invalid attachment storage, as the boot did", () => {
    expect(() =>
      reactorApiConfigFromEnv({ PH_ATTACHMENT_STORAGE: "ftp" }),
    ).toThrow("PH_ATTACHMENT_STORAGE must be either filesystem or s3");
    expect(() =>
      reactorApiConfigFromEnv({
        ...s3Env,
        PH_ATTACHMENT_S3_BUCKET: undefined,
      } as Record<string, string | undefined>),
    ).toThrow(/PH_ATTACHMENT_S3_BUCKET/);
  });
});

const initializeClient = async (documentModels: DocumentModelModule[]) => {
  const builder = new ReactorBuilder()
    .withEventBus(new EventBus())
    .withDocumentModelSources(documentModels)
    .withChannelScheme(ChannelScheme.SWITCHBOARD);
  const module = await new ReactorClientBuilder()
    .withReactorBuilder(builder)
    .buildModule();
  return { module };
};

describe("server settings from options, not env", () => {
  let dispose: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await dispose?.();
    dispose = undefined;
    vi.unstubAllEnvs();
  });

  async function boot(
    options: Partial<Parameters<typeof initializeAndStartAPI>[1]> = {},
  ) {
    const api = await initializeAndStartAPI(
      initializeClient,
      {
        port: 0,
        dbPath: undefined,
        mcp: false,
        verifyCredential: () => Promise.resolve(true),
        ...options,
      },
      "switchboard",
    );
    dispose = api.dispose;
    return api;
  }

  async function explorerStatus(port: number, prefix: string) {
    const response = await fetch(`http://localhost:${port}${prefix}/explorer`);
    await response.text();
    return response.status;
  }

  it("ignores BASE_PATH", async () => {
    vi.stubEnv("BASE_PATH", "/from-env");
    const api = await boot();
    expect(await explorerStatus(api.port, "")).toBe(200);
    expect(await explorerStatus(api.port, "/from-env")).toBe(404);
  });

  it("serves server.basePath", async () => {
    vi.stubEnv("BASE_PATH", "/from-env");
    const api = await boot({ server: { basePath: "/from-options" } });
    expect(await explorerStatus(api.port, "/from-options")).toBe(200);
    expect(await explorerStatus(api.port, "/from-env")).toBe(404);
  });

  it("ignores AUTH_ENABLED and ADMINS", async () => {
    vi.stubEnv("AUTH_ENABLED", "true");
    vi.stubEnv("ADMINS", "0xEnv");
    const api = await boot({ auth: { enabled: false, admins: ["0xoption"] } });
    expect(api.authorizationService.config.policy).toBe("OPEN");
    expect(api.authorizationService.config.admins).toEqual(["0xoption"]);
  });

  it("lets a set auth option win over the config file's", async () => {
    const dir = mkdtempSync(join(tmpdir(), "reactor-api-auth-"));
    const configFile = join(dir, "powerhouse.config.json");
    writeFileSync(
      configFile,
      JSON.stringify({ auth: { enabled: false, admins: ["0xFile"] } }),
    );
    try {
      const fromOptions = await boot({
        configFile,
        auth: { enabled: true, admins: ["0xOption"] },
      });
      expect(fromOptions.authorizationService.config.policy).toBe("ADMIN_ONLY");
      expect(fromOptions.authorizationService.config.admins).toEqual([
        "0xoption",
      ]);
      await dispose?.();
      dispose = undefined;

      writeFileSync(
        configFile,
        JSON.stringify({ auth: { enabled: true, admins: ["0xFile"] } }),
      );
      const fromFile = await boot({ configFile });
      expect(fromFile.authorizationService.config.policy).toBe("ADMIN_ONLY");
      expect(fromFile.authorizationService.config.admins).toEqual(["0xfile"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("takes document permissions from options without env", async () => {
    const api = await boot({
      auth: {
        enabled: true,
        admins: [],
        defaultProtection: true,
        documentPermissions: { enabled: true },
      },
    });
    expect(api.authorizationService.config.policy).toBe("DOCUMENT_PERMISSIONS");
    expect(api.authorizationService.config.defaultProtection).toBe(true);
  });

  it("ignores AUTH_ENABLED and DOCUMENT_PERMISSIONS_ENABLED", async () => {
    vi.stubEnv("AUTH_ENABLED", "true");
    vi.stubEnv("DOCUMENT_PERMISSIONS_ENABLED", "true");
    const api = await boot();
    expect(api.authorizationService.config.policy).toBe("OPEN");
  });

  it("falls back to the default cache TTL for an invalid DOCUMENT_PERMISSION_CACHE_TTL_MS mapped at the edge", async () => {
    const infos: string[] = [];
    const logger = recordingLogger();
    logger.info = (message: string) => void infos.push(message);
    await boot({
      ...reactorApiConfigFromEnv(
        {
          AUTH_ENABLED: "true",
          DOCUMENT_PERMISSIONS_ENABLED: "true",
          DOCUMENT_PERMISSION_CACHE_TTL_MS: "soon",
        },
        logger,
      ),
      logger,
    });
    expect(logger.warnings.some((w) => w.includes("soon"))).toBe(true);
    expect(infos.join("\n")).toContain(
      `cache TTL ${DEFAULT_PERMISSION_CACHE_TTL_MS} ms`,
    );
  });
});
