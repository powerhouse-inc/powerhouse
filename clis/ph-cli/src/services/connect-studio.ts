import { getConnectBaseViteConfig } from "@powerhousedao/builder-tools";
import {
  resolveServedFiles,
  servedFilesStep,
} from "@powerhousedao/ph-run/connect-serve";
import {
  localSignInStep,
  type LocalSignInOptions,
  type LocalSignInStep,
} from "@powerhousedao/ph-run/local-sign-in";
import type { PluginEntryData } from "@powerhousedao/host-core";
import type { PHConnectRuntimeConfig } from "@powerhousedao/shared/clis";
import { fileVersion } from "@powerhousedao/shared/clis/real-paths";
import { readFileSync, watch } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { InlineConfig, Logger, Plugin, ViteDevServer } from "vite";
import { createServer, mergeConfig } from "vite";
import type { ConnectStudioArgs } from "../types.js";
import { buildStudioConnectOverride } from "../utils/cli-connect-override.js";
import { HOST_ROUTES_DIR } from "../utils/sync-connect-routes.js";
import { switchboardProxy } from "../utils/switchboard-proxy.js";
import { resolveConnectDevPlugins } from "./connect-dev-plugins.js";
import { readDevRun } from "./dev-run.js";

const CONFIG_FILE = "powerhouse.config.json";
const RELOAD_DEBOUNCE_MS = 200;
const RELOAD_POLL_MS = 500;
const IGNORED_ROUTES = /(?:^|[\\/])(?:\.ph|node_modules|\.git)(?:[\\/]|$)/;

export type ConnectStudioOptions = {
  routes?: string | false;
  cacheDir?: string;
  /** Starts a new dev server when powerhouse.config.json changes; the open tab reloads. */
  reloadOnConfigChange?: boolean;
  /** The switchboard origin whose paths this server proxies (runner.proxy). */
  proxy?: string;
  /** Files served by name, read against the working directory at each
   * request (runner.serveFiles), as the servers of a build serve them. */
  serveFiles?: Readonly<Record<string, string>>;
  /** Runs before a config change replaces the server, for a caller whose
   * override follows the config too. When it rejects, the server stays. */
  beforeRestart?: () => Promise<void>;
  /** Runs each restart's server start, for a caller that started the first
   * one inside a wrapper of its own. */
  restartWith?: (start: () => Promise<ViteDevServer>) => Promise<ViteDevServer>;
  /** Handed what stops Studio for good, before it resolves: the config
   * watcher and whichever server is current. The first server's own `close`
   * stops neither once a config change has replaced it. */
  exposeStop?: (stop: () => Promise<void>) => void;
  /** Sign-in by link: the loopback endpoint every server of this Studio
   * serves (F3d). One for all of them, so a code taken stays taken. */
  localSignIn?: Omit<LocalSignInOptions, "port" | "base">;
  /** Makes this a dev server with its dev-server plugins: the default ones
   * and `entries`, a host's `runner.devPlugins`, written at `where`. Without
   * it, none load. */
  devPlugins?: { entries: readonly PluginEntryData[]; where: string };
};

/** Where a dev server listens. */
function portOf(server: ViteDevServer | undefined): number | undefined {
  const address = server?.httpServer?.address();
  return typeof address === "object" && address ? address.port : undefined;
}

function readConfig(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    // Missing or mid-edit: nothing to compare yet.
    return undefined;
  }
}

// A route can be repaired before Vite rejects a replacement, including
// before the folder exists to watch. Take the baseline before teardown.
// Only a failed restart needs a watcher and periodic checks.
function routeRepairs(folder: string, retry: () => void) {
  let closed = false;
  const isClosed = () => closed;
  let watcher: ReturnType<typeof watch> | undefined;
  let poll: NodeJS.Timeout | undefined;
  let checking = false;
  let previous: Map<string, string>;

  async function scan() {
    const versions = new Map<string, string>();
    const dirs = [folder];
    for (const dir of dirs) {
      if (isClosed()) break;
      const entries = await readdir(dir, { withFileTypes: true }).catch(
        () => undefined,
      );
      if (!entries) {
        versions.set(dir, "unavailable");
        continue;
      }
      for (const entry of entries) {
        if (isClosed()) break;
        if (IGNORED_ROUTES.test(entry.name)) continue;
        const path = join(dir, entry.name);
        if (entry.isDirectory()) dirs.push(path);
        else if (/\.[cm]?[jt]sx?$/.test(entry.name)) {
          const info = await stat(path, { bigint: true }).catch(
            () => undefined,
          );
          versions.set(
            path,
            info
              ? [info.ino, info.size, info.mtimeNs, info.ctimeNs].join("/")
              : "unavailable",
          );
        }
      }
    }
    return versions;
  }

  async function check() {
    if (isClosed() || checking) return;
    checking = true;
    const next = await scan();
    checking = false;
    if (isClosed() || isDeepStrictEqual(next, previous)) return;
    previous = next;
    retry();
  }

  return {
    ready: scan().then((versions) => {
      previous = versions;
    }),
    start() {
      if (isClosed() || poll) return;
      try {
        watcher = watch(
          folder,
          { recursive: true, persistent: false },
          (_, file) => {
            if (!file || !IGNORED_ROUTES.test(file)) void check();
          },
        );
        watcher.on("error", () => watcher?.close());
      } catch {
        // A missing or locked directory can still be repaired.
      }
      poll = setInterval(() => void check(), RELOAD_POLL_MS).unref();
      void check();
    },
    close() {
      closed = true;
      clearInterval(poll);
      watcher?.close();
    },
  };
}

