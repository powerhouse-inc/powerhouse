import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  promises as files,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Generator } from "@tanstack/router-generator";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import type { Rolldown } from "vite";
import { build, createServer } from "vite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONNECT_ROUTES_GEN,
  connectRouteFileDeps,
  connectRouterChunkGroups,
  connectRoutes,
  connectRoutesGeneratorConfig,
  connectRoutesTreeOf,
  connectRoutesWatcher,
  generateConnectRoutes,
  ignoreBuildOutput,
  ignoreDotPhButRouteTree,
  PACKAGE_ROUTES_MODULE,
  resolveConnectRoutesDir,
} from "./connect-routes.js";

const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const connectDir = join(repoRoot, "apps/connect");

let project: string;
const HOST_ROUTES = "hosts/connect/routes";

function addRoute(file: string, path: string, dir = HOST_ROUTES) {
  const target = join(project, dir, file);
  mkdirSync(join(target, ".."), { recursive: true });
  writeFileSync(
    target,
    `import { createFileRoute } from "@tanstack/react-router";\nexport const Route = createFileRoute("${path}")({});\n`,
  );
}

/** Generates the tree; resolves to its warnings. */
const generate = async (routesDir = join(project, HOST_ROUTES)) => {
  const warnings: string[] = [];
  await generateConnectRoutes(
    project,
    routesDir,
    connectRoutesGeneratorConfig(connectDir, project, routesDir),
    (message) => warnings.push(message),
  );
  return warnings;
};

function writeRoute(file: string, source: string) {
  const target = join(project, HOST_ROUTES, file);
  mkdirSync(join(target, ".."), { recursive: true });
  writeFileSync(target, source);
}

// Under the package, not the system temp folder: the generator mounts the
// project's routes by a path relative to Connect's, which does not exist
// across drives on Windows. Not node_modules, which Vite's watcher ignores.
const TMP_PARENT = join(process.cwd(), ".cache");

beforeEach(() => {
  mkdirSync(TMP_PARENT, { recursive: true });
  project = mkdtempSync(join(TMP_PARENT, "connect-routes-"));
});

afterEach(() => {
  rmSync(project, { recursive: true, force: true });
});

describe("the route tree's rename", () => {
  /** A generator as the plugins' init sees it, renaming with `rename`. */
  function initGenerator(rename: (from: string, to: string) => Promise<void>) {
    const routesDir = join(project, HOST_ROUTES);
    const config = connectRoutesGeneratorConfig(connectDir, project, routesDir);
    mkdirSync(join(project, ".ph"), { recursive: true });
    const generator = {
      config: { ...config },
      fs: { rename },
      run: () => Promise.resolve(),
      buildRouteTree: () => ({ routeTreeContent: "" }),
      isFileRelevantForRouteTreeGeneration: () => false,
    };
    for (const plugin of config.plugins ?? []) {
      plugin.init?.({ generator } as never);
    }
    return generator;
  }
  const held = () =>
    Object.assign(new Error("EPERM: operation not permitted, rename"), {
      code: "EPERM",
    });

  it("waits while Windows holds the tree open, as a scanner of a file just written does", async () => {
    let calls = 0;
    const generator = initGenerator(() => {
      calls += 1;
      return calls < 3 ? Promise.reject(held()) : Promise.resolve();
    });

    await generator.fs.rename("tmp", "tree");

    expect(calls).toBe(3);
  });

  it("still fails when the tree stays held, and at once on another error", async () => {
    vi.useFakeTimers();
    try {
      const stuck = initGenerator(() => Promise.reject(held()));
      const failing = expect(stuck.fs.rename("tmp", "tree")).rejects.toThrow(
        /EPERM/,
      );
      await vi.runAllTimersAsync();
      await failing;
    } finally {
      vi.useRealTimers();
    }
    let calls = 0;
    const other = initGenerator(() => {
      calls += 1;
      return Promise.reject(
        Object.assign(new Error("ENOENT"), { code: "ENOENT" }),
      );
    });
    await expect(other.fs.rename("tmp", "tree")).rejects.toThrow(/ENOENT/);
    expect(calls).toBe(1);
  });
});

