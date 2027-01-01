import { trackStudioConfig } from "./studio-env.js";
import type { SelectorManifest } from "@powerhousedao/codegen/index-selectors";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileVersion } from "@powerhousedao/shared/clis/real-paths";
import {
  normalizePath,
  type Environment,
  type Plugin,
  type ViteDevServer,
} from "vite";

async function prepare(
  root: string,
  barrel: string,
  signal: AbortSignal,
  manifest: SelectorManifest | undefined,
  observe: (
    file: string,
    version: string,
    kind?: "directory" | "config",
  ) => void,
) {
  if (
    !manifest?.selectors.length &&
    (!existsSync(barrel) ||
      !/\bindexSelectorPrograms\b/.test(readFileSync(barrel, "utf8")))
  )
    return;
  const { prepareIndexSelectorSources, prepareLiveIndexSelectorSources } =
    await import("@powerhousedao/codegen/index-selectors");
  signal.throwIfAborted();
  return manifest
    ? prepareIndexSelectorSources(root, manifest)
    : prepareLiveIndexSelectorSources(root, signal, observe);
}

interface Session {
  controller: AbortController;
  server?: Pick<ViteDevServer, "environments">;
  onRead?: (
    phase: "start" | "ready" | "failed",
    versions?: ReadonlyMap<string, string>,
    directories?: ReadonlyMap<string, string>,
  ) => void;
  pending?: ReturnType<typeof prepare>;
  previous?: Awaited<ReturnType<typeof prepare>>;
  failedInputs?: ReadonlySet<string>;
  resolvingConfig?: boolean;
}

