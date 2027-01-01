import {
  ModelIndexError,
  checkIndexSelectorRevision,
  sealIndexSelectorProgram,
  type DefinitionDiagnostic,
  type IndexSelectorProgram,
  type IndexSelectorRevision,
} from "document-model";
import { ts } from "ts-morph";
import { versionEntries } from "./declarations.js";
import { SelectorCompiler } from "./lower.js";
import { checkReturn } from "./results.js";
import {
  diagnostic,
  isFunction,
  SourceGraph,
  SourceIssue,
  type CompilerInput,
  type Member,
  type SelectorCall,
} from "./source.js";

export type CompileIndexSelectorsInput = CompilerInput & {
  /** Previous approvals, including retired selector IDs. */
  readonly history?: readonly IndexSelectorRevision[];
};

export interface CompiledIndexSelectors {
  readonly programs: readonly IndexSelectorProgram[];
  readonly diagnostics: readonly DefinitionDiagnostic[];
}

function validateOptions(
  graph: SourceGraph,
  node: Member,
  options: ReadonlyMap<string, Member>,
  many: boolean,
) {
  function invalid(
    field: string,
    message: string,
    code: "SELECTOR" | "ACCESS" = "SELECTOR",
  ): never {
    throw new SourceIssue(
      options.get(field) ?? node,
      message,
      code,
      "Declare exactly one input projection, a nonempty key and the output descriptors required by the selector.",
      undefined,
      field,
    );
  }
  for (const field of options.keys()) {
    if (
      ![
        "inputs",
        "reads",
        "revision",
        "select",
        "key",
        "include",
        "id",
      ].includes(field)
    )
      invalid(field, "Unknown selector option " + field + ".");
  }
  const inputs = options.get("inputs");
  const reads = options.get("reads");
  if (!!inputs === !!reads || (inputs && !graph.fields(inputs).size)) {
    invalid(
      "inputs",
      "Selectors require exactly one nonempty inputs or reads declaration.",
    );
  }
  if (reads) {
    const list = graph.resolve(reads);
    if (!ts.isArrayLiteralExpression(list) || !list.elements.length)
      invalid("reads", "Expected a nonempty selector root list.");
    const seen = new Set<string>();
    for (const item of list.elements) {
      const root = graph.resolve(item);
      if (
        !ts.isStringLiteralLike(root) ||
        !["header", "state.document", "state.global", "state.local"].includes(
          root.text,
        ) ||
        seen.has(root.text)
      ) {
        invalid(
          "reads",
          "Expected distinct approved selector roots.",
          "ACCESS",
        );
      }
      seen.add(root.text);
    }
  }
  const key = options.get("key");
  const tuple = key && graph.resolve(key);
  if (!tuple || (ts.isArrayLiteralExpression(tuple) && !tuple.elements.length))
    invalid("key", "Declare a nonempty selector key.");
  const id = options.get("id");
  const identity = id && graph.resolve(id);
  if (
    many !== !!id ||
    (identity &&
      ts.isArrayLiteralExpression(identity) &&
      !identity.elements.length)
  )
    invalid("id", "Supply a nonempty identity only for computeMany.");
  const include = options.get("include");
  if (include && !graph.fields(include).size)
    invalid("include", "Declare a nonempty selector payload map.");
}

function compileOne(
  source: SourceGraph,
  input: CompileIndexSelectorsInput,
  name: string,
  { node, many, inputs }: SelectorCall,
) {
  const graph = source.withInputs(inputs);
  if (node.arguments.length !== 1)
    throw new SourceIssue(node, "Supply one selector configuration.");
  const options = graph.fields(node.arguments[0]);
  const revisionOption = options.get("revision");
  const value = revisionOption && graph.resolve(revisionOption);
  const revision = value && ts.isNumericLiteral(value) ? Number(value.text) : 0;
  if (!Number.isSafeInteger(revision) || revision < 1) {
    throw new SourceIssue(
      revisionOption ?? node,
      "A positive integer selector revision is required.",
      "REVISION",
      (value && graph.parameterRepair(value)) ??
        "Use a positive integer literal or an immutable numeric constant.",
    );
  }
  validateOptions(graph, node, options, many);
  const select = options.get("select");
  const traced = select && graph.trace(select);
  const fn = traced?.value;
  if (!traced || !fn || !isFunction(fn)) {
    throw new SourceIssue(
      select ?? node,
      "Cannot resolve the select function " + (select?.getText() ?? "") + ".",
      "SELECTOR",
      (fn && graph.parameterRepair(fn)) ??
        "Use a synchronous function or a statically imported selector.",
      select?.getText(),
    );
  }
  const body = new SelectorCompiler(source).compile(fn);
  const program = sealIndexSelectorProgram({
    id: [input.documentType, input.version, name, "select"],
    revision,
    body,
    toolchain: "powerhouse.index-selector/1 typescript/" + ts.version,
  });
  checkReturn(graph, fn, program.body, options, many);
  if (input.history) checkIndexSelectorRevision(program, input.history);
  return { program, member: traced.member };
}

