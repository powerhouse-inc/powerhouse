/// <reference lib="webworker" />
//
// Connect's service worker (injectManifest strategy).
//
// This file is NOT bundled into @powerhousedao/builder-tools' dist entry — it
// is copied verbatim into `dist/service-worker/` and compiled by
// vite-plugin-pwa's own build pass at the CONSUMER's build time (see
// connectPwaPlugins in ../vite-plugins/pwa.ts). It is deliberately excluded
// from the package's `tsc` project (webworker globals + the `virtual:` import
// don't belong to the Node build graph).
//
// It reproduces what Workbox `generateSW` used to bake from BASE_WORKBOX — the
// precache, the runtime-caching rules, the navigation fallback and the
// prompt/SKIP_WAITING lifecycle — PLUS the one thing generateSW cannot do:
// serve a DYNAMIC web-app manifest, merging the build-embedded base with the
// fragments dynamically-installed packages mirror into IndexedDB.
//
// Route registration order matters — Workbox is first-match-wins.

import { CacheableResponsePlugin } from "workbox-cacheable-response";
import { clientsClaim, type WorkboxPlugin } from "workbox-core";
import { ExpirationPlugin } from "workbox-expiration";
import { cleanupOutdatedCaches, precacheAndRoute } from "workbox-precaching";
import { registerRoute, Route } from "workbox-routing";
import {
  CacheFirst,
  CacheOnly,
  NetworkFirst,
  NetworkOnly,
  StaleWhileRevalidate,
} from "workbox-strategies";
import { isPackageEntry, isPinnedPackagePath } from "./cdn-routes.js";
// Barrel import (not a subpath): shared's bundler only emits dist/connect/
// index.js, so subpaths like ./connect/pwa-manifest have no dist target. The
// barrel is `sideEffects: false`, so rolldown tree-shakes the unused siblings
// (env-config/json-adapter) — including their dynamic node:fs import — out of
// the worker bundle. The IDB schema constants are shared with the SPA writer
// (apps/connect/src/utils/pwa-idb.ts) so the two can't desync.
import {
  isAppShellNavigation,
  mergeManifest,
  type PHConnectPwaUrlPattern,
  PWA_IDB_KEY,
  PWA_IDB_NAME,
  PWA_IDB_STORE,
  PWA_IDB_VERSION,
  toRegExpOrString,
} from "@powerhousedao/shared/connect";
import {
  EMBEDDED_BASE_MANIFEST,
  EXTRA_RUNTIME_CACHING,
  NAVIGATE_FALLBACK_DENYLIST_EXTRA,
  STATIC_FILES,
} from "virtual:ph-sw-config";

declare const self: ServiceWorkerGlobalScope &
  typeof globalThis & {
    // The injectManifest injection point (replaced with the precache list).
    __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
  };

// ── lifecycle ──────────────────────────────────────────────────────────────
// skipWaiting is NOT called on install: the SPA surfaces a refresh prompt and
// posts SKIP_WAITING when the user accepts (identical contract to the old
// generateSW `registerType: "prompt"` — registerServiceWorker.ts is unchanged).
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});
clientsClaim();
cleanupOutdatedCaches();

// A runtime-installed package may override cosmetic manifest scalars (name,
// theme, display, …) — full parity with a build-time package — but NOT these
// navigation-critical ones: re-pointing start_url or re-scoping the installed
// PWA could break or hijack navigation, so they stay whatever the build baked.
const RUNTIME_PROTECTED_SCALARS = ["start_url", "scope"] as const;

// ── dynamic web-app manifest ─────────────────────────────────────────────────
// Registered before precache so it always wins for manifest.webmanifest (which
// is also excluded from the precache glob). Every request reads IndexedDB
// fresh, so a package install/removal is reflected on the next manifest fetch
// with no service-worker restart. Fragment-wins (with start_url/scope
// protected), so a dynamically-installed package extends and overrides the
// manifest exactly like a build-time contribution.
type DynamicFragmentRecord = {
  fragment?: {
    manifest?: unknown;
    runtimeCaching?: unknown;
    navigateFallbackDenylist?: unknown;
  };
};