/** Resolves to the first dev server; with reloadOnConfigChange a config change replaces it. */
export async function runConnectStudio(
  args: ConnectStudioArgs,
  customLogger?: Logger,
  callerOverride?:
    | PHConnectRuntimeConfig
    | (() => PHConnectRuntimeConfig | undefined),
  {
    routes,
    cacheDir,
    reloadOnConfigChange,
    proxy,
    serveFiles,
    beforeRestart,
    restartWith,
    exposeStop,
    localSignIn,
    devPlugins,
  }: ConnectStudioOptions = {},
): Promise<ViteDevServer> {
  const { port, host, open, cors, strictPort, printUrls, bindCLIShortcuts } =
    args;
  const mode = "development";

  const dirname = process.cwd();
  const configFile = join(dirname, CONFIG_FILE);
  // Ahead of vite's own middlewares (its SPA fallback among them), under the
  // base vite serves at.
  const servedFiles: Plugin | undefined = serveFiles && {
    name: "ph:serve-files",
    configureServer(server) {
      server.middlewares.use(
        servedFilesStep(
          resolveServedFiles(serveFiles, dirname),
          server.config.base,
        ),
      );
    },
  };
  // Ahead of vite's CORS: it answers this computer's pages only. Made with
  // the first server and kept by the next ones.
  const current: { server?: ViteDevServer; step?: LocalSignInStep } = {};
  const signInPlugin: Plugin | undefined = localSignIn && {
    name: "ph:local-sign-in",
    configureServer(server) {
      // Vite can prepare a replacement while the original is serving. Its
      // live server follows a successful swap and survives a rejected one.
      if (portOf(current.server) === undefined) current.server = server;
      current.step ??= localSignInStep({
        ...localSignIn,
        base: server.config.base,
        port: () => portOf(current.server),
      });
      server.middlewares.use(current.step);
    },
  };
  const plugins = [
    ...(signInPlugin ? [signInPlugin] : []),
    ...(servedFiles ? [servedFiles] : []),
  ];

  // Resolved once: every restart serves the same plugin instances, so what a
  // plugin gave an open tab, such as a token, stays good.
  const devServerPlugins = devPlugins
    ? await resolveConnectDevPlugins({
        projectRoot: dirname,
        entries: devPlugins.entries,
        where: devPlugins.where,
        context: { projectRoot: dirname, run: () => readDevRun(dirname) },
      })
    : [];

  // Vite creates its own watchers before configureServer, but a later plugin
  // can fail before createServer returns. On restart Vite may also keep the
  // previous server and resolve normally. Track each candidate until adoption.
  let pending: Map<ViteDevServer["config"], ViteDevServer> | undefined;
  function remember(server: ViteDevServer) {
    pending?.set(server.config, server);
  }
  const owner: Plugin = {
    name: "ph:studio-owner",
    enforce: "pre",
    configureServer: { order: "pre", handler: remember },
  };
  async function startOrRestart(
    run: () => Promise<ViteDevServer>,
    previous?: ViteDevServer,
  ) {
    const candidates = new Map<ViteDevServer["config"], ViteDevServer>();
    pending = candidates;
    let live = previous;
    try {
      live = await run();
      return live;
    } finally {
      pending = undefined;
      for (const candidate of candidates.values()) {
        // The hook receives a proxy and Vite can swap its backing server.
        if (candidate.config !== live?.config) await candidate.close();
      }
    }
  }

  const start = async (first: boolean) => {
    const override =
      typeof callerOverride === "function" ? callerOverride() : callerOverride;
    const baseConfig = getConnectBaseViteConfig({
      mode,
      dirname,
      cliConnectOverride: buildStudioConnectOverride(args, override),
      routes,
      cacheDir,
      scheduleRestart,
    });
    const devServerConfig: InlineConfig = {
      // A restart reloads the open tab rather than opening another.
      server: {
        port,
        host,
        open: first && open,
        cors,
        strictPort,
        ...(proxy ? { proxy: switchboardProxy(proxy) } : {}),
      },
      customLogger,
      plugins: [...plugins, ...devServerPlugins],
    };
    const config: InlineConfig = mergeConfig(baseConfig, devServerConfig);
    config.plugins = [owner, ...(config.plugins ?? [])];
    const server = await createServer(config);
    remember(server);
    await server.listen();
    if (bindCLIShortcuts) server.bindCLIShortcuts({ print: first });
    return server;
  };

  let loaded = reloadOnConfigChange ? readConfig(configFile) : undefined;
  let checkedConfig: string | undefined;
  let inactive: ViteDevServer | undefined;
  let stopping: Promise<void> | undefined;
  const stopped = () => stopping !== undefined;
  // Vite replaces its listener during an environment reload. Closing the old
  // listener before that finishes would leave the replacement running.
  const launch = startOrRestart(() => start(true));
  // Only the caller receives a startup error. Work queued by a plugin while
  // starting needs a live server and must not reject a second promise.
  let active = launch.then(
    (server) => server,
    () => {
      current.step?.dispose();
      return undefined;
    },
  );
  function scheduleRestart(
    restart: (server: ViteDevServer) => Promise<ViteDevServer | void>,
  ) {
    if (stopped()) return;
    active = active.then(async (server) => {
      if (stopped() || !server) return server;
      if (server === inactive && restart !== reloadConfig) return server;
      try {
        if (restart !== reloadConfig) await prepareRepairs();
        if (stopped()) return server;
        const live = await startOrRestart(
          async () => (await restart(server)) ?? server,
          server,
        );
        if (server !== live || live.httpServer?.listening)
          stopWatchingRepairs();
        else repairs?.start();
        return live;
      } catch (error) {
        if (inactive !== server && server.httpServer?.listening)
          stopWatchingRepairs();
        else repairs?.start();
        server.config.logger.error(
          `[connect] Could not restart Studio: ${error instanceof Error ? error.message : String(error)}`,
        );
        return server;
      }
    });
  }

  const first = await launch;
  if (printUrls) first.printUrls();

  let repairs: ReturnType<typeof routeRepairs> | undefined;
  async function prepareRepairs() {
    if (stopped() || routes === false || repairs) return;
    repairs = routeRepairs(
      resolve(dirname, routes ?? HOST_ROUTES_DIR),
      queueRestart,
    );
    await repairs.ready;
  }
  function stopWatchingRepairs() {
    repairs?.close();
    repairs = undefined;
  }
  async function reloadConfig(server: ViteDevServer) {
    if (reloadOnConfigChange) checkedConfig = fileVersion([configFile]);
    const next = reloadOnConfigChange ? readConfig(configFile) : undefined;
    if (next === undefined || isDeepStrictEqual(next, loaded)) {
      // Vite swaps its listener before buildStart on an environment edit.
      // If that hook failed, retry in place and keep the environment watcher.
      if (repairs && server !== inactive && !server.httpServer?.listening)
        await server.restart();
      return;
    }
    server.config.logger.info(
      `[connect] ${CONFIG_FILE} changed; restarting Studio with it.`,
      { timestamp: true },
    );
    await beforeRestart?.();
    if (stopped()) return;
    // No config is live once the listener closes. Restoring the prior file
    // after a failed start must start a server even if its contents match.
    await prepareRepairs();
    if (stopped()) return;
    loaded = undefined;
    if (server !== inactive) {
      await server.close();
      inactive = server;
    }
    if (stopped()) return;
    const replacement = await (restartWith
      ? restartWith(() => start(false))
      : start(false));
    inactive = undefined;
    loaded = next;
    return replacement;
  }
  let timer: NodeJS.Timeout | undefined;
  const queueRestart = () => {
    if (stopped()) return;
    clearTimeout(timer);
    timer = setTimeout(() => scheduleRestart(reloadConfig), RELOAD_DEBOUNCE_MS);
  };
  let watcher: ReturnType<typeof watch> | undefined;
  let configPoll: NodeJS.Timeout | undefined;
  if (reloadOnConfigChange) {
    const checkConfig = () => {
      const version = fileVersion([configFile]);
      if (version === checkedConfig) return;
      // Deduplicate native and periodic observations of the same save, even
      // when a previously queued replacement is still starting.
      checkedConfig = version;
      queueRestart();
    };
    try {
      // Editors can replace the file, so watch its parent.
      watcher = watch(dirname, (_event, file) => {
        if (!file || file === CONFIG_FILE) checkConfig();
      }).unref();
      watcher.on("error", () => watcher?.close());
    } catch {
      // Keep observing the config if the native watcher is unavailable.
    }
    configPoll = setInterval(checkConfig, RELOAD_POLL_MS).unref();
  }
  exposeStop?.(() => {
    if (!stopping) {
      clearTimeout(timer);
      clearInterval(configPoll);
      watcher?.close();
      stopWatchingRepairs();
      current.step?.dispose();
      stopping = active.then((server) =>
        server !== inactive ? server?.close() : undefined,
      );
    }
    return stopping;
  });
  // Catch config edits made while the first server was starting.
  if (reloadOnConfigChange && !stopped()) queueRestart();
  return first;
}