describe("generateConnectRoutes", () => {
  it("leaves the watched tree untouched on restart until a route changes", async () => {
    addRoute("hello.tsx", "/hello");
    await generate();
    const tree = join(project, CONNECT_ROUTES_GEN);
    const initial = readFileSync(tree, "utf8");
    // Make a rewrite observable even on a filesystem with coarse timestamps.
    utimesSync(tree, 1, 1);
    const before = statSync(tree).mtimeMs;

    await generate();
    expect(readFileSync(tree, "utf8")).toBe(initial);
    expect(statSync(tree).mtimeMs).toBe(before);

    addRoute("welcome.tsx", "/welcome");
    await generate();
    expect(readFileSync(tree, "utf8")).toContain(
      '"/welcome": typeof WelcomeRoute',
    );
  });

  it("mounts the project's routes beside Connect's routes", async () => {
    addRoute("hello.tsx", "/hello");
    await generate();
    const tree = readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8");
    expect(tree).toContain('"/hello": typeof HelloRoute');
    expect(tree).toContain('"/d/$driveSlug/{-$nodeSlug}"');
    expect(tree).toContain("interface Register");
    // Connect's route files by package name, so tsc treats them as a library.
    expect(tree).toContain('from "@powerhousedao/connect/routes/__root"');
  });

  it("mounts no route for a type declaration beside the route files", async () => {
    // A tsc emit leaves x.d.ts next to x.tsx; it once mounted as "/x/d".
    addRoute("hello.tsx", "/hello");
    writeRoute("hello.d.ts", "export declare const Route: unknown;\n");
    writeRoute("_app/reports.d.ts", "export declare const Route: unknown;\n");
    await generate();
    const tree = readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8");
    expect(tree).toContain('"/hello": typeof HelloRoute');
    expect(tree).not.toMatch(/\.d"/);
    expect(tree).not.toContain("/hello/d");
    expect(tree).not.toContain("reports/d");
  });

  it("nests a project's _app/ routes in Connect's layout, and others at the root", async () => {
    addRoute("_app/reports.tsx", "/_app/reports");
    addRoute("(pages)/hello.tsx", "/hello");
    await generate();
    const tree = readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8");
    expect(tree).toContain('"/_app/reports": typeof');
    expect(tree).toMatch(
      /ReportsRoute = [\s\S]*?getParentRoute: \(\) => appRoute,/,
    );
    // A route group only organises: /hello, outside the layout.
    expect(tree).toMatch(
      /HelloRoute = [\s\S]*?path: "\/hello",\s*getParentRoute: \(\) => rootRouteImport,/,
    );
    expect(tree).toContain('from "@powerhousedao/connect/routes/_app"');
  });

  it("replaces Connect's layout with a project's _app.tsx, keeping Connect's routes in it", async () => {
    addRoute("_app.tsx", "/_app");
    addRoute("_app/reports.tsx", "/_app/reports");
    await generate();
    const tree = readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8");
    expect(tree).not.toContain('"@powerhousedao/connect/routes/_app"');
    expect(tree).toMatch(/from "\.\/\.\.\/hosts\/connect\/routes\/_app\.js"/);
    expect(tree).toContain('"/_app/d/$driveSlug/{-$nodeSlug}"');
    expect(tree).toContain('"/_app/reports": typeof');
    // Mounted once, as the layout, not again as a root route.
    expect(tree.match(/routes\/_app\.js"/g)).toHaveLength(1);
  });

  it("nests a project's settings tab under Connect's settings layout", async () => {
    addRoute("_app/settings/reports.tsx", "/_app/settings/reports");
    await generate();
    const tree = readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8");
    expect(tree).toMatch(
      /SettingsReportsRoute = [\s\S]*?getParentRoute: \(\) => SettingsRoute,/,
    );
    expect(tree).toContain('"/settings/reports": typeof SettingsReportsRoute');
  });

  it("replaces Connect's node route with a project file at its path", async () => {
    addRoute(
      "_app/d/$driveSlug/{-$nodeSlug}.tsx",
      "/_app/d/$driveSlug/{-$nodeSlug}",
    );
    await generate();
    const tree = readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8");
    const imports = tree.match(/^import .*\{-\$nodeSlug\}.*$/gm) ?? [];
    expect(imports).toHaveLength(1);
    expect(imports[0]).toContain("hosts/connect/routes/_app/d/");
    expect(tree).toMatch(
      /NodeSlugChar125Route =\s[\s\S]*?getParentRoute: \(\) => appDDriveSlugRoute,/,
    );
    // Connect's other routes stay.
    expect(tree).toContain('from "@powerhousedao/connect/routes/_app/index"');
    expect(tree).toContain(
      'from "@powerhousedao/connect/routes/_app/settings"',
    );
  });

  it("nests Connect's settings tabs in a project's settings override", async () => {
    addRoute("_app/settings.tsx", "/_app/settings");
    await generate();
    const tree = readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8");
    expect(tree).not.toContain('"@powerhousedao/connect/routes/_app/settings"');
    expect(tree).toContain("routes/_app/settings.js");
    expect(tree).toMatch(
      /SettingsAppearanceRoute = [\s\S]*?getParentRoute: \(\) => SettingsRoute,/,
    );
  });

  // To hide a Connect route, an override's beforeLoad throws notFound() or redirect().
  it("mounts an override of a Connect route once", async () => {
    addRoute("_app/settings/packages.tsx", "/_app/settings/packages");
    await generate();
    const tree = readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8");
    expect(tree).not.toContain(
      "@powerhousedao/connect/routes/_app/settings/packages",
    );
    expect(tree.match(/^import .*settings\/packages.*$/gm)).toHaveLength(1);
  });

  it("fails on two project files for one path", async () => {
    addRoute("_app/reports.tsx", "/_app/reports");
    addRoute("_app/(group)/reports.tsx", "/_app/reports");
    await expect(generate()).rejects.toThrow(
      /could not mount the routes in hosts\/connect\/routes\/[\s\S]*Conflicting/,
    );
  });

  it("fails on a project route that collides with a Connect route", async () => {
    addRoute("index.tsx", "/");
    await expect(generate()).rejects.toThrow(
      /could not mount the routes in hosts\/connect\/routes\/[\s\S]*Conflicting/,
    );
  });
});

describe("route generation during restarts", () => {
  type GeneratorFS = NonNullable<
    ConstructorParameters<typeof Generator>[0]["fs"]
  >;
  function withFiles(wrap: (files: GeneratorFS) => void) {
    const config = connectRoutesGeneratorConfig(
      connectDir,
      project,
      join(project, HOST_ROUTES),
    );
    config.plugins?.push({
      name: "edit-project-during-generation",
      init({ generator }) {
        wrap((generator as unknown as { fs: GeneratorFS }).fs);
      },
    });
    return config;
  }

  it.each([1, 5])(
    "rescans as %i successive routes vanish before they are read",
    async (count) => {
      addRoute("gone0.tsx", "/gone0");
      const routes = join(project, HOST_ROUTES);
      let removed = 0;
      const config = withFiles((files) => {
        const read = files.readFile;
        files.readFile = (path) => {
          if (join(path) === join(routes, "gone" + removed + ".tsx")) {
            rmSync(path);
            const name = ++removed === count ? "kept" : "gone" + removed;
            addRoute(name + ".tsx", "/" + name);
          }
          return read(path);
        };
      });
      await generateConnectRoutes(project, routes, config);
      expect(removed).toBe(count);
      const tree = readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8");
      expect(tree).toContain('"/kept"');
      expect(tree).not.toContain('"/gone');
    },
  );

  it("rescans if a second, cached route disappears during recovery", async () => {
    const routes = join(project, HOST_ROUTES);
    const cached = join(routes, "cached.tsx");
    const fresh = join(routes, "fresh.tsx");
    addRoute("cached.tsx", "/cached");
    let editing = false;
    let scans = 0;
    const config = withFiles((files) => {
      const read = files.readFile;
      const stat = files.stat;
      files.readFile = (file) => {
        if (join(file) === fresh) rmSync(fresh);
        return read(file);
      };
      files.stat = (file) => {
        if (editing && join(file) === cached && ++scans === 2) {
          rmSync(cached);
          addRoute("kept.tsx", "/kept");
        }
        return stat(file);
      };
    });
    const generator = new Generator({ root: project, config });
    await generator.run();
    editing = true;
    addRoute("fresh.tsx", "/fresh");
    await generator.run();
    const tree = readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8");
    expect(tree).toContain('"/kept"');
    expect(tree).not.toContain('"/cached"');
    expect(tree).not.toContain('"/fresh"');
  });

  it("closes a route handle when a Windows byte-range lock interrupts its read", async () => {
    addRoute("locked.tsx", "/locked");
    const route = join(project, HOST_ROUTES, "locked.tsx");
    const open = files.open;
    const closed = vi.fn();
    let blocked = false;
    const spy = vi.spyOn(files, "open").mockImplementation(async (...args) => {
      const handle = await open(...args);
      if (!blocked && join(String(args[0])) === route) {
        blocked = true;
        const close = handle.close.bind(handle);
        handle.close = async () => {
          await close();
          closed();
        };
        vi.spyOn(handle, "readFile").mockRejectedValueOnce(
          Object.assign(new Error("EBUSY: resource busy or locked, read"), {
            code: "EBUSY",
          }),
        );
      }
      return handle;
    });
    try {
      await generate();
      expect(closed).toHaveBeenCalledOnce();
      expect(readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8")).toContain(
        '"/locked"',
      );
    } finally {
      spy.mockRestore();
    }
  });

  it("recovers when Windows briefly holds a route open", async () => {
    const routes = join(project, HOST_ROUTES);
    addRoute("kept.tsx", "/kept");
    let blocked = false;
    const config = withFiles((files) => {
      const read = files.readFile;
      files.readFile = async (file) => {
        if (!blocked && join(file) === join(routes, "kept.tsx")) {
          blocked = true;
          throw Error("EPERM: operation not permitted, open '" + file + "'");
        }
        return read(file);
      };
    });
    await generateConnectRoutes(project, routes, config);
    expect(blocked).toBe(true);
    expect(readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8")).toContain(
      '"/kept"',
    );
  });

  it("combines a burst behind an active write and skips unrelated files", async () => {
    const routes = join(project, HOST_ROUTES);
    addRoute("stable.tsx", "/stable");
    const paused = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    let scans = 0;
    const config = withFiles((files) => {
      const rename = files.rename;
      const stat = files.stat;
      files.rename = async (from, to) => {
        if (join(to) === join(project, CONNECT_ROUTES_GEN)) {
          paused.resolve();
          await resume.promise;
        }
        await rename(from, to);
      };
      files.stat = (file) => {
        if (join(file) === join(routes, "stable.tsx")) scans++;
        return stat(file);
      };
    });
    const generator = new Generator({ root: project, config });
    const first = generator.run();
    await Promise.race([paused.promise, first]);
    const before = scans;
    const unrelated = (i: number) =>
      generator.run({ type: "create", path: join(project, "src", i + ".ts") });
    const updates = [first, unrelated(1)];
    try {
      for (let i = 0; i < 40; i++) {
        const name = "added" + i;
        addRoute(name + ".tsx", "/" + name);
        updates.push(
          generator.run({ type: "create", path: join(routes, name + ".tsx") }),
        );
      }
    } finally {
      resume.resolve();
      await Promise.all(updates);
    }
    const tree = readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8");
    for (let i = 0; i < 40; i++) expect(tree).toContain('"/added' + i + '"');
    expect(scans - before).toBe(1);
    await Promise.all([unrelated(2), unrelated(3)]);
    expect(scans - before).toBe(1);
  });

  it("rejects every direct request sharing a failed scan", async () => {
    const routes = join(project, HOST_ROUTES);
    const files = ["_app/reports.tsx", "_app/(group)/reports.tsx"];
    for (const file of files) addRoute(file, "/_app/reports");
    const generator = new Generator({
      root: project,
      config: connectRoutesGeneratorConfig(connectDir, project, routes),
    });
    await Promise.all(
      files.map((file) =>
        expect(
          generator.run({ type: "create", path: join(routes, file) }),
        ).rejects.toThrow(/Conflicting/),
      ),
    );
  });

  it("reports a persistent missing file and releases the tree for the next generation", async () => {
    addRoute("kept.tsx", "/kept");
    const routes = join(project, HOST_ROUTES);
    const kept = join(routes, "kept.tsx");
    let reads = 0;
    const config = withFiles((files) => {
      const read = files.readFile;
      files.readFile = async (path) => {
        if (join(path) !== kept) return read(path);
        reads++;
        return "file-not-existing";
      };
    });
    await Promise.all([
      expect(generateConnectRoutes(project, routes, config)).rejects.toThrow(
        /kept\.tsx does not exist/,
      ),
      generate(),
    ]);
    expect(reads).toBeGreaterThan(1);
    expect(readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8")).toContain(
      '"/kept"',
    );
  });

  it("finishes an old write before the replacement server reads the same project", async () => {
    addRoute("first.tsx", "/first");
    const routes = join(project, HOST_ROUTES);
    const paused = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const old = withFiles((files) => {
      const rename = files.rename;
      files.rename = async (from, to) => {
        if (join(to) === join(project, CONNECT_ROUTES_GEN)) {
          paused.resolve();
          await resume.promise;
        }
        await rename(from, to);
      };
    });
    const earlier = generateConnectRoutes(project, routes, old);
    await Promise.race([
      paused.promise,
      earlier.then(() => {
        throw Error("tree was never written");
      }),
    ]);
    addRoute("later.tsx", "/later");
    const next = new Generator({
      root: project,
      config: connectRoutesGeneratorConfig(connectDir, project, routes),
    });
    const snapshot = vi.spyOn(next.config, "virtualRouteConfig", "get");
    const newer = next.run();
    try {
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(snapshot).not.toHaveBeenCalled();
      const other = "admin/routes";
      addRoute("another.tsx", "/another", other);
      await generate(join(project, other));
      const adminTree = connectRoutesTreeOf(project, join(project, other));
      expect(readFileSync(adminTree, "utf8")).toContain('"/another"');
    } finally {
      resume.resolve();
      await Promise.all([earlier, newer]);
    }
    expect(snapshot).toHaveBeenCalled();
    expect(readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8")).toContain(
      '"/later"',
    );
  });
});

describe("the router plugin's generator", () => {
  // As the dev server's router plugin regenerates on a route file's add or removal.
  it("imports Connect's route files by package name", async () => {
    const routesDir = join(project, HOST_ROUTES);
    addRoute("hello.tsx", "/hello");
    await generate();
    addRoute("bye.tsx", "/bye");

    await new Generator({
      config: connectRoutesGeneratorConfig(connectDir, project, routesDir),
      root: project,
    }).run();

    const tree = readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8");
    expect(tree).toContain('"/bye": typeof ByeRoute');
    expect(tree).toContain('from "@powerhousedao/connect/routes/__root"');
    expect(tree).not.toContain("apps/connect/src/routes");
  });
});

describe("connectRoutesWatcher", () => {
  function lockedTree() {
    return Object.assign(new Error("EPERM: operation not permitted, rename"), {
      code: "EPERM",
    });
  }

  it("retries an interrupted tree write without waiting for another route edit", async () => {
    addRoute("first.tsx", "/first");
    const routesDir = join(project, HOST_ROUTES);
    const tree = join(project, CONNECT_ROUTES_GEN);
    await generate();
    const server = await createServer({
      root: project,
      configFile: false,
      logLevel: "silent",
      plugins: [
        connectRoutesWatcher(
          project,
          routesDir,
          connectRoutesGeneratorConfig(connectDir, project, routesDir),
        ),
      ],
      server: {
        middlewareMode: true,
        ws: false,
        watch: { usePolling: true, interval: 60_000 },
      },
    });
    const run = vi
      .spyOn(Generator.prototype, "run")
      .mockRejectedValueOnce(lockedTree());
    try {
      addRoute("second.tsx", "/second");
      server.watcher.emit("add", join(routesDir, "second.tsx"));
      await vi.waitFor(
        () => expect(readFileSync(tree, "utf8")).toContain('"/second"'),
        { timeout: 5_000 },
      );
    } finally {
      await server.close();
      run.mockRestore();
    }
  }, 15_000);

  function routeServer(
    studio?: object,
    middleware = false,
    factory = connectRoutes,
  ) {
    const modules = join(project, "node_modules/@powerhousedao");
    mkdirSync(modules, { recursive: true });
    if (!existsSync(join(modules, "connect"))) {
      symlinkSync(connectDir, join(modules, "connect"), "junction");
      addRoute("first.tsx", "/first");
    }
    const { plugins } = factory(project, join(project, HOST_ROUTES), studio);
    return createServer({
      root: project,
      configFile: false,
      logLevel: "silent",
      plugins,
      optimizeDeps: { noDiscovery: true },
      server: {
        host: "127.0.0.1",
        port: 0,
        middlewareMode: middleware,
        ws: false,
        watch: { usePolling: true, interval: 60_000 },
      },
    });
  }

  it.each([
    "first start",
    "invalid route on restart",
    "removed tree on restart",
  ])(
    "surfaces a failed check on %s",
    async (scenario) => {
      const server = await routeServer();
      const run = vi.spyOn(Generator.prototype, "run");
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        if (scenario === "first start") {
          run.mockRejectedValue(lockedTree());
          await expect(server.listen()).rejects.toThrow(/EPERM/);
          return;
        }
        await server.listen();
        if (scenario === "removed tree on restart") {
          rmSync(join(project, CONNECT_ROUTES_GEN));
          run.mockRejectedValue(lockedTree());
          await expect(server.restart()).rejects.toThrow(/EPERM/);
        } else {
          run.mockRejectedValue(new Error("Conflicting routes"));
          await expect(server.restart()).rejects.toThrow(/Conflicting routes/);
        }
      } finally {
        await server.close();
        logged.mockRestore();
        run.mockRestore();
      }
    },
    15_000,
  );

  it.each([
    "EPERM: operation not permitted, open 'input.tsx',Malformed route",
    "Malformed route,EBUSY: resource busy or locked, read",
  ])(
    "surfaces mixed generator failures on restart (%s)",
    async (message) => {
      const server = await routeServer();
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const run = vi.spyOn(Generator.prototype, "run");
      try {
        await server.listen();
        run.mockRejectedValue(new Error(message));
        await expect(server.restart()).rejects.toThrow(/Malformed route/);
      } finally {
        await server.close();
        logged.mockRestore();
        run.mockRestore();
      }
    },
    15_000,
  );

  it("closes a rejected middleware candidate without closing its live predecessor", async () => {
    const server = await routeServer(undefined, true);
    const original = server.config;
    const observe = (candidate: typeof server) => ({
      candidate,
      close: vi.spyOn(candidate.watcher, "close"),
    });
    const observed: ReturnType<typeof observe>[] = [];
    server.config.inlineConfig.plugins?.push({
      name: "observe-middleware-candidates",
      configureServer(candidate) {
        observed.push(observe(candidate));
      },
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const run = vi
      .spyOn(Generator.prototype, "run")
      .mockRejectedValue(new Error("Malformed route"));
    try {
      await server.restart();
      expect(server.config).toBe(original);
      expect(observed).toHaveLength(1);
      const rejected = observed[0];
      await vi.waitFor(() => expect(rejected.close).toHaveBeenCalledOnce());
      expect(server.watcher).not.toBe(rejected.candidate.watcher);
      run.mockRestore();
      await server.restart();
      expect(server.config).not.toBe(original);
    } finally {
      run.mockRestore();
      logged.mockRestore();
      for (const { candidate } of observed)
        if (candidate.config !== server.config) await candidate.close();
      await server.close();
    }
  }, 15000);

  it("recovers with new plugins on a Studio config reload but rejects a cold start", async () => {
    const studio = {};
    const first = await routeServer(studio);
    try {
      await first.listen();
    } finally {
      await first.close();
    }
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const run = vi
      .spyOn(Generator.prototype, "run")
      .mockRejectedValue(
        new Error(
          "EBUSY: resource busy or locked, read,EPERM: operation not permitted, lstat 'O'Brien, route.tsx'",
        ),
      );
    try {
      addRoute("after.tsx", "/after");
      const cold = await routeServer({});
      try {
        await expect(cold.listen()).rejects.toThrow(/EBUSY/);
      } finally {
        await cold.close();
      }
      // Vite can bundle the plugin into the config and evaluate a fresh
      // copy on restart. Only the Studio that validated the tree can resume.
      vi.resetModules();
      const fresh = await import("./connect-routes.js");
      const replacement = await routeServer(studio, false, fresh.connectRoutes);
      try {
        await replacement.listen();
        expect(replacement.httpServer?.listening).toBe(true);
        run.mockReset();
        await vi.waitFor(
          () =>
            expect(
              readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8"),
            ).toContain('"/after"'),
          { timeout: 5_000 },
        );
      } finally {
        await replacement.close();
      }
    } finally {
      logged.mockRestore();
      run.mockRestore();
    }
  }, 15_000);

  it("keeps a watched server available when the tree stays locked across a restart", async () => {
    const tree = join(project, CONNECT_ROUTES_GEN);
    const server = await routeServer();
    const run = vi.spyOn(Generator.prototype, "run");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await server.listen();
      const previous = server.config;
      expect(readFileSync(tree, "utf8")).toContain('"/first"');
      run.mockRejectedValue(lockedTree());
      addRoute("second.tsx", "/second");
      await server.restart();
      expect(server.config).not.toBe(previous);
      expect(server.httpServer?.listening).toBe(true);
      expect(readFileSync(tree, "utf8")).not.toContain('"/second"');
      run.mockReset();
      await vi.waitFor(
        () => expect(readFileSync(tree, "utf8")).toContain('"/second"'),
        { timeout: 5_000 },
      );
    } finally {
      await server.close();
      logged.mockRestore();
      run.mockRestore();
    }
  }, 15_000);

  it("refreshes a standalone watcher after the router scans but before watching begins", async () => {
    addRoute("previous.tsx", "/previous");
    const routesDir = join(project, HOST_ROUTES);
    const config = connectRoutesGeneratorConfig(connectDir, project, routesDir);
    const tree = join(project, CONNECT_ROUTES_GEN);
    const server = await createServer({
      root: project,
      configFile: false,
      logLevel: "silent",
      plugins: [
        tanstackRouter(config),
        {
          name: "replace-before-route-watcher",
          enforce: "pre",
          configureServer() {
            expect(readFileSync(tree, "utf8")).toContain('"/previous"');
            rmSync(join(routesDir, "previous.tsx"));
            addRoute("current.tsx", "/current");
          },
        },
        connectRoutesWatcher(project, routesDir, config),
      ],
      // A file already present during Vite's initial crawl emits no add.
      server: {
        middlewareMode: true,
        ws: false,
        watch: { ignored: [routesDir] },
      },
    });
    try {
      const generated = readFileSync(tree, "utf8");
      expect(generated).toContain('"/current"');
      expect(generated).not.toContain('"/previous"');
    } finally {
      await server.close();
    }
  }, 15_000);

  it("catches a route swap during a restart before Vite starts reporting new files", async () => {
    addRoute("pages/first.tsx", "/pages/first");
    const routesDir = join(project, HOST_ROUTES);
    const config = connectRoutesGeneratorConfig(connectDir, project, routesDir);
    const tree = join(project, CONNECT_ROUTES_GEN);
    let swap = false;
    const server = await createServer({
      root: project,
      configFile: false,
      logLevel: "silent",
      plugins: [
        tanstackRouter(config),
        connectRoutesWatcher(project, routesDir, config),
        {
          name: "edit-after-the-last-scan",
          buildStart: {
            order: "post",
            sequential: true,
            handler() {
              if (!swap) return;
              rmSync(join(routesDir, "pages/first.tsx"));
              addRoute("pages/second.tsx", "/pages/second");
            },
          },
        },
      ],
      server: {
        middlewareMode: true,
        ws: false,
        // Leave Vite's first poll beyond the test, as when the initial scan
        // absorbs an edit without reporting an add or unlink.
        watch: { usePolling: true, interval: 60_000 },
      },
    });
    try {
      expect(readFileSync(tree, "utf8")).toContain('"/pages/first"');
      swap = true;
      await server.restart();
      await vi.waitFor(
        () => {
          const next = readFileSync(tree, "utf8");
          expect(next).toContain('"/pages/second"');
          expect(next).not.toContain('"/pages/first"');
        },
        { timeout: 5_000 },
      );
    } finally {
      await server.close();
    }
  }, 15_000);

  it("tracks a missing folder through creation and replacement and stops on close", async () => {
    const routesDir = join(project, HOST_ROUTES);
    const config = connectRoutesGeneratorConfig(connectDir, project, routesDir);
    const tree = () => readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8");
    const server = await createServer({
      root: project,
      configFile: false,
      logLevel: "silent",
      plugins: [
        tanstackRouter(config),
        connectRoutesWatcher(project, routesDir, config),
      ],
      server: {
        middlewareMode: true,
        ws: false,
        watch: { usePolling: true, interval: 60_000 },
      },
    });
    try {
      addRoute("pages/first.tsx", "/pages/first");
      await vi.waitFor(() => expect(tree()).toContain('"/pages/first"'), {
        timeout: 5_000,
      });

      rmSync(routesDir, { recursive: true });
      addRoute("other/second.tsx", "/other/second");
      await vi.waitFor(
        () => {
          expect(tree()).toContain('"/other/second"');
          expect(tree()).not.toContain('"/pages/first"');
        },
        { timeout: 5_000 },
      );
    } finally {
      await server.close();
    }

    const last = tree();
    addRoute("later.tsx", "/later");
    await new Promise<void>((resolve) => setTimeout(resolve, 1_200));
    expect(tree()).toBe(last);
  }, 15_000);

  it("reports each failed watch batch once and generates again after a fix", async () => {
    const run = vi.spyOn(Generator.prototype, "run");
    const server = await routeServer();
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await server.listen();
      const routes = join(project, HOST_ROUTES);
      const notify = (file: string) =>
        server.environments.client.pluginContainer.watchChange(
          join(routes, file),
          { event: "update" },
        );
      const burst = () =>
        Promise.all(Array.from({ length: 96 }, () => notify("first.tsx")));
      const error = new Error("invalid project layout");
      run.mockRejectedValue(error);
      await burst();
      await burst();
      const reported = report.mock.calls.filter(([value]) => value === error);
      expect(reported).toHaveLength(2);
      run.mockReset();
      addRoute("later.tsx", "/later");
      await notify("later.tsx");
      expect(readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8")).toContain(
        '"/later"',
      );
    } finally {
      report.mockRestore();
      run.mockRestore();
      await server.close();
    }
  }, 15_000);

  it("drains TanStack watchChange before close and ignores later notifications", async () => {
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const order: string[] = [];
    const run = vi.spyOn(Generator.prototype, "run");
    const server = await routeServer();
    try {
      await server.listen();
      run.mockImplementation(async (event) => {
        if (event?.type !== "update") return;
        entered.resolve();
        await release.promise;
        order.push("generated");
      });
      const notify = () =>
        server.environments.client.pluginContainer.watchChange(
          join(project, HOST_ROUTES, "first.tsx"),
          { event: "update" },
        );
      const generating = notify();
      await entered.promise;
      const closing = server.close().then(() => order.push("closed"));
      await Promise.race([
        closing,
        new Promise<void>((resolve) => setTimeout(resolve, 100)),
      ]);
      release.resolve();
      await Promise.all([generating, closing]);
      expect(order).toEqual(["generated", "closed"]);
      await notify();
      expect(order).toEqual(["generated", "closed"]);
    } finally {
      release.resolve();
      await server.close();
      run.mockRestore();
    }
  }, 15000);

  it("waits for the active generation on close and drops further file events", async () => {
    const routesDir = join(project, HOST_ROUTES);
    const config = connectRoutesGeneratorConfig(connectDir, project, routesDir);
    const server = await createServer({
      root: project,
      configFile: false,
      logLevel: "silent",
      plugins: [connectRoutesWatcher(project, routesDir, config)],
      server: { middlewareMode: true, ws: false, watch: null },
    });
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const order: string[] = [];
    const run = vi
      .spyOn(Generator.prototype, "run")
      .mockImplementation(async () => {
        entered.resolve();
        await release.promise;
        order.push("generated");
      });
    try {
      const file = join(routesDir, "hello.tsx");
      server.watcher.emit("add", file);
      await entered.promise;
      server.watcher.emit("unlink", file);
      const closing = server.close().then(() => order.push("closed"));
      await new Promise<void>((resolve) => setImmediate(resolve));
      release.resolve();
      await closing;
      expect(run).toHaveBeenCalledOnce();
      expect(order).toEqual(["generated", "closed"]);
    } finally {
      release.resolve();
      await server.close();
      run.mockRestore();
    }
  });

  // Else a run that crawled before the folder existed writes the tree last, without it.
  it("has the router plugin's generator follow a folder its last crawl lacked", async () => {
    const routesDir = join(project, HOST_ROUTES);
    const generator = new Generator({
      config: connectRoutesGeneratorConfig(connectDir, project, routesDir),
      root: project,
    });
    await generator.run();
    addRoute("hello.tsx", "/hello");

    await generator.run({ type: "create", path: join(routesDir, "hello.tsx") });

    expect(readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8")).toContain(
      '"/hello"',
    );
  });

  it("mounts hosts/connect/routes/ before it exists, and follows it as it comes and goes", async () => {
    const routesDir = join(project, HOST_ROUTES);
    const config = connectRoutesGeneratorConfig(connectDir, project, routesDir);
    const server = await createServer({
      root: project,
      configFile: false,
      logLevel: "silent",
      plugins: [
        tanstackRouter(config),
        connectRoutesWatcher(project, routesDir, config),
      ],
      server: { middlewareMode: true, ws: false },
    });
    const tree = join(project, CONNECT_ROUTES_GEN);
    const wait = { timeout: 15_000, interval: 100 };
    try {
      // Files added before the watcher has scanned the project fire no events, and
      // its "ready" comes early: it also counts the .env files and public/ Vite
      // watches, which are missing here. So wait until it reports a new file.
      let watching = false;
      let probes = 0;
      server.watcher.on("add", (file) => {
        if (file.includes(".probe-")) watching = true;
      });
      await vi.waitFor(() => {
        if (!watching) writeFileSync(join(project, `.probe-${probes++}`), "");
        expect(watching).toBe(true);
      }, wait);
      // Connect's routes alone until the folder appears.
      await vi.waitFor(
        () => expect(readFileSync(tree, "utf8")).toContain('"/d/$driveSlug"'),
        wait,
      );
      addRoute("hello.tsx", "/hello");
      await vi.waitFor(
        () => expect(readFileSync(tree, "utf8")).toContain('"/hello"'),
        wait,
      );
      addRoute("bye.tsx", "/bye");
      await vi.waitFor(
        () => expect(readFileSync(tree, "utf8")).toContain('"/bye"'),
        wait,
      );

      rmSync(join(project, "hosts"), { recursive: true });
      await vi.waitFor(
        () => expect(readFileSync(tree, "utf8")).not.toContain('"/hello"'),
        wait,
      );
      expect(readFileSync(tree, "utf8")).toContain('"/d/$driveSlug"');
    } finally {
      await server.close();
    }
  }, 60_000);
});

describe("silent drops", () => {
  it("warns on staticData.nav on a route with params", async () => {
    writeRoute(
      "_app/orders/$id.tsx",
      `import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/_app/orders/$id")({
  staticData: { nav: { label: "Order", order: 1 } },
});
`,
    );
    addRoute("_app/orders/index.tsx", "/_app/orders/");
    expect(await generate()).toEqual([
      "hosts/connect/routes/_app/orders/$id.tsx: staticData.nav is ignored on /_app/orders/$id, whose params the sidebar can't fill in.",
    ]);
  });

  it("warns on an override that leaves out the options of Connect's route", async () => {
    addRoute("_app/settings/packages.tsx", "/_app/settings/packages");
    const [warning] = await generate();
    expect(warning).toMatch(
      /^hosts\/connect\/routes\/_app\/settings\/packages\.tsx replaces Connect's route without its options[\s\S]*"@powerhousedao\/connect\/routes\/_app\/settings\/packages"/,
    );
  });

  it("warns on a settings tab override without the tab's options", async () => {
    addRoute("_app/settings/about.tsx", "/_app/settings/about");
    const [warning] = await generate();
    expect(warning).toContain('spread genericSettingsTabs["about"]');
  });

  it("prints a file's warning once while it holds, and again when it comes back", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const run = () =>
      generateConnectRoutes(
        project,
        join(project, HOST_ROUTES),
        connectRoutesGeneratorConfig(
          connectDir,
          project,
          join(project, HOST_ROUTES),
        ),
      );
    const optionless = `import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/_app/settings/packages")({});
`;
    const spread = `import { options } from "@powerhousedao/connect/routes/_app/settings/packages";
import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/_app/settings/packages")({ ...options });
`;
    try {
      writeRoute("_app/settings/packages.tsx", optionless);
      await run();
      await run();
      writeRoute("_app/settings/packages.tsx", spread);
      await run();
      writeRoute("_app/settings/packages.tsx", optionless);
      await run();
      const printed = warn.mock.calls.filter(([m]) =>
        String(m).includes("replaces Connect's route without its options"),
      );
      expect(printed).toHaveLength(2);
    } finally {
      warn.mockRestore();
    }
  });

  it("is quiet for overrides that spread the options, and nav without params", async () => {
    writeRoute(
      "_app/settings/packages.tsx",
      `import { options } from "@powerhousedao/connect/routes/_app/settings/packages";
import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/_app/settings/packages")({ ...options });
`,
    );
    writeRoute(
      "_app/settings/about.tsx",
      `import { genericSettingsTabs } from "@powerhousedao/connect/generic";
import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/_app/settings/about")({ ...genericSettingsTabs.about });
`,
    );
    writeRoute(
      "_app/inventory.tsx",
      `import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/_app/inventory")({
  staticData: { nav: { label: "Inventory", order: 1 } },
});
`,
    );
    expect(await generate()).toEqual([]);
  });
});

describe("routes at one URL", () => {
  it("fails for a full page at a Connect URL whose layout is mounted file by file", async () => {
    // A settings tab of the project's mounts Connect's settings routes one by one.
    addRoute("_app.tsx", "/_app");
    addRoute("_app/settings/inventory.tsx", "/_app/settings/inventory");
    addRoute("settings.tsx", "/settings");
    await expect(generate()).rejects.toThrow(
      /More than one route serves \/settings;[\s\S]*routes\/settings\.tsx[\s\S]*_app\/settings\.tsx/,
    );
  });

  it.each([
    ["settings.tsx", "/settings"],
    ["index.tsx", "/"],
    ["$.tsx", "/$"],
    ["d/$driveSlug.tsx", "/d/$driveSlug"],
  ])(
    "fails for a full page, %s, at a URL Connect serves",
    async (file, path) => {
      addRoute(file, path);
      await expect(generate()).rejects.toThrow(
        /Conflicting|More than one route/,
      );
    },
  );

  it("allows an override in _app/ and pages at new URLs", async () => {
    addRoute("_app/settings.tsx", "/_app/settings");
    addRoute("kiosk.tsx", "/kiosk");
    await expect(generate()).resolves.toBeInstanceOf(Array);
  });
});

describe("the package's offered routes", () => {
  it("leaves out a project file that replaces a generic settings tab", async () => {
    addRoute("_app/settings/about.tsx", "/_app/settings/about");
    addRoute("_app/settings/inventory.tsx", "/_app/settings/inventory");
    await generate();
    const module = readFileSync(join(project, PACKAGE_ROUTES_MODULE), "utf8");
    expect(module).toContain('id: "/_app/settings/inventory"');
    expect(module).not.toContain("about");
  });

  it("lists its routes by id and parent, without its layout and overrides", async () => {
    addRoute("_app.tsx", "/_app");
    addRoute("_app/index.tsx", "/_app/");
    addRoute("_app/reports.tsx", "/_app/reports");
    addRoute("_app/reports/$driveSlug.tsx", "/_app/reports/$driveSlug");
    addRoute("_app/settings/inventory.tsx", "/_app/settings/inventory");
    addRoute("_app/d/$driveSlug/stats.tsx", "/_app/d/$driveSlug/stats");
    addRoute("hello.tsx", "/hello");
    await generate();
    const module = readFileSync(join(project, PACKAGE_ROUTES_MODULE), "utf8");
    const entries = [...module.matchAll(/\{ route: (r\d+), (.*) \},/g)].map(
      ([, ref, fields]) => {
        const file = new RegExp(
          `import \\{ Route as ${ref} \\} from "(.*)";`,
        ).exec(module)?.[1];
        return { file, fields };
      },
    );
    expect(entries).toEqual([
      {
        file: "../hosts/connect/routes/hello.js",
        fields: 'id: "/hello", path: "/hello", parentId: "__root__"',
      },
      {
        file: "../hosts/connect/routes/_app/reports.js",
        fields: 'id: "/_app/reports", path: "/reports", parentId: "/_app"',
      },
      {
        file: "../hosts/connect/routes/_app/reports/$driveSlug.js",
        fields:
          'id: "/_app/reports/$driveSlug", path: "/$driveSlug", parentId: "/_app/reports"',
      },
      {
        file: "../hosts/connect/routes/_app/settings/inventory.js",
        fields:
          'id: "/_app/settings/inventory", path: "/inventory", parentId: "/_app/settings"',
      },
      {
        file: "../hosts/connect/routes/_app/d/$driveSlug/stats.js",
        fields:
          'id: "/_app/d/$driveSlug/stats", path: "/stats", parentId: "/_app/d/$driveSlug"',
      },
    ]);
  });
});

describe("resolveConnectRoutesDir", () => {
  it("finds the routes in the connect host folder", () => {
    addRoute("hello.tsx", "/hello");
    expect(resolveConnectRoutesDir(project)).toBe(join(project, HOST_ROUTES));
  });

  it("ignores a routes folder at the project root", () => {
    addRoute("hello.tsx", "/hello", "routes");
    expect(resolveConnectRoutesDir(project)).toBeUndefined();
  });

  it("takes a host's routes folder, or none for false", () => {
    addRoute("hello.tsx", "/hello");
    addRoute("lab.tsx", "/lab", "hosts/lab/routes");
    expect(resolveConnectRoutesDir(project, "hosts/lab/routes")).toBe(
      join(project, "hosts/lab/routes"),
    );
    expect(resolveConnectRoutesDir(project, false)).toBeUndefined();
    expect(() => resolveConnectRoutesDir(project, "hosts/none")).toThrow(
      "The routes folder hosts/none does not exist.",
    );
  });
});

describe("a host's own routes folder", () => {
  it("generates its own tree and offers nothing to other Connects", async () => {
    addRoute("hello.tsx", "/hello");
    await generate();
    expect(existsSync(join(project, PACKAGE_ROUTES_MODULE))).toBe(true);
    rmSync(join(project, PACKAGE_ROUTES_MODULE));

    addRoute("lab.tsx", "/lab", "hosts/lab/routes");
    const labDir = join(project, "hosts/lab/routes");
    await generate(labDir);
    const labTree = connectRoutesTreeOf(project, labDir);
    expect(labTree).toBe(join(project, ".ph/hosts/lab/routes.gen.ts"));
    expect(readFileSync(labTree, "utf8")).toContain('"/lab"');
    expect(readFileSync(labTree, "utf8")).not.toContain('"/hello"');
    // The project's tree and offered routes stay hosts/connect/routes'.
    const tree = readFileSync(join(project, CONNECT_ROUTES_GEN), "utf8");
    expect(tree).toContain('"/hello"');
    expect(tree).not.toContain('"/lab"');
    expect(existsSync(join(project, PACKAGE_ROUTES_MODULE))).toBe(false);
  });

  it("keeps the project's tree for a host without routes", async () => {
    addRoute("hello.tsx", "/hello");
    await generate();
    const { plugins, aliases } = connectRoutes(project, false);
    expect(plugins).toEqual([]);
    expect(aliases[0].replacement).toMatch(
      /connect[\\/]dist[\\/]route-tree\.js$/,
    );
    expect(existsSync(join(project, CONNECT_ROUTES_GEN))).toBe(true);
  });
});

describe("connectRoutes", () => {
  it("points Connect's and core's route tree specifiers at the project tree", () => {
    const fixture = join(repoRoot, "test/versioned-documents");
    const [tree, views] = connectRoutes(fixture).aliases;
    const find = tree.find as RegExp;
    expect(find.test("@powerhousedao/connect/route-tree")).toBe(true);
    expect(find.test("@powerhousedao/connect-core/route-tree")).toBe(true);
    expect(find.test("@powerhousedao/connect-core/router")).toBe(false);
    expect(tree.replacement).toBe(join(fixture, CONNECT_ROUTES_GEN));
    // Connect's route files render its dist's views, never its sources.
    expect(
      (views.find as RegExp).test("@powerhousedao/connect/route-views"),
    ).toBe(true);
    expect(views.replacement).toMatch(/connect[\\/]dist[\\/]route-views\.js$/);
  });

  it("points both specifiers at Connect's prebuilt tree when the project has no routes", () => {
    const fixture = join(repoRoot, "test/test-consumer-project");
    const { aliases, plugins } = connectRoutes(fixture);
    const { replacement } = aliases[0];
    expect(plugins).toEqual([]);
    expect(replacement).toMatch(/connect[\\/]dist[\\/]route-tree\.js$/);
    expect(replacement).not.toMatch(/connect-core[\\/]dist/);
    // Not imported: Connect's views read the runtime config as they load.
    expect(
      existsSync(replacement),
      "build @powerhousedao/connect first: this reads its dist",
    ).toBe(true);
  });
});

describe("connectRouteFileDeps", () => {
  it("pre-bundles the router, core's router and route-views by Connect's name for an installed Connect", () => {
    const installed =
      "/project/node_modules/.pnpm/@powerhousedao+connect@6.2.3/node_modules/@powerhousedao/connect";
    expect(connectRouteFileDeps(installed)).toEqual([
      "@powerhousedao/connect > @tanstack/react-router",
      "@powerhousedao/connect > @powerhousedao/connect-core/router",
      "@powerhousedao/connect > @powerhousedao/connect/route-views",
    ]);
    expect(
      connectRouteFileDeps(
        "C:\\project\\node_modules\\@powerhousedao\\connect",
      ),
    ).toHaveLength(3);
  });

  it("adds nothing for a Connect outside node_modules", () => {
    expect(connectRouteFileDeps(connectDir)).toEqual([]);
    // The workspace links Connect, so its fixtures resolve to apps/connect.
    const fixture = join(repoRoot, "test/test-consumer-project");
    expect(connectRoutes(fixture).include).toEqual([]);
  });
});

describe("project route types", () => {
  // test/versioned-documents' hosts/connect/routes/-types.check.ts fails on any.
  it("types loader data, params, search and context in project routes", async () => {
    const fixture = join(repoRoot, "test/versioned-documents");
    const routesDir = resolveConnectRoutesDir(fixture);
    expect(routesDir).toBe(join(fixture, "hosts/connect/routes"));
    await generateConnectRoutes(
      fixture,
      routesDir!,
      connectRoutesGeneratorConfig(connectDir, fixture, routesDir!),
    );
    // tsc reports on stdout; show it (e.g. TS6305: build connect first) on failure.
    let diagnostics = "";
    try {
      // Through node: the .bin shim is a shell script on Windows.
      execFileSync(
        process.execPath,
        [
          join(repoRoot, "node_modules/typescript/bin/tsc"),
          "-p",
          join(fixture, "hosts/connect/routes/tsconfig.json"),
        ],
        { cwd: fixture, encoding: "utf8", stdio: "pipe" },
      );
    } catch (err) {
      diagnostics = String((err as { stdout?: string }).stdout || err);
    }
    expect(diagnostics).toBe("");
  }, 120_000);
});

describe("connectRouterChunkGroups", () => {
  const routesDir = "/project/routes";
  const router = "/project/node_modules/@tanstack/react-router/index.js";
  const syncStore = "/project/node_modules/use-sync-external-store/index.js";
  const wallet = "/project/node_modules/wallet/index.js";
  const modules: Record<string, string> = {
    "/entry.js": `globalThis.app = () => import("/app.js");\nglobalThis.wallet = () => import("${wallet}");`,
    "/app.js": `import { createRouter } from "${router}";\nimport { Route } from "/project/routes/hello.js";\nexport default [createRouter, Route];`,
    "/project/routes/hello.js": `import { createFileRoute } from "${router}";\nexport const Route = createFileRoute(() => import("/project/routes/hello.js?tsr-split=component"));`,
    "/project/routes/hello.js?tsr-split=component": `import { useParams } from "${router}";\nexport default useParams;`,
    [router]: `import { useSyncExternalStore } from "${syncStore}";\nexport const createRouter = () => useSyncExternalStore;\nexport const createFileRoute = (f) => f;\nexport const useParams = () => 2;`,
    [syncStore]: "export const useSyncExternalStore = () => 3;",
    // A library that shares use-sync-external-store with the router.
    [wallet]: `import { useSyncExternalStore } from "${syncStore}";\nexport default useSyncExternalStore;`,
  };

  async function bundle() {
    const result = await build({
      configFile: false,
      logLevel: "silent",
      plugins: [
        {
          name: "modules",
          enforce: "pre",
          resolveId: (id) => (id in modules ? id : undefined),
          load: (id) => modules[id],
        },
      ],
      build: {
        write: false,
        minify: false,
        rolldownOptions: {
          input: "/entry.js",
          output: {
            codeSplitting: { groups: connectRouterChunkGroups(routesDir) },
          },
        },
      },
    });
    const [output] = Array.isArray(result) ? result : [result];
    return (output as Rolldown.RolldownOutput).output.filter(
      (file): file is Rolldown.OutputChunk => file.type === "chunk",
    );
  }

  it("puts the router and the route configs in one chunk, apart from the entry", async () => {
    const chunks = await bundle();
    const routerChunk = chunks.find((chunk) => chunk.name === "router")!;
    expect(Object.keys(routerChunk.modules).sort()).toEqual(
      [router, "/project/routes/hello.js"].sort(),
    );
    const entry = chunks.find((chunk) => chunk.isEntry)!;
    expect(entry.imports).not.toContain(routerChunk.fileName);
    // The split component stays lazy.
    const component = chunks.find(
      (chunk) =>
        "/project/routes/hello.js?tsr-split=component" in chunk.modules,
    )!;
    expect(component.fileName).not.toBe(routerChunk.fileName);
    expect(component.isDynamicEntry).toBe(true);
  });

  it("leaves a library that shares the router's dependencies out of the router chunk", async () => {
    const chunks = await bundle();
    const routerChunk = chunks.find((chunk) => chunk.name === "router")!;
    const walletChunk = chunks.find((chunk) => wallet in chunk.modules)!;
    expect(walletChunk.imports).not.toContain(routerChunk.fileName);
  });
});

describe("the dev watcher's .ph filter", () => {
  const root = join(tmpdir(), "ph-watch");
  const at = (path: string) => join(root, path);

  it("ignores .ph but the default host's tree", () => {
    const ignored = ignoreDotPhButRouteTree(root, at(HOST_ROUTES));
    expect(ignored(at(".ph"))).toBe(false);
    expect(ignored(at(CONNECT_ROUTES_GEN))).toBe(false);
    expect(ignored(at(".ph/connect-build/dist/index.js"))).toBe(true);
    expect(ignored(at(".ph/hosts/lab/routes.gen.ts"))).toBe(true);
    expect(ignored(at("hosts/connect/routes/index.tsx"))).toBe(false);
  });

  it("keeps the folders that lead to another host's tree", () => {
    const ignored = ignoreDotPhButRouteTree(root, at("hosts/lab/web/routes"));
    expect(ignored(at(".ph/hosts"))).toBe(false);
    expect(ignored(at(".ph/hosts/lab/web"))).toBe(false);
    expect(ignored(at(".ph/hosts/lab/web/routes.gen.ts"))).toBe(false);
    expect(ignored(at(".ph/hosts/other.gen.ts"))).toBe(true);
    expect(ignored(at(CONNECT_ROUTES_GEN))).toBe(true);
  });

  it("ignores all of .ph without routes", () => {
    expect(ignoreDotPhButRouteTree(root, false)(at(CONNECT_ROUTES_GEN))).toBe(
      true,
    );
  });
});

describe("the dev watcher's build-output filter", () => {
  const root = join(tmpdir(), "ph-watch");
  const at = (path: string) => join(root, path);

  it("ignores the project's dist and a Tauri shell's target, nothing else", () => {
    const ignored = ignoreBuildOutput(root);
    expect(ignored(at("dist/assets/index-abc.js"))).toBe(true);
    expect(ignored(at("hosts/desktop/tauri-shell/target/debug/app.exe"))).toBe(
      true,
    );
    expect(ignored(at("src-tauri/target/release/x"))).toBe(true);
    expect(ignored(at("dist"))).toBe(false);
    expect(ignored(at("distro/notes.md"))).toBe(false);
    expect(ignored(at("editors/dist-view/index.tsx"))).toBe(false);
    expect(ignored(at("hosts/desktop/tauri-shell/src/main.rs"))).toBe(false);
  });
});