async function readDynamicFragmentRecord(): Promise<
  DynamicFragmentRecord | undefined
> {
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(PWA_IDB_NAME, PWA_IDB_VERSION);
    } catch {
      resolve(undefined);
      return;
    }
    // If the DB doesn't exist yet (no package has synced), ABORT the upgrade so
    // we don't leave a store-less v1 DB behind — that would later block the
    // page's own open (same version → no upgrade → missing store → write
    // fails). The page owns creating the DB/store.
    request.onupgradeneeded = () => {
      try {
        request.transaction?.abort();
      } catch {
        /* ignore */
      }
    };
    request.onerror = () => resolve(undefined);
    request.onblocked = () => resolve(undefined);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PWA_IDB_STORE)) {
        db.close();
        resolve(undefined);
        return;
      }
      try {
        const tx = db.transaction(PWA_IDB_STORE, "readonly");
        const getReq = tx.objectStore(PWA_IDB_STORE).get(PWA_IDB_KEY);
        getReq.onsuccess = () => {
          resolve(getReq.result);
          db.close();
        };
        getReq.onerror = () => {
          resolve(undefined);
          db.close();
        };
      } catch {
        resolve(undefined);
        db.close();
      }
    };
  });
}

registerRoute(
  ({ url }) => url.pathname.endsWith("manifest.webmanifest"),
  async () => {
    let manifest: unknown = EMBEDDED_BASE_MANIFEST;
    try {
      const record = await readDynamicFragmentRecord();
      const fragmentManifest = record?.fragment?.manifest;
      if (fragmentManifest) {
        manifest = mergeManifest(
          EMBEDDED_BASE_MANIFEST as Record<string, unknown>,
          // The record was validated by the page before it was written.
          fragmentManifest as never,
          {
            scalarPolicy: "fragment-wins",
            protectedScalars: RUNTIME_PROTECTED_SCALARS,
          },
        );
      }
    } catch {
      // Fall back to the embedded base — a broken fragment must never take the
      // manifest down.
    }
    return new Response(JSON.stringify(manifest), {
      headers: {
        "Content-Type": "application/manifest+json",
        "Cache-Control": "no-cache",
      },
    });
  },
);

// ── precache ─────────────────────────────────────────────────────────────────
// Precache the app shell + PGlite wasm/data. manifest.webmanifest is excluded
// from the glob (see connectPwaPlugins) so the dynamic route above is the sole
// producer at that URL. The __WB_MANIFEST property below is the injectManifest
// injection point — workbox-build replaces it with the precache list at build
// time (the token is written once, on the code line, never in prose).
// `v` versions the reactor worker URLs; the precached copy is that same build's.
precacheAndRoute(self.__WB_MANIFEST, {
  ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^v$/],
});

