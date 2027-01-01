import {
  COMMONJS_DEFINITION_SOURCE,
  COMMONJS_DEFINITION_SOURCE_REPAIR,
} from "@powerhousedao/shared/clis/definition-sources";
import type { Sha256Digest } from "@powerhousedao/shared/document-model";
import type {
  ModelCreation,
  TypeScriptSourceImportInterface,
} from "document-model/tooling";
import { modelCreationJournal } from "./model-creations.js";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * A fresh package revision per run, so `ph model` never reuses
 * a module evaluated before an edit.
 */
export function uncachedDefinitionSourceRevision(): Sha256Digest {
  return `sha256:${createHash("sha256").update(randomUUID()).digest("hex")}`;
}

type ViteModule = {
  readonly file: string | null;
  readonly importedModules: ReadonlySet<ViteModule>;
};

type ViteServer = {
  readonly environments: {
    readonly ssr: {
      readonly moduleGraph: {
        ensureEntryFromUrl(url: string): Promise<ViteModule>;
      };
    };
  };
  importModule(url: string): Promise<Record<string, unknown>>;
  takeCreations(): readonly ModelCreation[];
  close(): Promise<void>;
};

type Environment = {
  readonly server: Promise<ViteServer> | undefined;
  readonly cacheDir: string | undefined;
  readonly sourceFiles: Map<string, readonly string[]>;
  readonly creations: Map<string, readonly ModelCreation[]>;
};

/**
 * ph-cli's `ph model` commands import model sources
 * through the one TypeScript import adapter codegen already owns.
 */
export class ViteTypeScriptSourceImportAdapter implements TypeScriptSourceImportInterface {
  readonly #sources: ReadonlyMap<string, string>;
  readonly #onSourceRead?: (file: string) => void;
  #revision: Sha256Digest | undefined;
  #environment: Environment = {
    server: undefined,
    cacheDir: undefined,
    sourceFiles: new Map(),
    creations: new Map(),
  };

  /** `sources` holds the text to evaluate instead of a file's own, by package-relative path. */
  constructor(
    sources: ReadonlyMap<string, string> = new Map(),
    onSourceRead?: (file: string) => void,
  ) {
    this.#sources = sources;
    this.#onSourceRead = onSourceRead;
  }

  async importModule(request: {
    readonly packageRoot: string;
    readonly specifier: `./${string}`;
    readonly packageRevision: Sha256Digest;
  }): Promise<Readonly<Record<string, unknown>>> {
    if (this.#revision !== request.packageRevision) {
      const superseded = this.#environment;
      const cacheDir = mkdtempSync(join(tmpdir(), "ph-definition-vite-"));
      this.#revision = request.packageRevision;
      this.#environment = {
        server: createViteServer(
          request.packageRoot,
          cacheDir,
          this.#sources,
          this.#onSourceRead,
        ),
        cacheDir,
        sourceFiles: new Map(),
        creations: new Map(),
      };
      await closeEnvironment(superseded);
    }
    const environment = this.#environment;
    const server = await environment.server;
    if (server === undefined) throw new Error("The Vite server was closed.");
    try {
      const { namespace, files } = await importPhysicalModule(
        server,
        request.packageRoot,
        request.specifier,
      );
      environment.sourceFiles.set(request.specifier, files);
      return namespace;
    } finally {
      const created = server.takeCreations();
      if (created.length) environment.creations.set(request.specifier, created);
    }
  }

  modelCreations(specifier: string): readonly ModelCreation[] {
    return this.#environment.creations.get(specifier) ?? [];
  }

  filesImportedBy(specifier: string): readonly string[] {
    return this.#environment.sourceFiles.get(specifier) ?? [];
  }

  async disposeRevision(revision?: Sha256Digest): Promise<void> {
    if (revision !== undefined && revision !== this.#revision) return;
    const superseded = this.#environment;
    this.#revision = undefined;
    this.#environment = {
      server: undefined,
      cacheDir: undefined,
      sourceFiles: new Map(),
      creations: new Map(),
    };
    await closeEnvironment(superseded);
  }
}

/**
 * Imports the file the definition-source resolver checked. A root-relative
 * URL is Vite route syntax, so `./@fs/...` would name another file. A file
 * URL of the real path names this one, and the check refuses any path Vite
 * still resolves to a different file.
 */
