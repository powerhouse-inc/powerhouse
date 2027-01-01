import { realpathSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { resolve } from "node:path";
import type { Duplex } from "node:stream";
import type { Environment, Plugin, ResolvedConfig, UserConfig } from "vite";
import { fileVersion as version } from "@powerhousedao/shared/clis/real-paths";
import type { IConnectOptions } from "../types.js";

// The native path resolver keeps a separate alias cache across HMR. Reload
// configuration inputs together, including inherited paths seen by discovery.
const configInputs = new WeakMap<
  Environment,
  (file: string, initial: string) => void
>();
export function trackStudioConfig(
  environment: Environment,
  file: string,
  initial: string,
) {
  configInputs.get(environment)?.(file, initial);
}

function restartFiles(config: UserConfig | ResolvedConfig, mode: string) {
  if (config.server?.watch === null || config.server?.hmr === false) return [];
  // Vite resolves a relative envDir against the physical root by default.
  let root = resolve(config.root || ".");
  if (!config.resolve?.preserveSymlinks) {
    try {
      // Match Vite's drive casing and expansion of Windows short names.
      root = realpathSync.native(root);
    } catch {
      // As in Vite, keep the requested path when the root is missing.
    }
  }
  const files = config.resolve?.tsconfigPaths
    ? [resolve(root, "tsconfig.json")]
    : [];
  if (
    config.envDir === false ||
    ("envFile" in config && config.envFile === false)
  )
    return files;
  const dir = resolve(root, config.envDir ?? ".");
  return [
    ...files,
    ...[".env", ".env.local", `.env.${mode}`, `.env.${mode}.local`].map(
      (name) => resolve(dir, name),
    ),
  ];
}

// Vite's watcher normally groups atomic writes over a 100 ms window.
// Use one quiet window for the whole set, including rename and deletion.
const settleMs = 100;

// Vite queues another restart for every update during startup. A tab can
// start reloading between restarts and lose its connection to both servers.
export function studioEnvPlugin(
  scheduleRestart?: IConnectOptions["scheduleRestart"],
): Plugin {
  const close = new WeakMap<Environment, () => void>();
  return {
    name: "ph-studio-env",
    apply: "serve",
    config: {
      order: "post",
      handler(config, { mode }) {
        const files = restartFiles(config, mode);
        if (!files.length) return;
        // Record this on each config, before Vite loads the files. A plugin
        // instance can serve several roots and overlapping restarts.
        return {
          phStudioRestartVersion: version(files),
          server: {
            watch: {
              ignored: [(file: string) => files.includes(resolve(file))],
            },
          },
        };
      },
    },
    configureServer(server) {
      const config: ResolvedConfig & { phStudioRestartVersion?: string } =
        server.config;
      const files = restartFiles(config, config.mode);
      const initial = config.phStudioRestartVersion;
      if (!files.length || initial === undefined) return;
      let current = initial;
      let ready = initial;
      let closed = false;
      let timer: NodeJS.Timeout | undefined;
      let sample = initial;
      function poll() {
        const next = version(files);
        // Two identical samples a quiet window apart. An alias parent can
        // change before an asynchronous watcher has even taken its first stat.
        if (sample !== next) {
          sample = next;
          return;
        }
        if (current === next || closed) return;
        current = next;
        const restart = async () => {
          if (closed) return;
          try {
            await server.restart();
          } finally {
            // If Vite rejects the new config it keeps the existing server.
            // Reconnect to it until the next edit.
            ready = next;
          }
        };
        if (scheduleRestart) return scheduleRestart(restart);
        void restart().catch((error: unknown) => {
          config.logger.error(
            `[connect] Could not restart Studio: ${String(error)}`,
          );
        });
      }
      const environment = server.environments.client;
      configInputs.set(environment, (file, baseline) => {
        if (closed || files.includes(file)) return;
        files.push(file);
        current += "|" + baseline;
        ready += "|" + baseline;
        sample += "|" + baseline;
      });
      return () => {
        // Vite's client retries this readiness probe before it reloads. An
        // edit during setup can already require another restart at listen().
        const { httpServer } = server;
        function checkReady(request: IncomingMessage, socket: Duplex) {
          if (
            request.headers["sec-websocket-protocol"] === "vite-ping" &&
            version(files) !== ready
          )
            socket.destroy();
        }
        function detach() {
          httpServer?.off("listening", watch);
          httpServer?.off("error", watch);
        }
        function watch() {
          detach();
          httpServer?.prependListener("upgrade", checkReady);
          poll();
          timer = setInterval(poll, settleMs).unref();
        }
        // A later configureServer hook can still reject this candidate. Only
        // a server that reached listen should own file watchers. A failed
        // buildStart also needs the next edit so that Vite can recover.
        if (httpServer && !httpServer.listening) {
          httpServer.once("listening", watch);
          httpServer.once("error", watch);
        } else watch();
        close.set(environment, () => {
          configInputs.delete(environment);
          closed = true;
          detach();
          clearInterval(timer);
          httpServer?.off("upgrade", checkReady);
        });
      };
    },
    closeBundle() {
      close.get(this.environment)?.();
    },
  };
}
