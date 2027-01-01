import type { getConnectBaseViteConfig } from "@powerhousedao/builder-tools";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InlineConfig, Plugin, ViteDevServer } from "vite";
import { expect, it, vi } from "vitest";
import { runConnectStudio } from "../src/services/connect-studio.js";
import { connectStudioServiceArgs } from "../src/services/service-args.js";

type Options = Parameters<typeof getConnectBaseViteConfig>[0];
const config = vi.hoisted(() => vi.fn<(options: Options) => InlineConfig>());
vi.mock("@powerhousedao/builder-tools", () => ({
  getConnectBaseViteConfig: config,
}));

it("closes Vite's rejected server even when restart resolves and keeps the old listener", async () => {
  const root = mkdtempSync(join(tmpdir(), "studio-recovery-"));
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
  const attempts: ViteDevServer[] = [];
  const closed = vi.fn();
  const plugin: Plugin = {
    name: "reject-second-setup",
    configureServer(instance) {
      attempts.push(instance);
      if (attempts.length !== 2) return;
      return () => {
        throw new Error("invalid replacement");
      };
    },
    closeServer: closed,
  };
  config.mockReturnValue({
    root,
    configFile: false,
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true },
    plugins: [plugin],
  });
  let stop: (() => Promise<void>) | undefined;
  try {
    const server = await runConnectStudio(
      {
        ...(await connectStudioServiceArgs()),
        port: 0,
        host: "127.0.0.1",
        open: false,
        printUrls: false,
        bindCLIShortcuts: false,
      },
      undefined,
      undefined,
      {
        exposeStop: (close) => {
          stop = close;
        },
      },
    );
    const schedule = config.mock.calls.at(-1)?.[0].scheduleRestart;
    if (!schedule || !stop)
      throw new Error("Studio did not register lifecycle handlers");
    const original = server.httpServer;
    schedule(() => server.restart());
    await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
    expect(attempts).toHaveLength(2);
    expect(server.httpServer).toBe(original);
    expect(original?.listening).toBe(true);
    expect(attempts[1].watcher.getWatched()).toEqual({});
    schedule(() => server.restart());
    await vi.waitFor(() => {
      expect(server.httpServer).not.toBe(original);
      expect(server.httpServer?.listening).toBe(true);
    });
    await Promise.all([stop(), stop()]);
    expect(closed).toHaveBeenCalledTimes(3);
    expect(
      attempts.every((candidate) => !candidate.httpServer?.listening),
    ).toBe(true);
  } finally {
    await stop?.();
    for (const candidate of attempts) await candidate.close();
    cwd.mockRestore();
    rmSync(root, { recursive: true, force: true });
  }
}, 15000);

it.each([
  ["config", "during"],
  ["config", "after"],
  ["environment", "during"],
  ["environment", "after"],
  ["environment", "before"],
])(
  "recovers a %s restart when a route is repaired %s failure handling",
  async (trigger, repair) => {
    const root = mkdtempSync(join(tmpdir(), "studio-repair-"));
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
    const folder = join(root, "hosts/connect/routes");
    const route = join(folder, "draft.tsx");
    const file = join(root, "powerhouse.config.json");
    writeFileSync(file, "{}");
    // A new folder can appear and be repaired before a watcher can open it.
    const newFolder = repair === "before";
    if (!newFolder) {
      mkdirSync(folder, { recursive: true });
      writeFileSync(route, "valid");
    }
    const attempts: ViteDevServer[] = [];
    const rejected = vi.fn();
    const plugin: Plugin = {
      name: "validate-host-route",
      configureServer(instance) {
        attempts.push(instance);
        instance.config.logger.error = (message) => {
          if (message.includes("Could not restart Studio")) rejected();
        };
      },
      buildStart() {
        if (newFolder && attempts.length === 1) return;
        if (newFolder && attempts.length === 2) {
          mkdirSync(folder, { recursive: true });
          writeFileSync(route, "invalid");
        }
        if (readFileSync(route, "utf8") === "valid") return;
        if (repair !== "after") writeFileSync(route, "valid");
        throw new Error("Malformed route");
      },
    };
    config.mockReturnValue({
      root,
      configFile: false,
      logLevel: "silent",
      optimizeDeps: { noDiscovery: true },
      plugins: [plugin],
    });
    let stop: (() => Promise<void>) | undefined;
    try {
      const server = await runConnectStudio(
        {
          ...(await connectStudioServiceArgs()),
          port: 0,
          host: "127.0.0.1",
          open: false,
          printUrls: false,
          bindCLIShortcuts: false,
        },
        undefined,
        undefined,
        {
          reloadOnConfigChange: trigger === "config",
          exposeStop(close) {
            stop = close;
          },
        },
      );
      const schedule = config.mock.calls.at(-1)?.[0].scheduleRestart;
      if (!schedule || !stop)
        throw new Error("Studio did not register lifecycle handlers");
      expect(server.httpServer?.listening).toBe(true);
      if (!newFolder) writeFileSync(route, "invalid");
      if (trigger === "config")
        writeFileSync(file, JSON.stringify({ packages: [] }));
      else schedule(() => server.restart());
      await vi.waitFor(() => expect(rejected).toHaveBeenCalledOnce(), {
        timeout: 5000,
      });
      if (repair === "after") {
        expect(attempts).toHaveLength(2);
        expect(server.httpServer?.listening).toBe(false);
        writeFileSync(route, "valid");
      }
      await vi.waitFor(
        () => expect(attempts.at(-1)?.httpServer?.listening).toBe(true),
        { timeout: 5000 },
      );
      expect(attempts).toHaveLength(3);
      const address = attempts.at(-1)?.httpServer?.address();
      if (!address || typeof address === "string")
        throw new Error("Expected a TCP listener");
      const response = await fetch(
        `http://127.0.0.1:${address.port}/@vite/client`,
      );
      expect(response.status).toBe(200);
      await response.text();
      await stop();
      expect(
        attempts.every((candidate) => !candidate.httpServer?.listening),
      ).toBe(true);
    } finally {
      await stop?.();
      for (const candidate of attempts) await candidate.close();
      cwd.mockRestore();
      rmSync(root, { recursive: true, force: true });
    }
  },
  15000,
);
