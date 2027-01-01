import type { PowerhouseConfig } from "@powerhousedao/config";
import { getConfig } from "@powerhousedao/config/node";
import {
  deepMerge,
  loadConnectEnv,
  mergePwaConfig,
  normalizeBasePath,
  setConnectEnv,
} from "@powerhousedao/shared/connect";
import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import {
  createLogger,
  esmExternalRequirePlugin,
  loadEnv,
  searchForWorkspaceRoot,
  type HtmlTagDescriptor,
  type InlineConfig,
  type PluginOption,
} from "vite";
import { connectOptimizeDeps, dependencyStoreOf } from "./dev-deps.js";
import type { IConnectOptions } from "./types.js";
import {
  buildHashFromBuildOptions,
  connectBuildHashPlugin,
} from "./vite-plugins/build-hash.js";
import { devReactImportmapPlugin } from "./vite-plugins/dev-external-react.js";
import {
  DYNAMIC_BASE_PLACEHOLDER,
  connectDynamicBasePlugin,
} from "./vite-plugins/dynamic-base.js";
import { connectAppShellPlugin } from "./vite-plugins/app-shell.js";
import {
  connectRouterChunkGroups,
  connectRoutes,
  HOST_ROUTES_DIR,
  hasProjectAppLayout,
  ignoreBuildOutput,
  ignoreDotPhButRouteTree,
  resolveConnectRoutesDir,
} from "./vite-plugins/connect-routes.js";
import {
  connectProjectBrandPlugin,
  effectiveBranding,
  resolveProjectFavicons,
  resolveProjectLoader,
  resolveProjectPwaBrand,
  resolveRuntimeBranding,
  withResolvedGenericImages,
} from "./vite-plugins/project-brand.js";
import { connectFaviconPlugin } from "./vite-plugins/favicon.js";
import {
  hostStylesheetPath,
  hostStylesheetPlugin,
} from "./vite-plugins/host-stylesheet.js";
import { phBundledPackagesPlugin } from "./vite-plugins/ph-bundled-packages.js";
import { phConfigPlugin } from "./vite-plugins/ph-config.js";
import {
  collectPackagePwaContributions,
  collectProjectPwaContribution,
  validateProjectPwaConfig,
} from "./vite-plugins/pwa-packages.js";
import { connectPwaPlugins, staticFilesIn } from "./vite-plugins/pwa.js";
import { reactSelfHostPlugin } from "./vite-plugins/react-self-host.js";
import { indexSelectorsPlugin } from "./vite-plugins/index-selectors.js";
import { reactorWorkerDevPlugin } from "./vite-plugins/reactor-worker-dev.js";
import { studioEnvPlugin } from "./vite-plugins/studio-env.js";
import { connectThemeBootPlugin } from "./vite-plugins/theme-boot.js";
import { vendorImportMapPlugin } from "./vite-plugins/vendor-import-map.js";

