import type { DefinitionDiagnostic } from "@powerhousedao/shared/document-model";
import ts from "typescript-5.9";
import { modelWrites } from "./model-inputs.js";
import { checkDeclarationCallback, type IndexCall } from "./reference-check.js";
import { IndexSourceGraph } from "./source-graph.js";

type Position = {
  readonly fileName: string;
  readonly start: number;
  readonly end: number;
};

type Snapshot = {
  readonly root: string;
  readonly files: ReadonlyMap<string, string>;
  readonly imports: ReadonlyMap<string, ReadonlyMap<string, string>>;
};

type Binding = Position & {
  readonly many: boolean;
  readonly inputs: readonly {
    readonly parameter: Position;
    readonly value: Position;
  }[];
};

function position(node: ts.Node): Position {
  return {
    fileName: node.getSourceFile().fileName,
    start: node.getStart(),
    end: node.end,
  };
}

/** Nested expressions can start at the same character. Match the full span. */
function expressionAt(file: ts.SourceFile, site: Position) {
  function visit(node: ts.Node): ts.Expression | undefined {
    if (node.end < site.end || node.pos > site.start) return;
    if (
      ts.isExpression(node) &&
      node.end === site.end &&
      node.getStart() === site.start
    )
      return node;
    return ts.forEachChild(node, visit);
  }
  return visit(file);
}

// Codegen and document-model use separate TypeScript instances. Transfer
// source text and resolved edges, never compiler nodes or a second disk read.
function fromSnapshot({ root, files, imports }: Snapshot) {
  const options: ts.CompilerOptions = {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.Latest,
    jsx: ts.JsxEmit.Preserve,
    noLib: true,
    types: [],
    allowJs: true,
    noEmit: true,
  };
  const host = ts.createCompilerHost(options, true);
  host.getCurrentDirectory = () => root;
  host.fileExists = (file) => files.has(file);
  host.readFile = (file) => files.get(file);
  host.getSourceFile = (path, version) => {
    const text = files.get(path);
    return text === undefined
      ? undefined
      : ts.createSourceFile(path, text, version, true);
  };
  host.resolveModuleNameLiterals = (nodes, from) =>
    nodes.map(({ text }) => {
      const resolvedFileName = imports.get(from)?.get(text);
      return {
        resolvedModule:
          resolvedFileName && files.has(resolvedFileName)
            ? {
                resolvedFileName,
                extension: resolvedFileName.slice(
                  resolvedFileName.lastIndexOf("."),
                ),
              }
            : undefined,
      };
    });
  const program = ts.createProgram([...files.keys()], options, host);
  return new IndexSourceGraph({ root, program, imports });
}

/**
 * Look up the original builder call for each checked index name. This also
 * works when the name and the builder come from different helper modules.
 */
export function createIndexDeclarationResolver(snapshot: Snapshot) {
  const graph = fromSnapshot(snapshot);
  function expression(site: Position) {
    const file = graph.program.getSourceFile(site.fileName);
    return file && expressionAt(file, site);
  }
  function resolve(site: Position) {
    const call = expression(site);
    if (!call || !ts.isCallExpression(call)) return;
    const indexes = graph.option(call.arguments[0], "indexes");
    if (!indexes) return;
    const diagnostics: DefinitionDiagnostic[] = [];
    const origins = new Map<string, IndexCall>();
    const names = checkDeclarationCallback(
      graph,
      indexes,
      {
        source: graph.source(call),
        path: ["version", "indexes"],
      },
      diagnostics,
      { bindings: origins },
      call,
    );
    if (origins.size !== names.length && !diagnostics.length) return;
    const bindings = new Map<string, Binding>();
    for (const [name, { token, factory, inputs }] of origins) {
      if (factory === "index") continue;
      bindings.set(name, {
        ...position(token),
        many: factory === "computeMany",
        inputs: [...inputs].map(([parameter, value]) => ({
          parameter: position(parameter),
          value: position(value),
        })),
      });
    }
    return { diagnostics, bindings };
  }

  // A standalone compiler and a full model check must agree about writes
  // to options and enum members. Use this snapshot for both checks.
  return Object.assign(resolve, {
    optionWrite(site: Position) {
      const node = expression(site);
      const write = node && modelWrites(graph).writeSite(node);
      return write && position(write);
    },
    enumMember(site: Position) {
      const node = expression(site);
      return node && graph.enumMember(node)?.text;
    },
  });
}
