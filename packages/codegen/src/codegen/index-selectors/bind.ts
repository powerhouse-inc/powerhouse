import type {
  DefinitionDiagnostic,
  IndexSelectorProgram,
} from "document-model";
import { resolve } from "node:path";
import { ts } from "ts-morph";
import {
  compileSelectorBindings,
  type CompileIndexSelectorsInput,
  type CompiledIndexSelectors,
} from "./index.js";
import { diagnostic, type Member, SourceGraph, SourceIssue } from "./source.js";

export interface BoundIndexSelectors extends CompiledIndexSelectors {
  /** Complete replacements for the changed files, keyed by absolute source path. */
  readonly source: Readonly<Record<string, string>>;
}

type Edit = {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
};
type FileEdits = {
  readonly original: string;
  readonly alias: string;
  readonly edits: Map<number, Edit>;
};

function editFor(
  member: Member,
  alias: string,
  program: IndexSelectorProgram,
): Edit {
  const original = member.getText();
  const method = ts.isMethodDeclaration(member);
  const shorthand = ts.isShorthandPropertyAssignment(member.parent);
  const callback = method
    ? "function" + original.slice(member.name.end - member.getStart())
    : original;
  const name = method ? member.name.getText() : original;
  const prefix = method || shorthand ? name + ": " : "";
  return {
    start: member.getStart(),
    end: member.end,
    replacement:
      prefix +
      alias +
      "(" +
      callback +
      ", " +
      JSON.stringify(program.programDigest) +
      ")",
  };
}

function output(file: FileEdits) {
  let text = file.original;
  for (const { start, end, replacement } of [...file.edits.values()].sort(
    (a, b) => b.start - a.start,
  )) {
    text = text.slice(0, start) + replacement + text.slice(end);
  }
  const insertion = text.startsWith("#!") ? text.indexOf("\n") + 1 : 0;
  const marker =
    "import { markModelIndexSelector as " +
    file.alias +
    ' } from "document-model";\n';
  return text.slice(0, insertion) + marker + text.slice(insertion);
}

/** Compile and stamp the same source graph without executing package code or changing authored files. */
export function bindModelIndexSelectors(
  input: CompileIndexSelectorsInput | readonly CompileIndexSelectorsInput[],
): BoundIndexSelectors {
  return bindSelectorGraphs(input, new Map());
}

export function bindSelectorGraphs(
  input: CompileIndexSelectorsInput | readonly CompileIndexSelectorsInput[],
  graphs: Map<string, SourceGraph>,
): BoundIndexSelectors {
  const entries: readonly CompileIndexSelectorsInput[] = Array.isArray(input)
    ? input
    : [input];
  const changed = new Map<string, FileEdits>();
  const checked = new Map<string, IndexSelectorProgram>();
  const diagnostics: DefinitionDiagnostic[] = [];
  for (const request of entries) {
    const entry = resolve(request.entry);
    const graph = graphs.get(entry) ?? new SourceGraph(entry);
    graphs.set(entry, graph);
    const compiled = compileSelectorBindings(request, graph);
    diagnostics.push(...compiled.diagnostics);
    try {
      for (const { program, member } of compiled.bindings) {
        const source = member.getSourceFile();
        const path = resolve(source.fileName);
        let file = changed.get(path);
        if (!file) {
          let alias = "__phMarkSelector";
          while (source.text.includes(alias)) alias += "_";
          file = { alias, original: source.text, edits: new Map() };
          changed.set(path, file);
        }
        const edit = editFor(member, file.alias, program);
        const existing = file.edits.get(edit.start);
        const id = JSON.stringify(program.id);
        const previous = checked.get(id);
        if (
          source.text !== file.original ||
          (existing && existing.replacement !== edit.replacement) ||
          (previous && previous.artifactDigest !== program.artifactDigest)
        ) {
          throw new SourceIssue(
            member,
            "Conflicting source snapshots or program identities for one selector.",
            "REVISION",
          );
        }
        file.edits.set(edit.start, edit);
        checked.set(id, program);
      }
    } catch (error) {
      if (!(error instanceof SourceIssue)) throw error;
      diagnostics.push(diagnostic(graph, request, error));
    }
  }
  if (diagnostics.length) return { programs: [], source: {}, diagnostics };
  return {
    programs: [...checked.keys()].sort().map((key) => checked.get(key)!),
    source: Object.fromEntries(
      [...changed.keys()]
        .sort()
        .map((path) => [path, output(changed.get(path)!)]),
    ),
    diagnostics,
  };
}
