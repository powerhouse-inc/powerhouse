import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createServer, type Plugin, type ViteDevServer } from "vite";
import { studioEnvPlugin } from "./studio-env.js";

const retry = { timeout: 10_000 };
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ph-studio-env-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function start(
  observer: Plugin,
  listen = false,
  project = root,
  scheduleRestart?: Parameters<typeof studioEnvPlugin>[0],
) {
  return createServer({
    root: project,
    base: "/studio/",
    configFile: false,
    logLevel: "silent",
    server: listen
      ? { host: "127.0.0.1", port: 0 }
      : { middlewareMode: true, ws: false },
    optimizeDeps: { noDiscovery: true },
    plugins: [studioEnvPlugin(scheduleRestart), observer],
  });
}

it(
  "detects a save after Vite reads the environment but before setup",
  async () => {
    const env = join(root, ".env");
    writeFileSync(env, "VITE_STUDIO_RESTART=before");
    let edited = false;
    const server = await start({
      name: "edit-during-config",
      configResolved: {
        order: "pre",
        handler(config) {
          if (edited) return;
          expect(config.env.VITE_STUDIO_RESTART).toBe("before");
          edited = true;
          writeFileSync(env, "VITE_STUDIO_RESTART=after");
        },
      },
    });
    try {
      await vi.waitFor(() => {
        expect(server.config.env.VITE_STUDIO_RESTART).toBe("after");
      }, retry);
    } finally {
      await server.close();
    }
  },
  retry.timeout * 2,
);

it(
  "waits for the entire set of environment files to settle",
  async () => {
    const boots: unknown[] = [];
    const server = await start({
      name: "record-studio-environments",
      configureServer(instance) {
        boots.push(instance.config.env.VITE_STUDIO_RESTART);
      },
    });
    try {
      for (const [i, file] of [
        ".env",
        ".env.local",
        ".env.development",
        ".env.development.local",
      ].entries()) {
        if (i) await delay(45);
        writeFileSync(join(root, file), "VITE_STUDIO_RESTART=" + i);
      }
      await vi.waitFor(() => {
        expect(server.config.env.VITE_STUDIO_RESTART).toBe("3");
      }, retry);
      expect(boots).toEqual([undefined, "3"]);
    } finally {
      await server.close();
    }
  },
  retry.timeout * 2,
);

it(
  "keeps Vite from restarting on a save, including with a lowercase Windows drive",
  async () => {
    const events: string[] = [];
    const project = root.replace(/^[A-Z]:/, (drive) => drive.toLowerCase());
    const env = join(root, ".env");
    writeFileSync(env, "VITE_STUDIO_RESTART=before");
    const server = await start(
      {
        name: "observe-vite-environment-events",
        configureServer(instance) {
          instance.watcher.on("all", (_, file) => {
            if (file.endsWith(".env")) events.push(file);
          });
        },
      },
      false,
      project,
    );
    try {
      writeFileSync(env, "VITE_STUDIO_RESTART=after");
      await vi.waitFor(() => {
        expect(server.config.env.VITE_STUDIO_RESTART).toBe("after");
      }, retry);
      expect(events).toEqual([]);
    } finally {
      await server.close();
    }
  },
  retry.timeout * 2,
);

it(
  "discards a scheduled reload after Studio replaces its server",
  async () => {
    const queued = Promise.withResolvers<() => Promise<void>>();
    const configureServer = vi.fn();
    const server = await start(
      { name: "record-boots", configureServer },
      false,
      root,
      queued.resolve,
    );
    try {
      writeFileSync(join(root, ".env"), "VITE_STUDIO_RESTART=changed");
      const restart = await queued.promise;
      await server.close();
      await restart();
      expect(configureServer).toHaveBeenCalledTimes(1);
    } finally {
      await server.close();
    }
  },
  retry.timeout,
);

