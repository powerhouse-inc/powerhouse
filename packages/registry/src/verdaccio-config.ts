import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AuthStore } from "./auth/auth-store.js";
import { stashAuthStore } from "./auth/store-handoff.js";
import type { RegistryConfig } from "./types.js";

// Bundled into dist/plugins, where Verdaccio loads it by this name
export const S3_STORAGE_PLUGIN = "@powerhousedao/verdaccio-s3-storage";

export function buildVerdaccioConfig(config: RegistryConfig) {
  const htpasswdPath = path.join(config.storagePath, "htpasswd");

  const uplinkUrl = config.uplink ?? "https://registry.npmjs.org/";

  // With a database configured, use the Postgres-backed auth plugin
  // (persistent accounts + npm-style package ownership). Verdaccio loads it
  // via require() from the dist/plugins dir. Without a DB (local dev / tests),
  // keep the built-in htpasswd path.
  const usePgAuth = Boolean(config.databaseUrl || config.authStore);
  // Prefer a runtime-provided token (so the launcher owns it for load
  // detection); otherwise stash the injected store here (direct callers/tests).
  const storeToken =
    config.authStoreToken ??
    (config.authStore
      ? stashAuthStore(config.authStore as AuthStore)
      : undefined);
  const pluginsDir =
    config.pluginsDir ??
    path.join(path.dirname(fileURLToPath(import.meta.url)), "plugins");
  const auth = usePgAuth
    ? {
        "registry-auth": {
          ...(config.databaseUrl ? { databaseUrl: config.databaseUrl } : {}),
          ...(storeToken ? { storeToken } : {}),
          ...(config.renown
            ? {
                publicUrl: config.renown.publicUrl,
                ...(config.renown.renownUrls?.length
                  ? { renownUrls: config.renown.renownUrls }
                  : {}),
              }
            : {}),
          ...(config.publishPolicy
            ? { publishPolicy: config.publishPolicy }
            : {}),
        },
      }
    : { htpasswd: { file: htpasswdPath } };

  // The S3 store keeps Verdaccio's package list, tokens and secret in Postgres
  if (config.s3 && !config.databaseUrl) {
    throw new Error("S3 storage requires a database URL (--database-url)");
  }
  const loadsPlugins = usePgAuth || Boolean(config.s3);

  const base: Record<string, unknown> = {
    storage: config.storagePath,
    // Verdaccio 7 reads configPath from self_path; every path here is absolute
    self_path: path.join(config.storagePath, "config.yaml"),
    configPath: path.join(config.storagePath, "config.yaml"),
    // Force JWT mode for the npm API. Without this verdaccio falls back to
    // its legacy aes-encrypted token format, which signPayload won't produce.
    security: {
      api: {
        jwt: {
          sign: { expiresIn: "90d" },
          verify: {},
        },
      },
    },
    auth,
    ...(loadsPlugins ? { plugins: pluginsDir } : {}),
    uplinks: {
      npmjs: {
        url: uplinkUrl,
        // Defaults to verdaccio's own default of 2m. The previous 15m
        // hardcoded value made publish-to-install dev loops painful —
        // when a newly-published version landed on npmjs, our registry
        // kept handing out the pre-publish packument for up to 15min.
        // Operators that want heavier upstream caching for production
        // can opt in via --uplink-maxage / PH_REGISTRY_UPLINK_MAXAGE.
        maxage: config.uplinkMaxage ?? "2m",
        timeout: "30s",
        // An offline uplink 404s every uncached package, which clients never retry
        fail_timeout: "0s",
        cache: true,
      },
    },
    // Verdaccio matches packages config top-to-bottom (first match wins),
    // so local-only globs must come first. We also skip emitting the
    // default proxied entries when a glob with the same key is in the
    // local-only list — otherwise the value would be overwritten but the
    // iteration position would still be the default's earlier slot.
    packages: (() => {
      const local = config.localPackagePatterns ?? [];
      const localSet = new Set(local);
      const access = {
        access: "$all",
        publish: "$authenticated",
        unpublish: "$authenticated",
      };
      const entries: [string, Record<string, unknown>][] = [];
      // Locals first — no proxy means verdaccio resolves them from local
      // storage only, so re-publishing a version that exists on npmjs
      // doesn't 409.
      for (const pattern of local) {
        entries.push([pattern, { ...access }]);
      }
      // Defaults follow, skipping any glob the caller already overrode.
      if (!localSet.has("@powerhousedao/*")) {
        entries.push(["@powerhousedao/*", { ...access, proxy: "npmjs" }]);
      }
      if (!localSet.has("**")) {
        entries.push(["**", { ...access, proxy: "npmjs" }]);
      }
      return Object.fromEntries(entries);
    })(),
    web: {
      enable: config.webEnabled !== false,
      title: "Powerhouse Registry",
      logo: "https://raw.githubusercontent.com/powerhouse-inc/powerhouse/main/packages/registry/static/logo.svg",
      favicon: "/-/static/favicon.ico",
      primary_color: "#38C780",
      darkMode: true,
    },
    server: {
      keepAliveTimeout: 60,
      ...(config.trustProxy !== undefined && { trustProxy: config.trustProxy }),
    },
    log: {
      type: "stdout",
      format: "pretty",
      level: "warn",
    },
    max_body_size: config.maxBodySize ?? "300mb",
  };

  if (config.s3) {
    base.store = {
      [S3_STORAGE_PLUGIN]: {
        postgresUrl: config.databaseUrl,
        ...(config.storagePoolMax && {
          postgresPoolMax: config.storagePoolMax,
        }),
        ...(config.storageLockPoolMax && {
          postgresLockPoolMax: config.storageLockPoolMax,
        }),
        bucket: config.s3.bucket,
        endpoint: config.s3.endpoint,
        region: config.s3.region,
        s3ForcePathStyle: config.s3.s3ForcePathStyle ?? true,
        ...(config.s3.keyPrefix && { keyPrefix: config.s3.keyPrefix }),
        ...(config.s3.accessKeyId && { accessKeyId: config.s3.accessKeyId }),
        ...(config.s3.secretAccessKey && {
          secretAccessKey: config.s3.secretAccessKey,
        }),
      },
    };
  }

  return base;
}