export function getConnectHtmlTags(
  options: {
    registryUrl?: string | null;
    /** The project's own name, from `connect.branding.appName`. */
    appName?: string;
    injectTo?: HtmlTagDescriptor["injectTo"];
  } = {},
) {
  const { registryUrl, appName, injectTo = "head" } = options;
  // What a shared link shows, the iOS share sheet included. Connect's address,
  // description and picture aren't a project's, so a project's name drops them.
  const connectCard: HtmlTagDescriptor[] = appName
    ? []
    : [
        {
          tag: "meta",
          attrs: {
            property: "og:url",
            content: "https://apps.powerhouse.io/powerhouse/connect/",
          },
          injectTo,
        },
        {
          tag: "meta",
          attrs: {
            property: "og:description",
            content:
              "Navigate your organisation’s toughest operational challenges and steer your contributors to success with Connect. A navigation, collaboration and reporting tool for decentralised and open organisation.",
          },
          injectTo,
        },
        {
          tag: "meta",
          attrs: {
            property: "og:image",
            content:
              "https://cf-ipfs.com/ipfs/bafkreigrmclndf2jpbolaq22535q2sw5t44uad3az3dpvkzrnt4lpjt63e",
          },
          injectTo,
        },
        {
          tag: "meta",
          attrs: {
            name: "twitter:card",
            content: "summary_large_image",
          },
          injectTo,
        },
        {
          tag: "meta",
          attrs: {
            name: "twitter:image",
            content:
              "https://cf-ipfs.com/ipfs/bafkreigrmclndf2jpbolaq22535q2sw5t44uad3az3dpvkzrnt4lpjt63e",
          },
          injectTo,
        },
        {
          tag: "meta",
          attrs: {
            name: "twitter:description",
            content:
              "Navigate your organisation’s toughest operational challenges and steer your contributors to success with Connect. A navigation, collaboration and reporting tool for decentralised and open organisation.",
          },
          injectTo,
        },
      ];
  return [
    {
      tag: "meta",
      attrs: {
        "http-equiv": "Content-Security-Policy",
        content: `script-src 'self' 'unsafe-inline' 'unsafe-eval'${registryUrl ? " " + registryUrl : ""}; worker-src 'self' blob:; object-src 'none'; base-uri 'self';`,
      },
      injectTo,
    },
    {
      tag: "meta",
      attrs: {
        property: "og:title",
        content: appName ?? "Connect",
      },
      injectTo,
    },
    {
      tag: "meta",
      attrs: {
        property: "og:type",
        content: "website",
      },
      injectTo,
    },
    {
      tag: "meta",
      attrs: {
        name: "twitter:title",
        content: appName ?? "Connect",
      },
      injectTo,
    },
    ...connectCard,
  ] satisfies HtmlTagDescriptor[];
}

function viteLogger({
  silence,
}: {
  silence?: { warnings?: string[]; errors?: string[] };
}) {
  const logger = createLogger();
  const loggerWarn = logger.warn.bind(logger);
  const loggerError = logger.error.bind(logger);

  logger.warn = (msg, options) => {
    if (silence?.warnings?.some((warning) => msg.includes(warning))) {
      return;
    }
    loggerWarn(msg, options);
  };

  logger.error = (msg, options) => {
    if (silence?.errors?.some((error) => msg.includes(error))) {
      return;
    }
    loggerError(msg, options);
  };

  return logger;
}

function parsePackagesEnvOverride(phPackagesStr: string) {
  return phPackagesStr
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const lastAt = entry.lastIndexOf("@");
      if (lastAt > 0) {
        return {
          packageName: entry.slice(0, lastAt),
          version: entry.slice(lastAt + 1),
          provider: "registry" as const,
        };
      }
      return { packageName: entry, provider: "registry" as const };
    });
}

function getLocalPackageNamesFromPowerhouseConfig({
  packages,
}: PowerhouseConfig) {
  if (!packages) return [];
  return packages
    .filter((p) => p.provider === "local")
    .map((p) => p.packageName);
}

