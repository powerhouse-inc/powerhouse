import type {
  IndexField,
  IndexHandle,
} from "@powerhousedao/shared/definition/internal";
import { dirname, resolve, sep } from "node:path";
import type { IndexManifest } from "./types.js";

function scalar(field: IndexField, nullable = field.nullable) {
  const type =
    field.codec === "enum-v1"
      ? field.enumValues!.map((v) => JSON.stringify(v)).join(" | ")
      : field.codec === "boolean-v1"
        ? "boolean"
        : field.codec === "int-v1" || field.codec === "float-v1"
          ? "number"
          : "string";
  return nullable ? `${type} | null` : type;
}

function argumentChecks(plan: IndexHandle, i: number) {
  const lines: string[] = [];
  const params = Object.entries(plan.parameters ?? {});
  if (params.length) {
    const required = params.some(
      ([, field]) => field.required && field.default === undefined,
    );
    const fields = params.map(([name, field]) => {
      const mandatory = field.required && field.default === undefined;
      const type =
        field.maxItems === undefined
          ? scalar(field)
          : `readonly (${scalar(field)})[]${field.nullable ? " | null" : ""}`;
      return `${JSON.stringify(name)}${mandatory ? "" : "?"}:${type}`;
    });
    lines.push(
      `type Parameters${i}=Require<Same<Pick<Args${i},"params">,{params${required ? "" : "?"}:{${fields.join(";")}}}>>;`,
    );
  }
  if (
    plan.dependencies.some(
      ({ kind }) => kind === "external" || kind === "operations",
    )
  )
    lines.push(
      `type Cut${i}=Require<Same<Args${i}["cut"],import("document-model").HistoryCut>>;`,
    );
  if (plan.access?.scope === "drive") {
    const slots = new Map([
      ["driveId", true],
      ["folderId", false],
    ]);
    for (const { drive, folder } of Object.values(plan.access.sources ?? {})) {
      slots.set(drive, true);
      if (folder) slots.set(folder, false);
    }
    for (const [j, [slot, required]] of [...slots.entries()].entries()) {
      const name = JSON.stringify(slot);
      lines.push(
        `type Scope${i}_${j}=Require<Same<Pick<Args${i},${name}>,{${name}${required ? "" : "?"}:string}>>;`,
      );
    }
  }
  return lines;
}

