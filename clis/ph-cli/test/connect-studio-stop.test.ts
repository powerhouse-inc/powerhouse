import type * as NodeFs from "node:fs";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getConnectBaseViteConfig } from "@powerhousedao/builder-tools";
import { createServer, type ViteDevServer } from "vite";
import { runConnectStudio } from "../src/services/connect-studio.js";
import { connectStudioServiceArgs } from "../src/services/service-args.js";

/** What a runner's handle needs of Studio once it reloads on a config change:
 * a stop that reaches the watcher and whichever server is current. vite and
 * the Connect config are mocked; no server starts. */

vi.mock("vite", () => ({
  createServer: vi.fn(),
  mergeConfig: (base: object, over: object) => ({ ...base, ...over }),
}));
vi.mock("@powerhousedao/builder-tools", () => ({
  getConnectBaseViteConfig: vi.fn(() => ({})),
}));

// A late config event could trigger a retry on its own. Silence both
// watchers for the lost-event cases and observe cleanup on real handles.
const silent = vi.hoisted(() => ({
  root: "",
  config: undefined as (() => void) | undefined,
  routes: new Set<NodeFs.FSWatcher>(),
}));
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof NodeFs>();
  return {
    ...fs,
    watch(...args: Parameters<typeof fs.watch>) {
      const watcher = fs.watch(...args);
      if (silent.root) {
        watcher.removeAllListeners("change");
        if (args[0] === silent.root) {
          const listener = args[1];
          silent.config = () => listener("change", "powerhouse.config.json");
        } else {
          silent.routes.add(watcher);
          watcher.once("close", () => silent.routes.delete(watcher));
        }
      }
      return watcher;
    },
  };
});

const fakeServer = () => ({
  listen: vi.fn().mockResolvedValue(undefined),
  close: vi.fn().mockResolvedValue(undefined),
  printUrls: vi.fn(),
  bindCLIShortcuts: vi.fn(),
  config: { logger: { info: vi.fn(), error: vi.fn() } },
});

// Past the service's debounce, with room for the watcher's event.
const SETTLE_MS = 1_000;
const WAIT_MS = 10_000;

const cleanups: (() => void)[] = [];
afterEach(() => {
  silent.root = "";
  silent.config = undefined;
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  vi.restoreAllMocks();
});

function makeProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "studio-stop-"));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  writeConfig(dir, "one");
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  return dir;
}

function writeConfig(dir: string, appName: string) {
  writeFileSync(
    join(dir, "powerhouse.config.json"),
    JSON.stringify({ packages: [], connect: { branding: { appName } } }),
  );
}

async function startStudio(
  reloadOnConfigChange: boolean,
  first = fakeServer(),
  routes?: string | false,
) {
  const servers: ReturnType<typeof fakeServer>[] = [];
  vi.mocked(createServer).mockReset();
  vi.mocked(createServer).mockImplementation(() => {
    const server = servers.length === 0 ? first : fakeServer();
    servers.push(server);
    return Promise.resolve(server as unknown as ViteDevServer);
  });
  const restartWith = vi.fn((start: () => Promise<ViteDevServer>) => start());
  const studio: { stop?: () => Promise<void> } = {};
  await runConnectStudio(
    {
      ...(await connectStudioServiceArgs()),
      printUrls: false,
      bindCLIShortcuts: false,
    },
    undefined,
    undefined,
    {
      reloadOnConfigChange,
      routes,
      restartWith,
      exposeStop: (stop) => {
        studio.stop = stop;
      },
    },
  );
  const { stop } = studio;
  if (!stop) throw new Error("Studio handed over no stop");
  const scheduleRestart = vi
    .mocked(getConnectBaseViteConfig)
    .mock.calls.at(-1)?.[0].scheduleRestart;
  if (!scheduleRestart)
    throw new Error("Studio did not register its restart queue");
  return { servers, restartWith, stop, scheduleRestart };
}

