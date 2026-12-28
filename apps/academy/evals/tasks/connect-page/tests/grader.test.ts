// @vitest-environment happy-dom
// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It checks the connect host as `ph run connect` does,
// builds the host's route tree with the generator Connect builds it with
// (builder-tools' syncConnectRoutes, on the folder `runner.routes` names), and
// reads the route at /reading-lists from it: inside Connect's layout (`_app`),
// with the `staticData.nav` the sidebar lists (navRoutes in connect-core).
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  PROJECT_ROOT,
  checkProjectHost,
  loadProjectHost,
} from "./grader-kit/host-check.js";

import { checkLinks } from "./page.js";

const PATH = "/reading-lists";

type BuilderTools = {
  resolveConnectRoutesDir: (
    root: string,
    routes?: string | false,
  ) => string | undefined;
  syncConnectRoutes: (root: string, routesDir?: string) => Promise<void>;
  connectRoutesTreeOf: (root: string, routesDir: string) => string;
};

// ph-cli's own builder-tools, which the project reaches only through it: its
// sibling in pnpm's store. The package exports only an `import` condition.
async function builderTools(): Promise<BuilderTools> {
  const phCli = realpathSync(
    path.join(PROJECT_ROOT, "node_modules/@powerhousedao/ph-cli"),
  );
  const dir = path.join(path.dirname(phCli), "builder-tools");
  const manifest = JSON.parse(
    readFileSync(path.join(dir, "package.json"), "utf8"),
  );
  return import(
    pathToFileURL(path.join(dir, manifest.exports["."].import)).href
  );
}

/** The entries of one `interface <name> { "<key>": typeof <Var>; }`. */
function interfaceEntries(tree: string, name: string): Map<string, string> {
  const body = tree.match(
    new RegExp(`export interface ${name} \\{([\\s\\S]*?)\\n\\}`),
  )?.[1];
  const entries = new Map<string, string>();
  for (const [, key, variable] of (body ?? "").matchAll(
    /"([^"]+)":\s*typeof\s+(\w+)/g,
  )) {
    entries.set(key!, variable!.replace(/WithChildren$/, ""));
  }
  return entries;
}

/** The module a tree's route variable comes from. */
function moduleOf(tree: string, variable: string): string | undefined {
  const imported = tree.match(
    new RegExp(`const ${variable} =\\s*(\\w+)\\.update\\(`),
  )?.[1];
  if (!imported) return undefined;
  return tree.match(
    new RegExp(`import \\{ Route as ${imported} \\} from "([^"]+)"`),
  )?.[1];
}

const ROUTE_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mts", ".mjs"];

function routeFile(treeFile: string, specifier: string): string | undefined {
  const base = path
    .resolve(path.dirname(treeFile), specifier)
    .replace(/\.[cm]?js$/, "");
  return ROUTE_EXTENSIONS.map((ext) => base + ext).find(existsSync);
}

async function readingListsRoute() {
  const { host }: any = await loadProjectHost("connect");
  const tools = await builderTools();
  const routesDir = tools.resolveConnectRoutesDir(
    PROJECT_ROOT,
    host.runner?.routes,
  );
  expect(routesDir, "the connect host mounts no routes folder").toBeDefined();
  await tools.syncConnectRoutes(PROJECT_ROOT, routesDir);
  const treeFile = tools.connectRoutesTreeOf(PROJECT_ROOT, routesDir!);
  const tree = readFileSync(treeFile, "utf8");
  // The sidebar links to a full path without its trailing slash, which an
  // index route such as reading-lists/index.tsx has.
  const variable = [...interfaceEntries(tree, "FileRoutesByFullPath")].find(
    ([fullPath]) => fullPath.replace(/(.)\/$/, "$1") === PATH,
  )?.[1];
  expect(variable, `Connect has no route at ${PATH}`).toBeDefined();
  const id = [...interfaceEntries(tree, "FileRoutesById")].find(
    ([, candidate]) => candidate === variable,
  )?.[0];
  const specifier = moduleOf(tree, variable!);
  const file = specifier && routeFile(treeFile, specifier);
  expect(file, `the route at ${PATH} is not a project file`).toBeDefined();
  const module = await import(pathToFileURL(file!).href);
  return { id, route: module.Route, options: module.Route?.options ?? {} };
}

describe("the Reading Lists page", () => {
  it("leaves the connect host with no issues", async () => {
    expect((await checkProjectHost("connect")).issues).toEqual([]);
  });

  it("lists both drives under the sidebar route and opens each document", async () => {
    const { id, route, options } = await readingListsRoute();
    expect(id?.startsWith("/_app/"), `route id ${id}`).toBe(true);
    expect(options.staticData?.nav?.label).toBe("Reading Lists");
    expect(options.staticData?.sidebar).not.toBe("hidden");
    await checkLinks(route);
  });
});