// ── runtime caching ──────────────────────────────────────────────────────────
// Document-model editors/packages loaded at runtime from the registry CDN. The
// registry ORIGIN is a runtime value, so match the stable "/-/cdn/" path. Three
// rules (order matters): ENTRY points under a tag (`@latest`, or no version)
// first, NetworkFirst — the tag moves on to each new build, and a stale copy
// would install an old build that this Connect may refuse; online gets the
// current one, the cached copy serves offline. Then entry points of one exact
// version (SWR — the cached copy is current; it refreshes in the background),
// then a catch-all CacheFirst for the content-hashed (immutable) assets. statuses [0, 200] on both — the
// editor JS is a CORS import (200) but its stylesheet/assets are no-cors
// (opaque/0); [200] alone silently dropped those and broke styles offline.
// A no-cors request (a stylesheet's @import) caches an opaque copy; a CORS one
// (a module import, fetch) fails on it, so it goes to the network instead.
const noOpaqueForCors: WorkboxPlugin = {
  cachedResponseWillBeUsed: async ({ request, cachedResponse }) =>
    request.mode === "cors" && cachedResponse?.type === "opaque"
      ? null
      : (cachedResponse ?? null),
};
registerRoute(
  ({ url }) =>
    isPackageEntry(url.pathname) && !isPinnedPackagePath(url.pathname),
  new NetworkFirst({
    cacheName: "ph-package-cdn-tagged",
    networkTimeoutSeconds: 5,
    plugins: [
      new ExpirationPlugin({
        maxEntries: 60,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      noOpaqueForCors,
    ],
  }),
);
registerRoute(
  ({ url }) => isPackageEntry(url.pathname),
  new StaleWhileRevalidate({
    cacheName: "ph-package-cdn-entry",
    plugins: [
      new ExpirationPlugin({
        maxEntries: 60,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      noOpaqueForCors,
    ],
  }),
);
registerRoute(
  ({ url }) => url.pathname.includes("/-/cdn/"),
  new CacheFirst({
    cacheName: "ph-package-cdn",
    plugins: [
      new ExpirationPlugin({
        maxEntries: 200,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      noOpaqueForCors,
    ],
  }),
);
// Runtime config: NetworkFirst so a fresh value wins online, last-known serves
// offline (it is precache-ignored). The timeout stops a flaky network stalling
// boot until the browser's own fetch timeout.
registerRoute(
  ({ url }) => url.pathname.endsWith("/powerhouse.config.json"),
  new NetworkFirst({
    cacheName: "ph-runtime-config",
    networkTimeoutSeconds: 5,
  }),
);

// ── extra runtime caching ────────────────────────────────────────────────────
// Appended AFTER the built-ins — Workbox is first-match-wins, so a contribution
// cannot shadow a built-in rule for the same URL (intentional). Two sources:
// build-time package/project rules (EXTRA_RUNTIME_CACHING, registered now) and
// runtime-installed package rules (read from IndexedDB at startup below).
// All five Workbox strategies a contributed rule may name, so a rule's caching
// semantics are honored faithfully (e.g. NetworkOnly never caches — remapping
// it to NetworkFirst would silently start caching an endpoint a package meant
// to keep uncached).
const STRATEGIES = {
  CacheFirst,
  CacheOnly,
  NetworkFirst,
  NetworkOnly,
  StaleWhileRevalidate,
} as const;

type RuntimeCachingRule = (typeof EXTRA_RUNTIME_CACHING)[number];

function registerRuntimeCachingRule(rule: RuntimeCachingRule) {
  const Strategy = STRATEGIES[rule.handler] ?? StaleWhileRevalidate;
  const options = rule.options ?? {};
  const plugins = [];
  if (options.expiration) {
    plugins.push(new ExpirationPlugin(options.expiration));
  }
  if (options.cacheableResponse) {
    plugins.push(new CacheableResponsePlugin(options.cacheableResponse));
  }
  registerRoute(
    toRegExpOrString(rule.urlPattern),
    new Strategy({
      ...(options.cacheName ? { cacheName: options.cacheName } : {}),
      ...(typeof options.networkTimeoutSeconds === "number"
        ? { networkTimeoutSeconds: options.networkTimeoutSeconds }
        : {}),
      plugins,
    }),
    rule.method ?? "GET",
  );
}

for (const rule of EXTRA_RUNTIME_CACHING) registerRuntimeCachingRule(rule);

// ── navigation fallback ──────────────────────────────────────────────────────
// SPA fallback to index.html, served NetworkFirst (the shell is excluded
// from the precache — see pwa.ts). The precache strategy is cache-first with
// no network revalidation, so serving the shell from the precache would pin
// every page load — including manual and hard reloads — to the build that
// was active when the controlling worker installed: a deploy (or, on
// localhost, a different project on the same port) stayed invisible until
// the user accepted the worker update. NetworkFirst fetches the CURRENT
// shell from the server and only falls back to the last good cached copy
// when the network fails, so a reload after a deploy loads the fresh shell
// (and its new content-hashed chunks, which a still-old worker answers from
// the network on precache miss) without waiting on a worker update. The
// shell is a few KB, so the network-first cost is negligible; the heavy
// assets stay precached. The `denylist` is MUTABLE and read live on every
// request: it is seeded synchronously with the built-ins plus the BUILD-TIME
// contributed patterns (NAVIGATE_FALLBACK_DENYLIST_EXTRA), and the async read
// below pushes any RUNTIME-installed package's patterns into it. Registering
// the route synchronously keeps offline SPA navigation working the instant a
// cold SW starts; the runtime patterns just join in once they've loaded.
function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
// Workbox denylists match against `pathname + search`; a plain string is
// matched as a literal substring (escaped), mirroring the built-ins.
function toDenylistRegExp(pattern: PHConnectPwaUrlPattern): RegExp {
  const value = toRegExpOrString(pattern);
  return typeof value === "string" ? new RegExp(escapeForRegExp(value)) : value;
}
const denylist: RegExp[] = [
  /\/powerhouse\.config\.json$/,
  /^\/health$/,
  /\/__/,
  ...NAVIGATE_FALLBACK_DENYLIST_EXTRA.map(toDenylistRegExp),
];
// A plain Route (not NavigationRoute, which snapshots its denylist at
// construction) so the match reads the mutable `denylist` live — same
// navigation-request + denylist semantics, minus the frozen list.
//
// The shell's content is identical for every query string of a path (the
// server's SPA fallback ignores the query), so strip search params on read
// AND write: the cache keeps one entry per path instead of one per URL
// (OAuth callbacks and ?utm_ links would otherwise fragment it).
const stripQueryCacheKey: WorkboxPlugin = {
  cacheKeyWillBeUsed({ request, mode }) {
    if (mode === "read" || mode === "write") {
      const copy = new URL(request.url);
      copy.search = "";
      copy.hash = "";
      return copy.href;
    }
    return request.url;
  },
};
// A navigation to a file (icon.svg, a public/ file) is not the app's: it falls
// through to the precache or the network, as a fetch of it would.
const scopePath = new URL(self.registration.scope).pathname;
registerRoute(
  new Route(
    ({ request, url }) =>
      request.mode === "navigate" &&
      isAppShellNavigation(url.pathname, scopePath, STATIC_FILES) &&
      !denylist.some((re) => re.test(url.pathname + url.search)),
    new NetworkFirst({
      cacheName: "ph-shell",
      networkTimeoutSeconds: 5,
      plugins: [
        stripQueryCacheKey,
        // One entry per path (query stripped above); bound the cache anyway.
        new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 7 * 24 * 3600 }),
      ],
    }),
  ),
);

// ── dynamic contributions from runtime-installed packages ────────────────────
// One IndexedDB read at SW startup applies BOTH the runtime-caching rules and
// the navigate-fallback denylist patterns a runtime-installed package
// contributes (the SPA mirrors the merged fragment there). Best-effort: they
// register shortly after startup, so a package installed in THIS session takes
// full effect on the SW's next activation — the same model for both. The
// manifest route above is the live path. A malformed entry never aborts the rest.
void readDynamicFragmentRecord().then((record) => {
  const rules = record?.fragment?.runtimeCaching;
  if (Array.isArray(rules)) {
    for (const rule of rules) {
      try {
        registerRuntimeCachingRule(rule as RuntimeCachingRule);
      } catch {
        // skip a malformed rule
      }
    }
  }
  const patterns = record?.fragment?.navigateFallbackDenylist;
  if (Array.isArray(patterns)) {
    for (const pattern of patterns) {
      try {
        denylist.push(toDenylistRegExp(pattern as PHConnectPwaUrlPattern));
      } catch {
        // skip a malformed pattern
      }
    }
  }
});