describe("runConnectStudio — the stop it hands over", () => {
  it.each([true, false])(
    "waits for a running environment reload and discards queued ones with config watching %s",
    async (watchConfig) => {
      makeProject();
      const { servers, scheduleRestart, stop } = await startStudio(watchConfig);
      const entered = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      const order: string[] = [];
      servers[0].close.mockImplementation(() => {
        order.push("closed");
        return Promise.resolve();
      });
      scheduleRestart(async () => {
        entered.resolve();
        await release.promise;
        order.push("reloaded");
      });
      await entered.promise;
      const queued = vi.fn(() => Promise.resolve());
      scheduleRestart(queued);
      const stopping = stop();
      release.resolve();
      await stopping;
      expect(order).toEqual(["reloaded", "closed"]);
      expect(queued).not.toHaveBeenCalled();
    },
  );

  it("rejects a failed first start once and releases the server and queued work", async () => {
    makeProject();
    const first = fakeServer();
    const queued = vi.fn(() => Promise.resolve());
    first.listen.mockImplementation(() => {
      const options = vi
        .mocked(getConnectBaseViteConfig)
        .mock.calls.at(-1)?.[0];
      options?.scheduleRestart?.(queued);
      return Promise.reject(new Error("build failed"));
    });
    await expect(startStudio(false, first)).rejects.toThrow("build failed");
    expect(first.close).toHaveBeenCalledOnce();
    expect(queued).not.toHaveBeenCalled();
  });

  it.each(["before", "after"])(
    "recovers when a bad config is undone after the wrapper failed %s starting its server",
    async (when) => {
      const dir = makeProject();
      const { servers, restartWith, stop } = await startStudio(true);
      restartWith.mockImplementationOnce(async (start) => {
        if (when === "after") await start();
        throw new Error("invalid config");
      });
      try {
        writeConfig(dir, "bad");
        await vi.waitFor(
          () => expect(servers[0].config.logger.error).toHaveBeenCalled(),
          { timeout: WAIT_MS },
        );
        if (when === "after") expect(servers[1].close).toHaveBeenCalledOnce();
        writeConfig(dir, "one");
        await vi.waitFor(() => expect(restartWith).toHaveBeenCalledTimes(2), {
          timeout: WAIT_MS,
        });
        expect(servers.at(-1)?.listen).toHaveBeenCalledOnce();
        expect(servers.at(-1)?.close).not.toHaveBeenCalled();
      } finally {
        await stop();
      }
      expect(servers.at(-1)?.close).toHaveBeenCalledOnce();
    },
    WAIT_MS * 2,
  );

  it(
    "observes config replacements and repairs without native events or routes",
    async () => {
      const dir = makeProject();
      silent.root = dir;
      const { servers, restartWith, stop } = await startStudio(
        true,
        fakeServer(),
        false,
      );
      restartWith.mockRejectedValueOnce(new Error("invalid config"));
      try {
        await sleep(SETTLE_MS);
        writeConfig(dir, "bad");
        await vi.waitFor(
          () => expect(servers[0].config.logger.error).toHaveBeenCalledOnce(),
          { timeout: WAIT_MS },
        );
        silent.config?.();
        await sleep(SETTLE_MS);
        expect(restartWith).toHaveBeenCalledOnce();
        writeConfig(dir, "one");
        await vi.waitFor(() => expect(restartWith).toHaveBeenCalledTimes(2), {
          timeout: WAIT_MS,
        });
        expect(servers[1].listen).toHaveBeenCalledOnce();
      } finally {
        await stop();
      }
      writeConfig(dir, "after stop");
      await sleep(SETTLE_MS);
      expect(servers[1].close).toHaveBeenCalledOnce();
      expect(restartWith).toHaveBeenCalledTimes(2);
    },
    WAIT_MS * 3,
  );

  it.each([undefined, "custom/routes"])(
    "retries a failed replacement when its %s routes are repaired silently",
    async (routes) => {
      const dir = makeProject();
      const folder = join(dir, routes ?? "hosts/connect/routes", "nested");
      silent.root = dir;
      mkdirSync(folder, { recursive: true });
      const route = join(folder, "task.tsx");
      writeFileSync(route, "invalid");
      const { servers, restartWith, stop } = await startStudio(
        true,
        fakeServer(),
        routes,
      );
      restartWith.mockImplementationOnce(async (start) => {
        await start();
        throw new Error("Malformed route");
      });
      try {
        writeConfig(dir, "changed");
        await vi.waitFor(
          () => expect(servers[0].config.logger.error).toHaveBeenCalled(),
          { timeout: WAIT_MS },
        );
        expect(servers[1].close).toHaveBeenCalledOnce();
        expect(silent.routes.size).toBe(1);
        // A delayed duplicate config event and generated files are not repairs.
        if (!silent.config) throw new Error("Expected a config watcher");
        silent.config();
        mkdirSync(join(folder, ".ph"));
        writeFileSync(join(folder, ".ph", "generated.ts"), "ignored");
        await sleep(SETTLE_MS);
        expect(restartWith).toHaveBeenCalledOnce();
        writeFileSync(route, "healthy");
        await vi.waitFor(() => expect(restartWith).toHaveBeenCalledTimes(2), {
          timeout: WAIT_MS,
        });
        expect(servers[2].listen).toHaveBeenCalledOnce();
        writeFileSync(route, "later edit");
        await sleep(SETTLE_MS);
        expect(restartWith).toHaveBeenCalledTimes(2);
        expect(silent.routes.size).toBe(0);
      } finally {
        await stop();
      }
      expect(servers.at(-1)?.close).toHaveBeenCalledOnce();
    },
    WAIT_MS * 2,
  );

  it(
    "sees a silent repair before the new routes folder can be watched",
    async () => {
      const dir = makeProject();
      silent.root = dir;
      const folder = join(dir, "hosts/connect/routes");
      const file = join(folder, "draft.tsx");
      const { servers, restartWith, stop } = await startStudio(true);
      servers[0].close.mockImplementationOnce(() => {
        mkdirSync(folder, { recursive: true });
        writeFileSync(file, "invalid");
        return Promise.resolve();
      });
      restartWith.mockImplementationOnce(async (start) => {
        await start();
        writeFileSync(file, "repaired");
        throw new Error("Malformed route");
      });
      try {
        writeConfig(dir, "changed");
        await vi.waitFor(() => expect(restartWith).toHaveBeenCalledTimes(2), {
          timeout: WAIT_MS,
        });
        expect(servers[1].close).toHaveBeenCalledOnce();
        expect(servers[2].listen).toHaveBeenCalledOnce();
      } finally {
        await stop();
      }
    },
    WAIT_MS * 2,
  );

  it.each(["repair", "stop", "environment"])(
    "handles %s after Vite replaced the listener but failed to start it",
    async (action) => {
      const dir = makeProject();
      if (action === "stop") silent.root = dir;
      const folder = join(dir, "hosts/connect/routes");
      mkdirSync(folder, { recursive: true });
      const file = join(folder, "draft.tsx");
      writeFileSync(file, "invalid");
      const httpServer = { listening: true };
      const restart = vi.fn(() => {
        httpServer.listening = true;
        return Promise.resolve();
      });
      const first = Object.assign(fakeServer(), { httpServer, restart });
      const { scheduleRestart, stop } = await startStudio(false, first);
      try {
        scheduleRestart(() => {
          first.config = { ...first.config };
          httpServer.listening = false;
          return Promise.reject(new Error("Malformed route"));
        });
        await vi.waitFor(
          () => expect(first.config.logger.error).toHaveBeenCalled(),
          { timeout: WAIT_MS },
        );
        if (action === "stop") {
          expect(silent.routes.size).toBe(1);
          await stop();
        }
        if (action === "environment") {
          scheduleRestart(restart);
          await vi.waitFor(() => expect(restart).toHaveBeenCalledOnce());
        }
        writeFileSync(file, "repaired");
        if (action === "repair")
          await vi.waitFor(() => expect(restart).toHaveBeenCalledOnce(), {
            timeout: WAIT_MS,
          });
        else await sleep(SETTLE_MS);
        if (action === "stop") expect(silent.routes.size).toBe(0);
        expect(restart).toHaveBeenCalledTimes(action === "stop" ? 0 : 1);
      } finally {
        await stop();
      }
      expect(first.close).toHaveBeenCalledOnce();
    },
    WAIT_MS * 2,
  );

  it("closes the server a config change started, and ends the watching", async () => {
    const dir = makeProject();
    const { servers, restartWith, stop } = await startStudio(true);
    expect(servers).toHaveLength(1);
    expect(restartWith).not.toHaveBeenCalled();

    writeConfig(dir, "two");
    await vi.waitFor(() => expect(servers).toHaveLength(2), {
      timeout: WAIT_MS,
    });
    // The restart's start went through the caller's wrapper; the first did not.
    expect(restartWith).toHaveBeenCalledOnce();
    expect(servers[0].close).toHaveBeenCalledOnce();

    await stop();
    expect(servers[1].close).toHaveBeenCalledOnce();

    writeConfig(dir, "three");
    await sleep(SETTLE_MS);
    expect(servers).toHaveLength(2);
  });

  it("closes the first server when nothing replaced it", async () => {
    const dir = makeProject();
    const { servers, stop } = await startStudio(true);
    await stop();
    expect(servers[0].close).toHaveBeenCalledOnce();

    writeConfig(dir, "two");
    await sleep(SETTLE_MS);
    expect(servers).toHaveLength(1);
  });

  it("is the server's close without reloadOnConfigChange", async () => {
    makeProject();
    const { servers, stop } = await startStudio(false);
    await stop();
    expect(servers).toHaveLength(1);
    expect(servers[0].close).toHaveBeenCalledOnce();
  });
});