it(
  "picks up the last environment edit while Studio is restarting",
  async () => {
    const first = join(root, ".env");
    const override = join(root, ".env.development.local");
    writeFileSync(first, "VITE_STUDIO_RESTART=before\n");
    const paused = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const boots: unknown[] = [];
    const server = await start({
      name: "hold-studio-restart",
      async configureServer(instance) {
        boots.push(instance.config.env.VITE_STUDIO_RESTART);
        if (boots.length === 2) {
          paused.resolve();
          await release.promise;
        }
      },
    });
    try {
      writeFileSync(first, "VITE_STUDIO_RESTART=first\n");
      await paused.promise;
      writeFileSync(override, "VITE_STUDIO_RESTART=last\n");
      release.resolve();
      await vi.waitFor(() => {
        expect(server.config.env.VITE_STUDIO_RESTART).toBe("last");
      }, retry);
      rmSync(override);
      await vi.waitFor(() => {
        expect(server.config.env.VITE_STUDIO_RESTART).toBe("first");
      }, retry);
      expect(boots).toEqual(["before", "first", "last", "first"]);
    } finally {
      release.resolve();
      await server.close();
    }
  },
  retry.timeout * 3,
);

function ready(server: ViteDevServer) {
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error("Studio is not listening");
  return new Promise<boolean>((resolve) => {
    const socket = new WebSocket(url.replace(/^http/, "ws"), "vite-ping");
    socket.onopen = () => {
      socket.close();
      resolve(true);
    };
    socket.onerror = () => resolve(false);
  });
}

it(
  "keeps the working server ready and ignores a rejected replacement's environment",
  async () => {
    const env = join(root, ".env");
    const queued: (() => Promise<void>)[] = [];
    const rejected: ViteDevServer[] = [];
    writeFileSync(env, "VITE_STUDIO_RESTART=before");
    const server = await start(
      {
        name: "reject-setup",
        configureServer(instance) {
          if (instance.config.env.VITE_STUDIO_RESTART !== "invalid") return;
          rejected.push(instance);
          return () => {
            throw new Error("invalid env");
          };
        },
      },
      true,
      root,
      (restart) => queued.push(restart),
    );
    try {
      await server.listen();
      writeFileSync(env, "VITE_STUDIO_RESTART=invalid");
      await vi.waitFor(() => expect(queued).toHaveLength(1), retry);
      await queued[0]();
      expect(rejected).toHaveLength(1);
      expect(server.config.env.VITE_STUDIO_RESTART).toBe("before");
      expect.soft(await ready(server)).toBe(true);

      writeFileSync(env, "VITE_STUDIO_RESTART=corrected");
      await vi.waitFor(() => expect(queued.length).toBeGreaterThan(1), retry);
      await queued[1]();
      await delay(350);
      expect(queued).toHaveLength(2);
      expect(server.config.env.VITE_STUDIO_RESTART).toBe("corrected");
      expect(await ready(server)).toBe(true);
    } finally {
      await server.close();
      for (const instance of rejected) await instance.close();
    }
  },
  retry.timeout * 3,
);

it(
  "keeps the tab waiting while the next Studio server loads the environment",
  async () => {
    const env = join(root, ".env");
    writeFileSync(env, "VITE_STUDIO_RESTART=before\n");
    const paused = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const server = await start(
      {
        name: "pause-studio-setup",
        async configureServer(instance) {
          if (instance.config.env.VITE_STUDIO_RESTART === "after") {
            paused.resolve();
            await release.promise;
          }
        },
      },
      true,
    );
    try {
      await server.listen();
      expect(await ready(server)).toBe(true);
      writeFileSync(env, "VITE_STUDIO_RESTART=after\n");
      await paused.promise;
      expect(await ready(server)).toBe(false);
      release.resolve();
      await vi.waitFor(async () => {
        expect(server.config.env.VITE_STUDIO_RESTART).toBe("after");
        expect(await ready(server)).toBe(true);
      }, retry);
    } finally {
      release.resolve();
      await server.close();
    }
  },
  retry.timeout * 2,
);
