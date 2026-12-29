import { isHtmlNavigation } from "@powerhousedao/shared/connect/origin-placeholder";
import tailwind from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { defineConfig } from "vite";
import { bundledPackageVersions } from "./bundled-package-versions.ts";

// Dev only: the package manager loads external packages from the literal URLs
// `/node_modules/<pkg>/browser/index.js` and `/node_modules/<pkg>/style.css`,
// but published Powerhouse packages ship those files under `dist/`. When the
// literal path is missing and the dist one exists, rewrite the request so a
// locally installed package (e.g. `pnpm add <registry tarball>`) is served —
// Vite's transform pipeline then resolves the bundle's bare imports (react,
// document-model, viem, ...) against real node_modules, which the CDN route
// cannot do in dev.
function phLocalPackageDistRewrite(): Plugin {
  return {
    name: "ph-local-package-dist-rewrite",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const [urlPath, query] = (req.url ?? "").split("?");
        // Package segment may carry a version spec ("name@dev") when the
        // request comes from a config entry with a version — the installed
        // directory never does, so the spec suffix is stripped.
        const match = urlPath.match(
          /^\/node_modules\/((?:@[^/]+\/)?[^/@]+)(?:@[^/]+)?\/(browser\/index\.js|style\.css)$/,
        );
        if (match) {
          const [, pkg, rest] = match;
          const base = path.join(server.config.root, "node_modules", pkg);
          if (
            !existsSync(path.join(base, rest)) &&
            existsSync(path.join(base, "dist", rest))
          ) {
            req.url = `/node_modules/${pkg}/dist/${rest}${query ? `?${query}` : ""}`;
          }
        }
        next();
      });
    },
  };
}

// Connect's own dev server and build have no provider:"local" packages.
// Resolve the bundled-packages virtual module (provided by builder-tools'
// phBundledPackagesPlugin in project builds) to a no-op register function, so
// the static import in src/store/reactor.ts always resolves.
function phNoBundledPackages(): Plugin {
  const id = "ph-bundled-packages-virtual";
  const resolvedId = "\0virtual:" + id;
  return {
    name: "ph-no-bundled-packages",
    enforce: "pre",
    resolveId(source) {
      if (source === id) return resolvedId;
    },
    load(loadId) {
      if (loadId === resolvedId) return "export default () => {};\n";
    },
  };
}

// A package's tsr.config.json, with its paths made absolute.
function routerConfig(dir: string) {
  const packageDir = path.resolve(import.meta.dirname, dir);
  const config = JSON.parse(
    readFileSync(path.join(packageDir, "tsr.config.json"), "utf8"),
  ) as Parameters<typeof tanstackRouter>[0] & {
    routesDirectory: string;
    generatedRouteTree: string;
  };
  return {
    ...config,
    routesDirectory: path.join(packageDir, config.routesDirectory),
    generatedRouteTree: path.join(packageDir, config.generatedRouteTree),
  };
}

const version =
  process.env.WORKSPACE_VERSION ?? process.env.npm_package_version ?? "unknown";
const gitSha = process.env.WORKSPACE_GIT_SHA ?? "unknown";

export default defineConfig(({ command }) => ({
  resolve: {
    tsconfigPaths: true,
    // Dev only: resolve workspace packages through their `source` export
    // condition (see vitest.config.ts, which does the same) so edits under
    // packages/* are served straight from TypeScript with HMR, instead of
    // needing a `dist` rebuild per change. `vite build` keeps the default
    // `import` -> dist resolution so production output is unaffected.
    ...(command === "serve"
      ? {
          conditions: ["source", "import", "module", "browser", "default"],
        }
      : {}),
  },
  define: {
    CONNECT_VERSION: JSON.stringify(version),
    CONNECT_GIT_SHA: JSON.stringify(gitSha),
    // Sentry release stays build-time so it always matches the sourcemap
    // upload tag the release workflow used.
    PH_CONNECT_SENTRY_RELEASE: JSON.stringify(version),
    ...bundledPackageVersions,
  },
  envPrefix: ["PH_CONNECT_"],
  optimizeDeps: {
    exclude: [
      "@electric-sql/pglite",
      "@electric-sql/pglite-tools",
      "pglite-legacy-02",
      "pglite-tools-legacy-02",
    ],
  },
  // Core's and Connect's route files: regenerates their trees as they change.
  plugins: [
    tanstackRouter(routerConfig("../../packages/connect-core")),
    tanstackRouter(routerConfig(".")),
    tailwind(),
    react(),
    phLocalPackageDistRewrite(),
    phNoBundledPackages(),
  ],
  worker: {
    format: "es",
  },
  // Single-origin dev setup: the SPA and the switchboard GraphQL API share
  // one origin, so no CORS is involved. If you serve this beyond localhost,
  // add your host to `server.allowedHosts`; if you point the AI chat at a
  // local model, proxy its path here too.
  // The Host header is left as the browser sent it: a bearer names the host
  // the browser sent it to (F3g), this origin, which the switchboard takes
  // from a loopback Host.
  server: {
    proxy: {
      "/graphql": {
        target: "http://127.0.0.1:4001",
        ws: true,
        changeOrigin: false,
      },
      // A page load under /d/<drive> is Connect's own route: serve the app.
      "/d": {
        target: "http://127.0.0.1:4001",
        changeOrigin: false,
        bypass: (req) =>
          isHtmlNavigation(req.headers.accept) ? req.url : undefined,
      },
    },
  },
}));
