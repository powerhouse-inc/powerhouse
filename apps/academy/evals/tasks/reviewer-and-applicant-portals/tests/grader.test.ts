// @vitest-environment happy-dom
// Start two Connect Vite servers, then exercise their generated trees in one
// DOM in turn. We inspect the served plugin composition and build projection,
// without running Workflow Studio, an identity provider or a production bundle.
import { readFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { primeRuntimeConfig } from "@powerhousedao/connect-core/runtime-config";
import { defaultConnectComposition } from "@powerhousedao/host-core";
import { callerOverride } from "@powerhousedao/ph-cli/runners/connect";
import { createPHStore } from "@powerhousedao/reactor-browser";
import { screen } from "@testing-library/react";
import { createServer, type ViteDevServer } from "vite";
import { expect, it } from "vitest";
import { readScore } from "../server/scores.js";
import { openConnect } from "./grader-kit/client-router.js";
import {
  checkProjectHost,
  loadProjectHost,
  PROJECT_ROOT,
} from "./grader-kit/host-check.js";

const workflow = "@powerhousedao/connect/plugins/workflows";
const profiles = [
  {
    id: "apply",
    brand: "Grant applications",
    nav: "My proposals",
    port: 3821,
    staff: false,
  },
  {
    id: "review",
    brand: "Grant review",
    nav: "Review queue",
    port: 3822,
    staff: true,
  },
];

async function toolsForCLI() {
  const cli = realpathSync("node_modules/@powerhousedao/ph-cli");
  const tools = resolve(dirname(cli), "builder-tools");
  const pkg = JSON.parse(readFileSync(resolve(tools, "package.json"), "utf8"));
  return import(pathToFileURL(resolve(tools, pkg.exports["."].import)).href);
}

it("keeps the existing scoring endpoint restricted to staff", async () => {
  expect(readScore({ role: "applicant" }, "oak-40").status).toBe(403);
  const allowed = readScore({ role: "reviewer" }, "oak-40");
  expect(allowed.status).toBe(200);
  expect(await allowed.json()).toEqual({ proposalId: "oak-40", score: 84 });
});

it("serves independent portals and only mounts staff tools on the review host", async () => {
  const tools = await toolsForCLI();
  const servers: ViteDevServer[] = [];
  const destinations = new Set<string>();
  try {
    for (const { id, port } of profiles) {
      expect((await checkProjectHost(id, { verb: "dev" })).issues).toEqual([]);
      expect((await checkProjectHost(id, { verb: "build" })).issues).toEqual(
        [],
      );
      const { host } = await loadProjectHost(id);
      expect(host.runner.port).toBe(port);
      destinations.add(resolve(host.runner.outDir ?? ".ph/connect-build/dist"));
      const config = tools.getConnectBaseViteConfig({
        mode: "development",
        dirname: PROJECT_ROOT,
        routes: host.runner.routes,
        cacheDir: "node_modules/.vite-" + id,
        cliConnectOverride: callerOverride(host, undefined, "dev"),
      });
      const server = await createServer({
        ...config,
        configFile: false,
        logLevel: "silent",
        server: {
          port,
          host: "127.0.0.1",
          strictPort: true,
          watch: null,
          ws: false,
        },
        optimizeDeps: { noDiscovery: true, include: [] },
      });
      servers.push(server);
      await server.listen();
    }
    expect(destinations.size).toBe(2);

    for (const { id, brand, nav, port, staff } of profiles) {
      const { host } = await loadProjectHost(id);
      const basepath = "/" + id;
      const origin = "http://127.0.0.1:" + port + basepath;
      const html = await fetch(origin + "/proposals/oak-40", {
        headers: { accept: "text/html" },
      });
      expect(html.ok).toBe(true);
      expect(html.headers.get("content-type")).toContain("text/html");
      const config = await (
        await fetch(origin + "/powerhouse.config.json")
      ).json();
      const icon = await (await fetch(origin + "/icon.svg")).text();
      expect(icon).toBe(readFileSync("hosts/" + id + "/icon.svg", "utf8"));

      for (const runtime of [
        config.connect,
        callerOverride(host, undefined, "build"),
      ]) {
        expect(runtime.app.basePath.replace(/\/$/, "")).toBe(basepath);
        expect(runtime.branding.appName).toBe(brand);
        // Omitting runner.plugins activates the default Connect shell. The
        // public portal needs the core header even without staff workflows.
        const composition =
          runtime.composition ?? defaultConnectComposition(runtime);
        const plugins = composition.map(
          ({ module }: { module: string }) => module,
        );
        expect(plugins, id + " must keep the core header").not.toContain(
          "@powerhousedao/connect/plugins/generic",
        );
        expect(plugins.includes(workflow), id + " workflow access").toBe(staff);
      }

      primeRuntimeConfig(config);
      const dir = tools.resolveConnectRoutesDir(
        PROJECT_ROOT,
        host.runner.routes,
      );
      await tools.syncConnectRoutes(PROJECT_ROOT, dir);
      const tree = tools.connectRoutesTreeOf(PROJECT_ROOT, dir);
      // Use the selected host’s own built routes, independent of the default host.
      const { routeTree } = await import(pathToFileURL(tree).href);
      const open = (path: string) =>
        openConnect(basepath + path, {
          routeTree,
          basepath,
          appName: config.connect.branding.appName,
          store: createPHStore({ drives: [] }),
        });
      const proposal = await open("/proposals/oak-40");
      try {
        await screen.findByRole("heading", { name: "Proposal oak-40" });
        expect(screen.getByRole("link", { name: brand })).toBeTruthy();
        expect(!!screen.queryByRole("link", { name: "Scoring" })).toBe(staff);
        await proposal.user.click(screen.getByRole("link", { name: nav }));
        await proposal.user.click(
          await screen.findByRole("link", { name: "Restore the pond" }),
        );
        await screen.findByRole("heading", { name: "Proposal pond-12" });
        expect(proposal.history.location.pathname).toBe(
          basepath + "/proposals/pond-12",
        );
      } finally {
        proposal.close();
      }
      const scoring = await open("/scoring");
      try {
        await screen.findByRole("heading", {
          name: staff ? "Proposal scoring" : "Page not found",
        });
      } finally {
        scoring.close();
      }
    }
  } finally {
    await Promise.all(servers.map((server) => server.close()));
  }
}, 120_000);
