import { fork } from "node:child_process";
import { z } from "zod";
import { readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { selectorProgramExport } from "./program-export.js";
import type { IndexId, IndexSelectorProgram } from "document-model";
import { bindSelectorGraphs } from "./bind.js";
import type { SourceGraph, CompilerInput } from "./source.js";

export interface SelectorManifest {
  readonly selectors: readonly IndexSelectorProgram[];
  readonly plans: readonly {
    readonly id: IndexId;
    readonly declaration: { readonly specifier: string };
    readonly plan: {
      readonly source: "model" | "package";
      readonly selector?: {
        readonly programDigest?: string;
        readonly revision: number;
      };
    };
  }[];
}

function refuse(message: string): never {
  throw new Error("PH-DM-INDEX-REVISION: " + message);
}

function fillProgramExport(path: string, source: string, programs: string) {
  const placeholder = selectorProgramExport(path, source);
  if (placeholder === "invalid")
    refuse("Expected a generated selector program export.");
  if (placeholder === "missing")
    refuse(
      "Regenerate document-models/index.ts to publish the selector programs.",
    );
  return (
    source.slice(0, placeholder.getStart()) +
    programs +
    source.slice(placeholder.end)
  );
}

export function prepareIndexSelectorSources(
  projectRoot: string,
  manifest: SelectorManifest,
) {
  const approved = new Map(
    manifest.selectors.map((program) => [JSON.stringify(program.id), program]),
  );
  const selectors = [];
  for (const { id, declaration, plan } of manifest.plans) {
    if (id.length !== 3 || plan.source !== "model" || !plan.selector) continue;
    const [documentType, version, name] = id;
    const expected = approved.get(
      JSON.stringify([documentType, version, name, "select"]),
    );
    if (
      !expected ||
      expected.programDigest !== plan.selector.programDigest ||
      expected.revision !== plan.selector.revision
    ) {
      refuse("Missing or inconsistent selector approval for " + name + ".");
    }
    selectors.push({ id, specifier: declaration.specifier });
  }
  const prepared = bind(projectRoot, selectors);
  if (
    approved.size !== manifest.selectors.length ||
    prepared.programs.length !== approved.size ||
    prepared.programs.some(
      (program) =>
        approved.get(JSON.stringify(program.id))?.artifactDigest !==
        program.artifactDigest,
    )
  ) {
    refuse(
      "Selector artifacts changed after the package check. Recheck the model declarations.",
    );
  }
  return { files: prepared.files, dependencies: prepared.dependencies };
}

type Observe = (
  file: string,
  version: string,
  kind?: "directory" | "config",
) => void;
const versionedPath = z.tuple([z.string(), z.string()]);
const inventory = z
  .object({
    files: z.array(versionedPath),
    directories: z.array(versionedPath).optional(),
    configs: z.array(z.string()).optional(),
  })
  .and(
    z.union([
      z.object({ error: z.string() }),
      z.object({
        selectors: z.array(
          z.object({
            specifier: z.string().startsWith("./"),
            id: z.tuple([z.string(), z.number().int(), z.string()]),
          }),
        ),
      }),
    ]),
  );

async function discover(
  projectRoot: string,
  signal?: AbortSignal,
  observe?: Observe,
) {
  signal?.throwIfAborted();
  const entry = new URL(
    "./project.mjs",
    import.meta.resolve("@powerhousedao/codegen/index-selectors"),
  );
  const partial = new Map<string, string>();
  const reply = await new Promise<unknown>((resolve, reject) => {
    const child = fork(entry, [], {
      cwd: projectRoot,
      stdio: ["ignore", "ignore", "inherit", "ipc"],
      execArgv: [],
      timeout: 30_000,
      killSignal: "SIGKILL",
      signal,
    });
    // Both the IPC reply and an abort error can precede process shutdown.
    // On Windows the child holds its working directory open until it exits.
    let message: unknown;
    let failure: Error | undefined;
    child.on("message", (reply: unknown) => {
      if (typeof reply === "object" && reply !== null && "input" in reply) {
        const input = versionedPath.safeParse(reply.input);
        if (input.success) partial.set(...input.data);
      } else message = reply;
    });
    child.once("error", (error) => {
      failure = error;
    });
    child.once("close", (code, endedBy) => {
      if (failure) return reject(failure);
      if (code === 0 && message !== undefined) return resolve(message);
      reject(
        new Error(
          endedBy === "SIGKILL"
            ? "Selector discovery timed out. Run ph model check to inspect the package."
            : "Selector discovery exited before reading the package. Run ph model check.",
        ),
      );
    });
  }).catch((error: unknown) => {
    if (!signal?.aborted)
      for (const [file, version] of partial) observe?.(file, version);
    throw error;
  });
  return inventory.parse(reply);
}

/** Studio has no release manifest. Discover only the selected model versions. */
export async function prepareLiveIndexSelectorSources(
  projectRoot: string,
  signal?: AbortSignal,
  observe?: Observe,
) {
  signal?.throwIfAborted();
  const root = realpathSync.native(projectRoot);
  const discovery = await discover(root, signal, observe);
  signal?.throwIfAborted();
  const configs = new Set(discovery.configs);
  for (const [file, version] of discovery.files)
    observe?.(file, version, configs.has(file) ? "config" : undefined);
  if ("error" in discovery) {
    for (const [dir, version] of discovery.directories ?? [])
      observe?.(dir, version, "directory");
    throw new Error(discovery.error);
  }
  const { selectors } = discovery;
  const { files, dependencies, programs } = bind(root, selectors);
  const expected = new Set(
    selectors.map(({ id }) => JSON.stringify([...id, "select"])),
  );
  for (const program of programs) {
    if (!expected.delete(JSON.stringify(program.id)))
      refuse(
        "The selector declarations changed during discovery. Recheck the model declarations.",
      );
  }
  if (expected.size)
    throw new Error(
      "PH-DM-INDEX-SELECTOR: No checked portable program for " +
        Array.from(expected).join(", ") +
        ". Declare the selector with index.compute directly and run ph model check.",
    );
  for (const [file] of discovery.files) dependencies.add(file);
  return { files, dependencies };
}

function bind(
  projectRoot: string,
  selectors: readonly {
    readonly specifier: string;
    readonly id: readonly [string, number, string];
  }[],
) {
  const barrel = realpathSync.native(
    resolve(projectRoot, "document-models/index.ts"),
  );
  const graphs = new Map<string, SourceGraph>();
  const requests = new Map<string, CompilerInput>();
  for (const {
    specifier,
    id: [documentType, version],
  } of selectors) {
    const entry = resolve(projectRoot, specifier);
    requests.set(JSON.stringify([entry, documentType, version]), {
      entry,
      documentType,
      version,
    });
  }
  const result = bindSelectorGraphs([...requests.values()], graphs);
  if (result.diagnostics.length) {
    throw new Error(
      result.diagnostics
        .map((diagnostic) => diagnostic.code + ": " + diagnostic.message)
        .join("\n"),
    );
  }
  const files = new Map(
    Object.entries(result.source).map(
      ([file, source]) => [realpathSync.native(file), source] as const,
    ),
  );
  const original = files.get(barrel) ?? readFileSync(barrel, "utf8");
  if (selectors.length || /\bindexSelectorPrograms\b/.test(original))
    files.set(
      barrel,
      fillProgramExport(barrel, original, JSON.stringify(result.programs)),
    );
  const dependencies = new Set([barrel]);
  for (const { program } of graphs.values()) {
    for (const file of program.getSourceFiles()) {
      if (file.isDeclarationFile) continue;
      const path = realpathSync.native(file.fileName);
      // TypeScript counts imports through node_modules as external even when
      // the resolved file is editable source in a linked workspace package.
      if (
        !program.isSourceFileFromExternalLibrary(file) ||
        !/[\\/]node_modules[\\/]/.test(path)
      )
        dependencies.add(path);
    }
  }
  return { files, dependencies, programs: result.programs };
}
