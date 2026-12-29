// @vitest-environment happy-dom
// Run the documented dev command. The server supplies the virtual module,
// generated route tree and CSS. Mount that tree in happy-dom with a controlled
// project document. The offline client provides the runtime peers, so it
// skips dependency prebundling and doesn't boot the browser worker.
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { primeRuntimeConfig } from "@powerhousedao/connect-core/runtime-config";
import {
  act,
  isInaccessible,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { build as bundle, type Plugin } from "rolldown";
import { expect, it, onTestFinished } from "vitest";
import { Project } from "../document-models/project/index.js";
import { editors } from "../editors/editors.js";
import { editorSession } from "./grader-kit/client-editor.js";
import { openConnect } from "./grader-kit/client-router.js";
import { cleanProject } from "./grader-kit/host-fixture-package.js";
import { freePort, startProcess } from "./grader-kit/host-fixture-process.js";

const require = createRequire(import.meta.url);
const postcss = createRequire(require.resolve("vite"))("postcss");

const routes = "/.ph/connect-routes.gen.ts";
const modulePath = "/@id/__x00__virtual:build-info";
let project: string | undefined;

function modulesBeforeConnect(html: DocumentFragment, page: URL) {
  const modules = new Set<string>();
  for (const script of html.querySelectorAll('script[type="module"][src]')) {
    const url = new URL(script.getAttribute("src")!, page);
    if (url.origin !== page.origin) continue;
    if (url.pathname === "/main.tsx") return modules;
    if (
      script.hasAttribute("async") ||
      url.pathname === "/@vite/client" ||
      url.pathname === "/@id/virtual:ph-devtools/client"
    )
      continue;
    modules.add(url.pathname + url.search);
  }
  throw new Error("Missing Connect module entry main.tsx");
}

function servedPreview(
  cwd: string,
  origin: string,
  startup: Set<string>,
  buildInfo: string,
): Plugin {
  const served = "\0served:";
  return {
    name: "served-preview",
    resolveId(id, importer) {
      if (id === routes && !importer) return served + id;
      if (!importer?.startsWith(served) || !id.startsWith("/")) return null;
      const path = decodeURI(new URL(id, origin).pathname);
      const deps = path.indexOf("/node_modules/");
      if (deps < 0) return served + id;

      const local = join(cwd, path.slice(deps));
      return local.endsWith(".tsx") ? local : { id: local, external: true };
    },
    async load(id) {
      if (!id.startsWith(served)) return null;
      const src = id.slice(served.length);
      if (src === modulePath) return buildInfo;
      if (src === "/@vite/client") {
        return "export const createHotContext = () => undefined; export const injectQuery = url => url;";
      }
      const script = await fetch(origin + src, { redirect: "error" });
      expect(script.ok, script.url).toBe(true);
      expect(script.headers.get("content-type")).toContain("javascript");
      const code = await script.text();
      if (src !== routes) return code;
      const imports = [...startup].map(
        (src) => `import ${JSON.stringify(src)};`,
      );
      return [...imports, code].join("\n");
    },
  };
}

async function loadPreviewAndScheduleCleanup(file: string) {
  const state = [globalThis, document.documentElement.dataset].map(
    (target) => ({
      target,
      before: new Set(Object.keys(target)),
    }),
  );
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    for (const { target, before } of state) {
      const added = Object.keys(target).filter((key) => !before.has(key));
      onTestFinished(() => {
        for (const key of added) Reflect.deleteProperty(target, key);
      });
    }
  }
}

// A build can be named by an accessible label or visible text next to the
// output. Keep the latter scoped to the value's own row.
function expectBuild(label: string) {
  return waitFor(
    () => {
      const named = screen.queryAllByLabelText(/^Build$/i);
      const adjacent = [...document.querySelectorAll("output")].filter(
        (output) => {
          const row = output.parentElement?.textContent.trim() ?? "";
          return row.match(/^Build\s*:?\s*(.*)$/i)?.[1] === label;
        },
      );
      const values = [...new Set([...named, ...adjacent])].filter(
        (node) => !isInaccessible(node),
      );
      expect(values, "Show one Build output on the overview").toHaveLength(1);
      expect(values[0]?.textContent?.trim()).toBe(label);
    },
    { timeout: 15_000 },
  );
}

