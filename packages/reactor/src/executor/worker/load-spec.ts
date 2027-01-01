import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import type { DocumentModelSpec, FactorySpec } from "./protocol.js";

// Keeping Node's URL import separate also lets browser bundlers transform
// the worker loader without rewriting one dynamic import inside another.
export async function resolveModuleFile(filePath: string) {
  const { fileURLToPath, pathToFileURL } = await import("node:url");
  const url = pathToFileURL(filePath);
  return { filePath: fileURLToPath(url), href: url.href };
}

/** Imports `spec.module` and calls the export with `spec.initArgs`, or returns it if not a function. */
export async function defaultLoadFactory(spec: FactorySpec): Promise<unknown> {
  const ref = spec.module;
  let specifier: string;
  if ("filePath" in ref)
    specifier = (await resolveModuleFile(ref.filePath)).href;
  else specifier = ref.packageName;
  const mod = (await import(/* @vite-ignore */ specifier)) as Record<
    string,
    unknown
  >;
  const exported = mod[ref.exportName];
  if (typeof exported === "function") {
    return (exported as (args: unknown) => unknown)(spec.initArgs);
  }
  return exported;
}

/** Loads the document model module a manifest entry's spec names. */
export async function loadDocumentModelSpec(
  spec: DocumentModelSpec,
): Promise<DocumentModelModule> {
  return (await defaultLoadFactory(spec)) as DocumentModelModule;
}