async function importPhysicalModule(
  server: ViteServer,
  packageRoot: string,
  specifier: `./${string}`,
) {
  if (COMMONJS_DEFINITION_SOURCE.test(specifier)) {
    throw new Error(
      `${specifier} is a CommonJS module, and Vite evaluates definition sources as ES modules. ${COMMONJS_DEFINITION_SOURCE_REPAIR}`,
    );
  }
  const file = realpathSync.native(
    resolve(packageRoot, ...specifier.slice(2).split("/")),
  );
  const url = pathToFileURL(file).href;
  // Resolve the same graph entry the module runner will evaluate.
  const entry =
    await server.environments.ssr.moduleGraph.ensureEntryFromUrl(url);
  if (entry.file === null || pathToFileURL(entry.file).href !== url) {
    throw new Error(
      `Vite would evaluate ${entry.file ?? url} instead of ${file}, so the module was not imported. Vite reads "?" and "#" in a module path as a query or hash; move the package to a path without them.`,
    );
  }
  const namespace = await server.importModule(url);
  const seen = new Set<ViteModule>();
  const pending = [entry];
  const files: string[] = [];
  for (const current of pending) {
    if (seen.has(current)) continue;
    seen.add(current);
    const physical = physicalSourceFile(packageRoot, current.file);
    if (physical) files.push(physical);
    pending.push(...current.importedModules);
  }
  return { namespace, files };
}

async function closeEnvironment({ server, cacheDir }: Environment) {
  if (server !== undefined) {
    await server.then(
      (instance) => instance.close(),
      () => undefined,
    );
  }
  if (cacheDir !== undefined) {
    rmSync(cacheDir, { recursive: true, force: true });
  }
}

const PACKAGES_SHARING_MODULE_STATE = [
  "document-model",
  "@powerhousedao/shared",
];

// Both Vite's load hook and the SSR graph can name virtual helpers and
// public URLs. Only physical files are inputs to discovery and draft edits.
function physicalSourceFile(packageRoot: string, id: string | null) {
  if (!id || id.includes("\0")) return;
  const file = id.split(/[?#]/, 1)[0];
  if (!isAbsolute(file)) return;
  if (existsSync(file)) return realpathSync.native(file);
  if (file.startsWith("/")) {
    const asset = join(packageRoot, "public", file);
    if (existsSync(asset)) return realpathSync.native(asset);
  }
}

/**
 * Serves each of `sources` in place of its file. On Windows, Vite can name a
 * module by a short (8.3) or mapped-drive path, so both sides compare as
 * native real paths.
 */
function servedSources(
  packageRoot: string,
  sources: ReadonlyMap<string, string>,
  onSourceRead?: (file: string) => void,
) {
  const texts = new Map(
    [...sources].map(([path, text]) => [
      realpathSync.native(join(packageRoot, path)),
      text,
    ]),
  );
  return {
    name: "ph-served-sources",
    enforce: "pre" as const,
    load(id: string) {
      const physical = physicalSourceFile(packageRoot, id);
      if (!physical) return;
      onSourceRead?.(physical);
      return texts.get(physical);
    },
  };
}

async function createViteServer(
  packageRoot: string,
  cacheDir: string,
  sources: ReadonlyMap<string, string>,
  onSourceRead?: (file: string) => void,
): Promise<ViteServer> {
  const { createServer, createServerModuleRunner } = await import("vite").catch(
    async (error: unknown) => {
      // Leave errors from inside an installed Vite to its own loader.
      if (
        !(error instanceof Error) ||
        !("code" in error) ||
        error.code !== "ERR_MODULE_NOT_FOUND" ||
        !error.message.startsWith("Cannot find package 'vite'")
      ) {
        throw error;
      }
      const { DefinitionError } = await import("document-model");
      throw new DefinitionError([
        {
          code: "PH-IMPORT-FAILED",
          severity: "error",
          phase: "import",
          path: [],
          message:
            "Codegen needs Vite 8 to load TypeScript definitions. Run pnpm add -D vite@^8 in the package that uses @powerhousedao/codegen.",
          repair:
            "Install the optional peer and restart the development server.",
        },
      ]);
    },
  );
  const server = await createServer({
    root: packageRoot,
    configFile: false,
    cacheDir,
    logLevel: "silent",
    appType: "custom",
    plugins: [
      (sources.size > 0 || onSourceRead) &&
        servedSources(packageRoot, sources, onSourceRead),
    ],
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    // A linked Reactor API is still a host dependency. Transforming it
    // for every revision reloads its dependency graph and produces a
    // different Subgraph class from the one the host imports.
    ssr: {
      external: [
        ...PACKAGES_SHARING_MODULE_STATE,
        "@powerhousedao/reactor-api",
      ],
    },
    // Project aliases resolve as they do in Connect, which sets the same flag.
    resolve: { dedupe: PACKAGES_SHARING_MODULE_STATE, tsconfigPaths: true },
  });
  const journal = await modelCreationJournal(
    realpathSync.native(packageRoot),
    server.environments.ssr,
  );
  const runner = createServerModuleRunner(server.environments.ssr, {
    evaluator: journal.evaluator,
    sourcemapInterceptor: false,
    hmr: false,
  });
  return {
    environments: server.environments,
    importModule: (url) => runner.import<Record<string, unknown>>(url),
    takeCreations: journal.takeCreations,
    async close() {
      try {
        await runner.close();
      } finally {
        await server.close();
      }
    },
  };
}