function probe(manifest: IndexManifest) {
  const lines = [
    'import type * as packageModels from "./index.js";',
    'import type {IndexArgsOf,IndexHitOf,IndexKeyOf} from "document-model";',
    "type Require<T extends true>=T;",
    "type HasAny<T,D extends 0[] = []> = 0 extends (1 & T) ? true : D['length'] extends 4 ? false : T extends readonly unknown[] ? HasAny<T[number],[0,...D]> : T extends object ? {[P in keyof T]-?: HasAny<T[P],[0,...D]>}[keyof T] : false;",
    "type Same<A,B> = true extends HasAny<A> ? false : [A] extends [B] ? [B] extends [A] ? true : false : false;",
  ];
  const collection = new Map<string, string[]>();
  for (const [i, { plan, handle }] of manifest.plans.entries()) {
    const parts = handle.exportPath.map((name) => `[${JSON.stringify(name)}]`);
    const path = `(typeof packageModels)${parts.join("")}`;
    const map = `(typeof packageModels)${parts.slice(0, -1).join("")}`;
    collection.set(map, [...(collection.get(map) ?? []), plan.name]);
    const expected = plan.key
      .map((k) => scalar(k, k.nullable && k.nulls !== "skip"))
      .join(",");
    lines.push(
      `type Handle${i} = ${path};`,
      `type Hit${i} = IndexHitOf<Handle${i}>;`,
      `type Args${i} = IndexArgsOf<Handle${i}>;`,
      `type Source${i} = Require<Same<Handle${i}["source"],${JSON.stringify(plan.source)}>>;`,
      `type Kind${i} = Require<Same<Handle${i}["kind"],${JSON.stringify(plan.kind)}>>;`,
      `type Key${i} = Require<Same<IndexKeyOf<Handle${i}>,readonly [${expected}]>>;`,
      ...argumentChecks(plan, i),
    );
    if (plan.source === "model") {
      lines.push(
        `type Name${i} = Require<Same<Handle${i}["name"],${JSON.stringify(plan.name)}>>;`,
        `type Mode${i} = Require<Same<Handle${i}["mode"],${JSON.stringify(plan.mode)}>>;`,
        `type Version${i} = Require<Same<Handle${i}["version"],${plan.version}>>;`,
        `type Document${i}=Require<Same<Pick<Hit${i},"documentId"|"branch">,{documentId:string;branch:string}>>;`,
      );
    }
    if (plan.kind !== "ordered") {
      const ranking = plan.kind === "spatial" ? "distance" : "score";
      lines.push(
        `type Ranking${i}=Require<Same<Hit${i}["${ranking}"],number>>;`,
      );
    }
    if (plan.itemId) {
      const type =
        "type" in plan.itemId
          ? "string"
          : `readonly [${plan.itemId.map(() => "string").join(",")}]`;
      lines.push(`type Identity${i}=Require<Same<Hit${i}["itemId"],${type}>>;`);
    }
    if (plan.mode === "union" && plan.arms?.length)
      lines.push(
        `type Arms${i}=Require<Same<Hit${i}["arm"],${plan.arms.map((_, j) => j).join("|")}>>;`,
      );
    const payload = Object.keys(plan.include);
    if (payload.length)
      lines.push(
        `type PayloadNames${i}=Require<Same<keyof Hit${i}["value"],${payload.map((name) => JSON.stringify(name)).join("|")}>>;`,
      );
    else
      lines.push(
        `type NoPayload${i}=Require<"value" extends keyof Hit${i} ? false : true>;`,
      );
    for (const [j, [name, field]] of Object.entries(plan.include).entries()) {
      lines.push(
        `type Payload${i}_${j}=Require<Same<Hit${i}["value"][${JSON.stringify(name)}],${scalar(field)}>>;`,
      );
    }
  }
  for (const [i, [map, names]] of [...collection].entries()) {
    lines.push(
      `type Names${i}=Require<Same<keyof ${map},${names.map((s) => JSON.stringify(s)).join("|")}>>;`,
    );
  }
  if (manifest.exportsRestrictions) {
    lines.push(
      "type Rules=typeof packageModels.indexRestrictions;",
      "type Restrictions=Require<Same<0 extends (1 & Rules)?true:false,false>>;",
      "type RuleItems=Require<Rules extends readonly unknown[]?true:false>;",
    );
    if (!manifest.plans.some(({ plan }) => plan.source === "package"))
      lines.push(
        "type EmptyPackage=Require<Same<keyof typeof packageModels.indexes,never>>;",
      );
  }
  if (manifest.selectors.length)
    lines.push(
      'type Programs=Require<Same<typeof packageModels.indexSelectorPrograms,readonly import("document-model").IndexSelectorProgram[]>>;',
    );
  return lines.join("\n");
}

export async function verifyIndexDeclarations(
  file: string,
  manifest: IndexManifest,
): Promise<readonly string[]> {
  const { default: ts } = await import("typescript-5.9");
  // TypeScript normalizes root names to forward slashes before host calls.
  const virtual = resolve(dirname(file), ".ph-check-index-types.mts")
    .split(sep)
    .join("/");
  const contents = probe(manifest);
  const options = {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    target: ts.ScriptTarget.ESNext,
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const fileExists = host.fileExists.bind(host);
  const readFile = host.readFile.bind(host);
  const getSourceFile = host.getSourceFile.bind(host);
  host.fileExists = (path) => path === virtual || fileExists(path);
  host.readFile = (path) => (path === virtual ? contents : readFile(path));
  host.getSourceFile = (path, ...args) =>
    path === virtual
      ? ts.createSourceFile(virtual, contents, ts.ScriptTarget.ESNext, true)
      : getSourceFile(path, ...args);
  const program = ts.createProgram([virtual, file], options, host);
  return ts.getPreEmitDiagnostics(program).map((diagnostic) => {
    const reason = ts.flattenDiagnosticMessageText(diagnostic.messageText, " ");
    if (!diagnostic.file || diagnostic.start === undefined) return reason;
    const line = diagnostic.file.getLineAndCharacterOfPosition(
      diagnostic.start,
    ).line;
    return diagnostic.file.fileName === virtual
      ? `${contents.split("\n")[line]} ${reason}`
      : reason;
  });
}