/** Connect loads the project as live modules, even when the worker uses its package bundle. */
export function indexSelectorsPlugin(
  root: string,
  manifest?: SelectorManifest,
): Plugin {
  const project = realpathSync.native(root);
  const barrel = resolve(project, "document-models/index.ts");
  const models = normalizePath(resolve(project, "document-models")) + "/";
  const controls = new Set([
    barrel,
    resolve(project, "powerhouse.config.json"),
    resolve(project, "tsconfig.json"),
    resolve(project, "package.json"),
  ]);
  // Vite reuses inline plugins and configures the next server before closing
  // the old one. Only environments of the same server share discovery.
  const sessions = new WeakMap<Environment, Session>();
  // One Vite event shares its read callback across environments. Events can
  // overlap while the first environment awaits discovery.
  const updates = new WeakMap<() => unknown, Promise<Set<string>>>();

  async function close(environment: Environment) {
    const session = sessions.get(environment);
    if (!session) return;
    session.controller.abort();
    await session.pending?.catch(() => undefined);
    if (sessions.get(environment) === session) sessions.delete(environment);
  }

  function read(session: Session) {
    const { signal } = session.controller;
    if (session.pending) return session.pending;
    session.onRead?.("start");
    const versions = new Map<string, string>();
    const directories = new Map<string, string>();
    session.pending = prepare(
      project,
      barrel,
      signal,
      manifest,
      (path, version, kind) => {
        if (kind === "config" && session.server)
          trackStudioConfig(session.server.environments.client, path, version);
        (kind === "directory" ? directories : versions).set(path, version);
      },
    ).then(
      (current) => {
        signal.throwIfAborted();
        session.previous = current;
        session.failedInputs = undefined;
        session.onRead?.("ready", versions);
        return current;
      },
      (error: unknown) => {
        if (!signal.aborted) {
          session.failedInputs = new Set([
            ...versions.keys(),
            ...directories.keys(),
          ]);
          session.onRead?.("failed", versions, directories);
        }
        throw error;
      },
    );
    return session.pending;
  }

  async function refresh(session: Session, path: string) {
    const affected = new Set<string>();
    const prior = session.pending;
    if (!prior) return affected;
    await prior.catch(() => undefined);
    if (session.controller.signal.aborted) return affected;
    if (
      !controls.has(path) &&
      !session.previous?.dependencies.has(path) &&
      !session.failedInputs?.has(path) &&
      !session.failedInputs?.has(dirname(path))
    )
      return affected;
    // The first or last selector can change which modules need a stamp. Keep
    // the last successful set across an invalid edit so a repair reloads both.
    for (const name of session.previous?.files.keys() ?? []) affected.add(name);
    // Vite drops the changed file before it calls hotUpdate. Evict both ends
    // now so requests during compilation cannot reuse an old declaration.
    for (const environment of Object.values(
      session.server?.environments ?? {},
    )) {
      const graph = environment.moduleGraph;
      if (controls.has(path)) {
        for (const name of graph.fileToModulesMap.keys())
          if (name.startsWith(models)) graph.onFileChange(name);
      }
      for (const name of affected) graph.onFileChange(normalizePath(name));
    }
    // Edits queued behind the same discovery share its replacement. Otherwise
    // an older child can outlive the one that closeBundle waits for.
    if (session.pending === prior) session.pending = undefined;
    const current = await read(session).catch(() => undefined);
    for (const name of current?.files.keys() ?? []) affected.add(name);
    return affected;
  }

  return {
    name: "ph-connect-index-selectors",
    configureServer({ watcher, environments, config }) {
      const session: Session = {
        controller: new AbortController(),
        server: { environments },
      };
      for (const environment of Object.values(environments))
        sessions.set(environment, session);
      if (config.server.watch === null || config.server.hmr === false) return;
      session.resolvingConfig =
        config.resolve.tsconfigPaths &&
        existsSync(resolve(project, "tsconfig.json"));
      // A save can be absorbed by the initial crawl or delayed by a polling
      // watcher. Only follow live inputs. A change during discovery must not
      // become the new baseline when that discovery completes.
      let observed = new Map<string, string>();
      let missing = new Map<string, string>();
      let timer: NodeJS.Timeout | undefined;
      session.onRead = (phase, versions, directories) => {
        const next = new Map<string, string>();
        const inputs = new Set([
          ...controls,
          ...(session.previous?.dependencies ?? []),
        ]);
        missing = new Map(directories);
        if (phase === "failed" && versions) {
          for (const file of versions.keys()) inputs.add(file);
          for (const file of versions.keys()) {
            if (controls.has(file)) continue;
            const dir = dirname(file);
            if (!missing.has(dir)) missing.set(dir, fileVersion([dir]));
          }
        }
        for (const file of inputs) {
          const prior =
            phase === "start"
              ? undefined
              : (observed.get(file) ?? versions?.get(file));
          next.set(file, prior ?? fileVersion([file]));
        }
        // Missing candidates are polled below. Asking the native watcher to
        // follow them can add an entire directory when it appears.
        if (phase !== "start") {
          const files = [...inputs].filter(
            (file) => !controls.has(file) && next.get(file),
          );
          if (files.length) watcher.add(files);
        }
        observed = next;
        timer ??= setInterval(() => {
          for (const [dir, before] of missing) {
            if (fileVersion([dir]) === before) continue;
            missing.clear();
            watcher.emit("change", normalizePath(barrel));
            return;
          }
          for (const [file, previous] of observed) {
            const current = fileVersion([file]);
            if (current === previous) continue;
            observed.set(file, current);
            // Vite retries failed import resolutions only on creation.
            watcher.emit(previous ? "change" : "add", normalizePath(file));
          }
        }, 1000).unref();
      };
      session.controller.signal.addEventListener(
        "abort",
        () => clearInterval(timer),
        { once: true },
      );
    },
    async buildStart() {
      if (this.environment.mode !== "build") return;
      if (sessions.has(this.environment)) await close(this.environment);
      sessions.set(this.environment, { controller: new AbortController() });
    },
    closeBundle() {
      return close(this.environment);
    },
    closeWatcher() {
      return close(this.environment);
    },
    resolveId: {
      order: "pre",
      async handler() {
        // A missing tsconfig parent can stop Vite before the first load hook.
        // Register the config inputs before it tries to resolve a module.
        const session = sessions.get(this.environment);
        if (!session?.resolvingConfig || session.controller.signal.aborted)
          return;
        await read(session).catch(() => undefined);
        session.resolvingConfig = false;
      },
    },
    load(id) {
      if (id.startsWith("\0") || id.includes("?")) return;
      const session = sessions.get(this.environment);
      if (!session || session.controller.signal.aborted) return;
      const file = resolve(id);
      return read(session).then(
        (prepared) => {
          if (!prepared) return null;
          const source = prepared.files.get(file);
          if (source !== undefined && !session.server && this.meta.watchMode) {
            for (const dependency of prepared.dependencies)
              this.addWatchFile(dependency);
          }
          return source ?? null;
        },
        (error: unknown) => {
          if (
            !session.server ||
            normalizePath(file).startsWith(models) ||
            session.failedInputs?.has(file) ||
            session.previous?.files.has(file)
          )
            throw error;
          return null;
        },
      );
    },
    hotUpdate: {
      order: "pre",
      async handler(ctx) {
        const session = sessions.get(this.environment);
        if (!session) return;
        let update = updates.get(ctx.read);
        if (!update) {
          update = refresh(session, resolve(ctx.file));
          updates.set(ctx.read, update);
        }
        const files = await update;
        if (!files.size || session.controller.signal.aborted) return;
        const affected = new Set(ctx.modules);
        for (const file of files) {
          const modules = this.environment.moduleGraph.getModulesByFile(
            normalizePath(file),
          );
          if (modules) for (const module of modules) affected.add(module);
        }
        return [...affected];
      },
    },
  };
}