export function getConnectBaseViteConfig(options: IConnectOptions) {
  const mode = options.mode;
  const envDir = options.envDir ?? options.dirname;
  const fileEnv = loadEnv(mode, envDir, "PH_");

  // Load and validate environment with priority: process.env > fileEnv > defaults
  const env = loadConnectEnv({
    processEnv: process.env,
    fileEnv,
  });

  // set the resolved env to process.env so it's loaded by vite
  setConnectEnv(env);

  // Source config is always the project-root powerhouse.config.json.
  const phConfigPath = join(options.dirname, "powerhouse.config.json");

  const phConfig = options.powerhouseConfig ?? getConfig(phConfigPath);

  const packagesFromConfig = phConfig.packages ?? [];
  const localPackagesFromConfig =
    getLocalPackageNamesFromPowerhouseConfig(phConfig);
  const phPackagesStr = env.PH_PACKAGES;
  const envPhPackages = phPackagesStr
    ? parsePackagesEnvOverride(phPackagesStr)
    : undefined;

  const phPackages = envPhPackages ?? packagesFromConfig;

  // Precedence (highest → lowest): `ph connect build --packages-registry`
  // CLI override > source-config `packageRegistryUrl`. The resolved value
  // flows both into the CSP header (script-src allowance for the registry
  // CDN) and into the emitted runtime config so the SPA reads the same
  // value.
  const phPackageRegistryUrl =
    options.cliPackageRegistryUrl ?? phConfig.packageRegistryUrl ?? null;

  // Base path is a runtime-config field (connect.app.basePath), not an env
  // var. Resolve it with the same precedence as the rest of the connect
  // config: CLI override > source powerhouse.config.json.
  const connectBasePath =
    options.cliConnectOverride?.app?.basePath ??
    phConfig.connect?.app?.basePath;

  const offlineEnabled =
    options.cliConnectOverride?.app?.offline ??
    phConfig.connect?.app?.offline ??
    true;

  const authToken = env.PH_SENTRY_AUTH_TOKEN;
  const org = env.PH_SENTRY_ORG;
  const project = env.PH_SENTRY_PROJECT;
  // Release tag derived from the workspace version so it matches the
  // sourcemap upload tag CI uses.
  const release =
    process.env.WORKSPACE_VERSION ??
    process.env.npm_package_version ??
    env.PH_CONNECT_VERSION;
  const uploadSentrySourcemaps = authToken && org && project;

  // Build identity: baked into the bundle (define PH_CONNECT_BUILD_HASH) and
  // emitted as build-hash.json (which the server must serve no-cache). The
  // SPA compares the two; a mismatch means the server is serving a different
  // build than the one this bundle was built from — a same-origin "new
  // deploy" signal that works on localhost, where the old GitHub-branch
  // version check was meaningless.
  const buildHash = buildHashFromBuildOptions({
    dirname: options.dirname,
    phConfig,
    packages: phPackages,
    connectBasePath,
    offlineEnabled,
    packageRegistryUrl: phPackageRegistryUrl,
  });

  // Dev needs a placeholder importmap for devReactImportmapPlugin to rewrite;
  // builds get their map from reactSelfHostPlugin's boot script instead.
  const devImportmapTag =
    mode === "development"
      ? [
          {
            tag: "script",
            attrs: { type: "importmap" },
            children: JSON.stringify({ imports: {} }),
            injectTo: "head-prepend" as const,
          },
        ]
      : [];

  const plugins: PluginOption[] = [
    tailwind(),
    react(),
    // Tags only: vite-plugin-html's dev history fallback served the shell for
    // every navigation, a public/ file's too.
    {
      name: "ph-connect-html-tags",
      transformIndexHtml: {
        order: "pre",
        handler: () => [
          ...getConnectHtmlTags({
            registryUrl: phPackageRegistryUrl,
            appName: projectBrand.name,
          }),
          ...devImportmapTag,
        ],
      },
    },
  ] as const;

  if (uploadSentrySourcemaps) {
    plugins.push(
      import("@sentry/vite-plugin").then(({ sentryVitePlugin }) =>
        sentryVitePlugin({
          release: {
            name: release ?? "unknown",
            inject: false, // prevent it from injecting the release id in the service worker code, this is done in 'src/app/sentry.ts' instead
          },
          authToken,
          org,
          project,
          bundleSizeOptimizations: {
            excludeDebugStatements: true,
          },
          reactComponentAnnotation: {
            enabled: true,
          },
        }),
      ) as PluginOption,
    );
  }

  // hide warnings unless LOG_LEVEL is set to debug, or the source config
  // declares connect.app.logLevel = "debug"
  const isDebug =
    process.env.LOG_LEVEL === "debug" ||
    phConfig.connect?.app?.logLevel === "debug";
  const customLogger = isDebug
    ? undefined
    : viteLogger({
        silence: {
          warnings: [
            "@import must precede all other statements (besides @charset or empty @layer)", // tailwindcss error when importing font file
          ],
          errors: ["Unterminated string literal"],
        },
      });

  // PWA overrides ladder: build-time-known package `pwa` fragments merge UNDER
  // the project's `connect.pwa` block (source deep-merged with the CLI/operator
  // override, CLI wins). Scalars are project-wins; arrays (icons, globs,
  // runtime-caching rules, denylist) are additive; the size ceiling takes the
  // max. Fragments come from the configured packages (local from node_modules,
  // registry from the CDN) and, last among packages, the project's own
  // manifest. The user's own connect.pwa is validated strictly (fails the
  // build); package fragments warn + skip inside the collectors.
  const projectPwa = validateProjectPwaConfig(
    deepMerge(
      phConfig.connect?.pwa ?? {},
      options.cliConnectOverride?.pwa ?? {},
    ),
    phConfigPath,
  );
  const pwaWarn = (msg: string) => (customLogger ?? console).warn(msg);
  // Registry fragments need the network, so only production builds fetch them
  // (dev/studio runs without a service worker and must not depend on the
  // registry being reachable). Async: Vite resolves promised plugins, same
  // pattern as the sentry plugin below.
  const pwaPackagesForFragments =
    mode === "production"
      ? phPackages
      : phPackages.filter((p) => p.provider === "local");
  // connect.branding, a core Connect setting (null = default): defaults <
  // source powerhouse.config.json < CLI / host override, like the rest of the
  // connect block. Resolved once here, for what the page carries before any
  // JavaScript runs (loader, favicons, web manifest) and for the runtime
  // config's branding block (images as data URIs).
  const brandWarn = (msg: string) => (customLogger ?? console).warn(msg);
  const branding = effectiveBranding(
    phConfig.connect?.branding,
    options.cliConnectOverride?.branding,
  );
  const projectLoader = resolveProjectLoader(
    options.dirname,
    branding,
    brandWarn,
  );
  const projectBrand = resolveProjectPwaBrand(
    options.dirname,
    branding,
    brandWarn,
  );
  const runtimeBranding = resolveRuntimeBranding(
    options.dirname,
    branding,
    brandWarn,
  );
  // The explorer's icons are the generic plugin's: `drives.icons` in the
  // source block and the generic entry's `icons` in a served composition.
  // Paths become data URIs here as well; URLs and data URIs pass through.
  const sourceConnect = withResolvedGenericImages(
    options.dirname,
    phConfig.connect,
    brandWarn,
  );
  const connectOverride = withResolvedGenericImages(
    options.dirname,
    options.cliConnectOverride,
    brandWarn,
  );
  const configPlugin = phConfigPlugin({
    packages: phPackages,
    projectRoot: options.dirname,
    connect: sourceConnect,
    workflows: phConfig.workflows,
    packageRegistryUrl: phPackageRegistryUrl ?? undefined,
    cliConnectOverride: connectOverride,
    branding: runtimeBranding,
  });
  // The loading shell renders ahead of the app: the served composition and name pick it.
  const servedConnect = configPlugin.api.connect;
  // The tab icon: a favicon named outright (--favicon over branding.favicon),
  // else branding.icon's sized siblings, else Connect's.
  const faviconPath = options.favicon ?? configPlugin.api.favicon;
  const projectFavicons = resolveProjectFavicons(
    options.dirname,
    branding,
    brandWarn,
    faviconPath,
  );
  const pwaPlugins: PluginOption = (async () => {
    if (!offlineEnabled) return connectPwaPlugins({ offlineEnabled });
    const contributions = await collectPackagePwaContributions({
      packages: pwaPackagesForFragments,
      projectRoot: options.dirname,
      registryUrl: phPackageRegistryUrl,
      onWarn: pwaWarn,
    });
    const projectContribution = collectProjectPwaContribution({
      projectRoot: options.dirname,
    });
    if (projectContribution) contributions.push(projectContribution);
    const mergedPwa = mergePwaConfig(contributions, projectPwa, pwaWarn);
    return connectPwaPlugins({
      offlineEnabled,
      pwa: mergedPwa,
      brand: projectBrand,
      staticFiles: staticFilesIn(join(options.dirname, "public")),
    });
  })();

  const reactExternal = [
    "react",
    "react-dom",
    "react/jsx-runtime",
    "react-dom/client",
  ];

  // Linked deps live outside Vite's root; their /@fs/ assets would 403.
  const linkedRoots = [
    "@powerhousedao/reactor-browser",
    "@powerhousedao/connect",
    "@electric-sql/pglite",
  ].flatMap((pkg) => {
    let real: string;
    try {
      real = realpathSync(join(options.dirname, "node_modules", pkg));
    } catch {
      return [];
    }
    const store = dependencyStoreOf(real);
    return [searchForWorkspaceRoot(real), ...(store ? [store] : [])];
  });

  const routesDir =
    resolveConnectRoutesDir(options.dirname, options.routes) ?? false;
  // Dev mounts hosts/connect/routes/ before it exists, so a folder added later shows without a restart.
  const mountedRoutesDir =
    routesDir ||
    (mode === "development" && options.routes === undefined
      ? join(options.dirname, HOST_ROUTES_DIR)
      : false);
  // The same scheduler owns all replacement servers in this Studio run.
  const routes = connectRoutes(
    options.dirname,
    mountedRoutesDir,
    options.scheduleRestart,
  );
  const customShell = hasProjectAppLayout(routesDir || undefined);
  const hostStylesheet = hostStylesheetPath(options.dirname, routesDir);

  const config: InlineConfig = {
    configFile: false,
    mode,
    cacheDir: options.cacheDir,
    // Prefix served/built asset URLs so Connect can run under a path prefix
    // (reverse proxy). Mirrors the client router basename; normalize so a bare
    // `app` or `/app` becomes `/app/` and matches the router.
    //
    // Dynamic-base mode: set a placeholder token instead of a concrete base.
    // connectDynamicBasePlugin (below) rewrites it in the emitted JS to a
    // runtime expression so one bundle serves under any subpath; the proxy
    // substitutes it in the HTML and sets the runtime global at serve time.
    base: options.dynamicBase
      ? DYNAMIC_BASE_PLACEHOLDER
      : connectBasePath
        ? normalizeBasePath(connectBasePath)
        : undefined,
    server: {
      watch: {
        ignored: [
          "**/backup-documents/**",
          // Test coverage reports: rewritten by every test run.
          "**/coverage/**",
          ignoreDotPhButRouteTree(options.dirname, mountedRoutesDir),
          ignoreBuildOutput(options.dirname),
        ],
      },
      fs: {
        allow: [searchForWorkspaceRoot(options.dirname), ...linkedRoots],
      },
    },
    resolve: {
      alias: routes.aliases,
      dedupe: ["react", "react-dom", ...routes.dedupe],
      tsconfigPaths: true,
    },
    define: {
      PH_CONNECT_SENTRY_RELEASE: JSON.stringify(release || "unknown"),
      PH_CONNECT_BUILD_HASH: JSON.stringify(buildHash),
      // Per-build URLs, so a stale service worker never serves an older copy.
      ...(options.vendor?.sharedDeps && mode === "production"
        ? {
            PH_CONNECT_SHARED_DEPS_URL: JSON.stringify(
              options.vendor.sharedDeps,
            ),
          }
        : {}),
      ...(options.reactorWorkerVersion
        ? {
            PH_CONNECT_REACTOR_WORKER_VERSION: JSON.stringify(
              options.reactorWorkerVersion,
            ),
          }
        : {}),
    },
    customLogger,
    envPrefix: ["PH_CONNECT_"],
    optimizeDeps: connectOptimizeDeps(
      options.dirname,
      mountedRoutesDir,
      routes.include,
    ),
    plugins: [
      // phConfigPlugin must be registered before tailwind so its hotUpdate
      // hook runs first and can suppress HMR updates for codegen-generated
      // files, preventing tailwind from triggering full page reloads.
      configPlugin,
      studioEnvPlugin(options.scheduleRestart),
      indexSelectorsPlugin(options.dirname, options.indexManifest),
      // The host's theme joins the project's style.css in the page's one build.
      hostStylesheetPlugin(options.dirname, hostStylesheet),
      phBundledPackagesPlugin({
        packages: localPackagesFromConfig,
        projectRoot: options.dirname,
      }),
      // Dev-only: rewrite the importmap to Vite's pre-bundled React so Connect
      // and CDN editors share one instance (build uses reactSelfHostPlugin).
      devReactImportmapPlugin(options.dirname, mountedRoutesDir),
      // Dev-only: serve the reactor SharedWorker bundle (built lazily) at the
      // stable URL the tab probes, and the local packages' model bundles;
      // production builds emit both in `ph connect build`.
      reactorWorkerDevPlugin(options.dirname, {
        packages: phConfig.packages,
      }),
      // The project's routes beside Connect's; ahead of react().
      ...routes.plugins,
      ...plugins,
      // Externalize React so Connect + CDN editors share one instance via the
      // import map (reactSelfHostPlugin URLs); also rewrites external require().
      // Production vendor builds additionally externalize the shared package
      // set — the Connect app's own imports of them resolve through the
      // import map at runtime instead of being bundled.
      //
      // The externals are the vendor's *published* specifiers, not a static
      // list: the vendor drops entries whose package is not installed in the
      // project, and never publishes the bare `@powerhousedao/shared` root.
      // Externalizing a specifier the import map has no entry for leaves a
      // bare specifier in the chunk, and the browser kills it with "Failed to
      // resolve module specifier". Taking the keys keeps the two in step by
      // construction — the dev plugin matches on the same map.
      esmExternalRequirePlugin({
        external: [
          ...reactExternal,
          ...(options.vendor && mode === "production"
            ? Object.keys(options.vendor.imports)
            : []),
        ],
      }),
      // Build-only: emit the React family into the dist + static import map, so
      // React is self-hosted (not esm.sh). Dev React for non-prod/debug builds.
      reactSelfHostPlugin({
        dirname: options.dirname,
        dev: mode !== "production" || isDebug,
      }),
      // After the react map is injected: merge the production vendor's
      // specifier entries into that same import map.
      ...(options.vendor && mode === "production"
        ? [vendorImportMapPlugin({ imports: options.vendor.imports })]
        : []),
      connectFaviconPlugin({
        faviconPath,
      }),
      // Pre-paint theme boot in every emitted index.html (marker-idempotent
      // with the serve-time injection in the ph-clint connect proxy).
      connectThemeBootPlugin(),
      // Connect's prerendered app shell for the composition in #root, critical CSS inline.
      connectAppShellPlugin(options.dirname, {
        composition: servedConnect.composition,
        appName: servedConnect.branding?.appName ?? undefined,
        // With routes, the shell is the project's layout, rendered from its tree.
        routeAliases: routesDir ? routes.aliases : undefined,
        routesDir: routesDir || undefined,
        loader: projectLoader,
        hostStylesheet,
      }),
      // The project's loading image, installed-app icons and the meta tags
      // Connect's loaders read; ahead of the PWA plugins, which precache them.
      connectProjectBrandPlugin({
        loader: projectLoader,
        pwaIcons: offlineEnabled ? projectBrand.icons : undefined,
        favicons: projectFavicons,
        customShell,
      }),
      // Emits build-hash.json (the SPA's same-origin "is my build current?"
      // probe; must be served no-cache — see docker/nginx.conf.template).
      connectBuildHashPlugin(buildHash),
      // enforce: "post" — rewrites the placeholder base after all other
      // transforms have emitted their asset/chunk URLs.
      ...(options.dynamicBase ? [connectDynamicBasePlugin()] : []),
      // PWA / service worker last, so its precache manifest sees every emitted
      // asset (including the icons connectPwaIconsPlugin emits).
      pwaPlugins,
    ],
    worker: {
      format: "es",
      // Worker chunks are emitted by a separate Rolldown build, so the main
      // bundle's generateBundle never sees them. The worker instance both
      // rewrites the placeholder and prepends a prelude that resolves the base
      // in worker scope (forWorker) — the proxy only sets the global on the
      // main thread.
      ...(options.dynamicBase
        ? { plugins: () => [connectDynamicBasePlugin({ forWorker: true })] }
        : {}),
    },
    build: {
      sourcemap: true,
      // npm can nest privy's optional Solana peers out of its reach; vite
      // stubs them, so named imports from the stub must not fail the build.
      rolldownOptions: {
        shimMissingExports: true,
        output: {
          codeSplitting: { groups: connectRouterChunkGroups(routesDir) },
        },
      },
    },
  };
  return config;
}