/** Analyze authored TS/JS and return a complete, ordered set of portable programs, or diagnostics and no programs. */
export function compileIndexSelectors(
  input: CompileIndexSelectorsInput,
  graph = new SourceGraph(input.entry),
): CompiledIndexSelectors {
  const { bindings, diagnostics } = compileSelectorBindings(input, graph);
  return { programs: bindings.map(({ program }) => program), diagnostics };
}

/** Keep the checked member together with its program until the final source edit. */
export function compileSelectorBindings(
  input: CompileIndexSelectorsInput,
  graph: SourceGraph,
): {
  bindings: ReturnType<typeof compileOne>[];
  diagnostics: DefinitionDiagnostic[];
} {
  const bindings = new Map<string, ReturnType<typeof compileOne>>();
  const diagnostics: DefinitionDiagnostic[] = [];
  const entry = graph.program.getSourceFile(graph.entry);
  if (!entry) {
    return {
      bindings: [],
      diagnostics: [
        {
          code: "PH-DM-INDEX-SOURCE",
          phase: "definition",
          severity: "error",
          path: ["version", "indexes"],
          definition: {
            kind: "document-model",
            key: input.documentType,
            version: input.version,
          },
          source: graph.source(),
          message: "The model source could not be read.",
          repair: "Supply the authored version or family entry.",
        },
      ],
    };
  }
  function report(error: unknown, origin: ts.Node, name?: string) {
    let issue: SourceIssue;
    if (error instanceof SourceIssue) issue = error;
    else if (error instanceof ModelIndexError) {
      issue = new SourceIssue(
        origin,
        error.message,
        error.code === "PH-DM-INDEX-REVISION"
          ? "REVISION"
          : error.code === "PH-DM-INDEX-LIMIT"
            ? "LIMIT"
            : "SELECTOR",
        error.repair,
      );
    } else if (error instanceof RangeError) {
      issue = new SourceIssue(
        origin,
        "Selector source exceeds the supported nesting depth.",
        "LIMIT",
      );
    } else throw error;
    diagnostics.push(
      diagnostic(
        graph,
        input,
        issue,
        name,
        name
          ? (issue.field ?? (issue.code === "REVISION" ? "revision" : "select"))
          : undefined,
        origin,
      ),
    );
  }
  try {
    for (const error of graph.program.getSyntacticDiagnostics()) {
      if (graph.program.isSourceFileFromExternalLibrary(error.file)) continue;
      throw new SourceIssue(
        error.file,
        ts.flattenDiagnosticMessageText(error.messageText, "\n"),
        "SELECTOR",
        "Fix the syntax in the model source.",
      );
    }
    for (const entryPoint of versionEntries(graph, input)) {
      const resolved = graph.selectorCalls(entryPoint);
      for (const issue of resolved.diagnostics) {
        diagnostics.push({
          ...issue,
          definition: {
            kind: "document-model",
            key: input.documentType,
            version: input.version,
          },
          source: graph.source(entryPoint),
        });
      }
      for (const [name, call] of resolved.calls) {
        const { node } = call;
        try {
          const binding = compileOne(graph, input, name, call);
          if (bindings.has(name))
            throw new SourceIssue(
              node,
              "Duplicate selector name " + name + ".",
              "NAME",
              "Give each selector a unique index name.",
            );
          bindings.set(name, binding);
        } catch (error) {
          report(error, node, name);
        }
      }
    }
  } catch (error) {
    report(error, entry);
  }
  return {
    bindings: diagnostics.length
      ? []
      : [...bindings.keys()].sort().map((name) => bindings.get(name)!),
    diagnostics,
  };
}