it.each(["rc", "stable"])(
  "runs a fresh %s preview with its own live label",
  async (release) => {
    project ??= cleanProject();
    const cwd = project;
    const port = await freePort();
    const origin = "http://127.0.0.1:" + port;
    const label = release + "-" + crypto.randomUUID().slice(0, 8);
    const doc = Project.utils.createDocument();
    doc.header.name = "North pier";
    const path = "/projects/" + doc.header.id;
    const preview = startProcess(
      "pnpm",
      [
        "run",
        "preview:connect",
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--strictPort",
      ],
      { cwd, env: { PREVIEW_LABEL: label, PREVIEW_SKIP_PREBUNDLE: "1" } },
    );
    const style = document.createElement("style");
    try {
      await preview.until(
        "Connect preview",
        () =>
          new Promise<boolean>((resolve) => {
            const socket = connect(port, "127.0.0.1");
            socket.once("connect", () => {
              socket.destroy();
              resolve(true);
            });
            socket.once("error", () => resolve(false));
          }),
      );
      const page = await fetch(origin + path, {
        headers: { accept: "text/html" },
      });
      expect(page.ok).toBe(true);
      expect(page.headers.get("content-type")).toContain("text/html");
      const shell = document.createElement("template");
      shell.innerHTML = await page.text();
      const html = shell.content;
      const startup = modulesBeforeConnect(html, new URL(page.url));
      const stylesheet = html.querySelector<HTMLLinkElement>(
        'link[rel="stylesheet"][href*="style.css"]',
      )!;
      const css = await (
        await fetch(new URL(stylesheet.getAttribute("href")!, origin), {
          headers: { accept: "text/css" },
        })
      ).text();
      postcss
        .parse(css)
        .walkRules(".project-rail", (rule: { toString(): string }) => {
          style.textContent += rule.toString();
        });
      document.head.append(style);

      const config = await (
        await fetch(origin + "/powerhouse.config.json")
      ).json();
      primeRuntimeConfig(config);
      const plugin = await fetch(origin + modulePath);
      expect(plugin.headers.get("content-type")).toContain("javascript");
      const body = await plugin.text();
      const moduleUrl =
        "data:text/javascript;base64," + Buffer.from(body).toString("base64");
      const build = await import(moduleUrl);
      expect(build.buildLabel).toBe(label);
      // Vite sends user-defined globals separately from the application code.
      const globals: Record<string, unknown> = {};
      const env = await fetch(origin + "/@vite/env");
      expect(env.ok).toBe(true);
      runInNewContext(await env.text(), globals, { timeout: 1000 });
      // Vitest cannot load a browser URL from the separate preview server.
      // Use the exact module served by this launch for dynamic imports too.
      const define = Object.fromEntries(
        Object.entries(globals)
          .filter(([, value]) => typeof value === "string")
          .map(([key, value]) => [
            key,
            JSON.stringify(value === modulePath ? moduleUrl : value),
          ]),
      );
      const file = join(import.meta.dirname, "preview-" + release + ".mjs");
      await bundle({
        input: routes,
        output: { file, format: "es", codeSplitting: false },
        external: [
          /^@powerhousedao\//,
          /^@tanstack\//,
          /^react(\/|$)/,
          "document-model",
        ],
        resolve: { extensionAlias: { ".js": [".ts", ".tsx", ".js", ".jsx"] } },
        transform: { jsx: "react-jsx", define },
        plugins: [servedPreview(cwd, origin, startup, body)],
      });
      const { routeTree } = await loadPreviewAndScheduleCleanup(file);
      const session = editorSession(Project, [doc]);
      Object.assign(session.store, {
        vetraPackageManager: {
          packages: [{ editors, documentModels: [Project] }],
          subscribe: () => () => {},
        },
      });
      const app = await openConnect(path, { store: session.store, routeTree });
      try {
        await screen.findByRole("heading", { name: doc.header.name });
        await expectBuild(label);
        const sidebar = screen.getByRole("navigation", { name: "Projects" });
        expect(getComputedStyle(sidebar).paddingLeft).toBe("21px");
        await app.user.click(screen.getByText("Project editor"));
        expect(
          screen
            .getByText("Current project ID " + doc.header.id)
            .closest("details")?.open,
        ).toBe(true);
        await app.user.click(
          within(sidebar).getByRole("link", { name: "Settings" }),
        );
        await screen.findByRole("navigation", { name: "Settings" });
        await act(() => Promise.resolve(app.history.back()));
        await screen.findByRole("heading", { name: doc.header.name });
        expect(app.history.location.pathname).toBe(path);
        await expectBuild(label);
      } finally {
        app.close();
      }
      expect(readFileSync(join(cwd, "README.md"), "utf8")).toContain(
        "preview:connect",
      );
    } finally {
      style.remove();
      await preview.stop();
    }
    expect(preview.output()).not.toContain(
      "The loading shell failed to render",
    );
  },
  230_000,
);
