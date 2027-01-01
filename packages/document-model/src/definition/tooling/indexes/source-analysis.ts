import type {
  DefinitionDiagnostic,
  DefinitionSource,
} from "@powerhousedao/shared/document-model";
import ts from "typescript-5.9";
import { toolingDiagnostics } from "../diagnostic-codes.js";
import { packageSpecifier } from "../model-directories.js";
import { INDEX_ENTRY, type IndexSourceEvidence } from "./contract.js";
import { modelIdentity } from "./model-inputs.js";
import { shortestCycle } from "./cycle.js";
import { checkDeclarationCallback } from "./reference-check.js";
import { IndexSourceGraph, memberName } from "./source-graph.js";

type ModelDeclaration = {
  readonly source: DefinitionSource;
  readonly documentType?: string;
  readonly version?: number;
  readonly names: readonly string[];
  readonly references: ReadonlyMap<
    string,
    readonly (readonly (string | number)[])[]
  >;
};

type PackageDeclaration = {
  readonly source: DefinitionSource;
  readonly name: string;
  readonly latestAliases: readonly string[];
};

export type IndexAnalysis = {
  readonly graph: IndexSourceGraph;
  readonly models: ModelDeclaration[];
  readonly packages: PackageDeclaration[];
  readonly diagnostics: DefinitionDiagnostic[];
  readonly evidence: IndexSourceEvidence;
};

function literal(value: ts.Node | undefined) {
  return value && ts.isStringLiteralLike(value) ? value.text : undefined;
}

function versionSubject(graph: IndexSourceGraph, call: ts.CallExpression) {
  const member = call.expression;
  if (
    !ts.isPropertyAccessExpression(member) &&
    !ts.isElementAccessExpression(member)
  )
    return {};
  const model = graph.resolve(member.expression);
  if (ts.isObjectLiteralExpression(model) || ts.isNewExpression(model)) return;
  if (!ts.isCallExpression(model)) return {};
  const { id, version } = modelIdentity(graph, { options: model.arguments[0] });
  return { documentType: id, version };
}

function walk(node: ts.Node, visit: (child: ts.Node) => void) {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

function* projectionCallbacks(
  graph: IndexSourceGraph,
  input: ts.Expression,
  seen = new Set<ts.Expression>(),
): Iterable<ts.Expression | ts.MethodDeclaration> {
  const value = graph.resolve(input);
  if (seen.has(value)) return;
  seen.add(value);
  if (!ts.isObjectLiteralExpression(value)) {
    yield value;
    return;
  }
  for (const property of value.properties) {
    if (ts.isPropertyAssignment(property)) yield property.initializer;
    else if (ts.isShorthandPropertyAssignment(property)) yield property.name;
    else if (ts.isMethodDeclaration(property)) yield property;
    else if (ts.isSpreadAssignment(property))
      yield* projectionCallbacks(graph, property.expression, seen);
    else yield value;
  }
}

function uses(
  graph: IndexSourceGraph,
  expr: ts.Expression,
  plans: ReadonlyMap<ts.Expression, string>,
) {
  const aliases = new Set<string>();
  const dependencies = new Set<string>();
  const projections = new Set<ts.CallExpression>();
  const seen = new Set<ts.Expression>();
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node) && graph.factory(node.expression) === "from")
      projections.add(node);
    if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node)) return;
    const resolved = graph.resolve(node);
    if (
      resolved !== node &&
      !seen.has(resolved) &&
      (ts.isObjectLiteralExpression(resolved) ||
        (ts.isCallExpression(resolved) &&
          graph.factory(resolved.expression) === "from"))
    ) {
      seen.add(resolved);
      walk(resolved, visit);
    }
    const symbol = graph.symbol(node);
    const decl = symbol?.valueDeclaration;
    if (!decl || !ts.isVariableDeclaration(decl) || !decl.initializer) return;
    const alias = decl.initializer;
    if (
      ts.isIdentifier(alias) &&
      /V[1-9]\d*$/.test(alias.text) &&
      ts.isIdentifier(decl.name) &&
      alias.text.replace(/V\d+$/, "") === decl.name.text
    )
      aliases.add(decl.name.text);
    const plan = plans.get(resolved);
    if (plan) dependencies.add(plan);
  }
  walk(expr, visit);
  return { latestAliases: [...aliases].sort(), dependencies, projections };
}

// TypeScript collapses repeated exports into one symbol. Keep their syntax
// positions so tooling can diagnose the entry before the module loader runs.
function* valueExports(file: ts.SourceFile) {
  for (const statement of file.statements) {
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      if (statement.isTypeOnly || !clause) continue;
      if (ts.isNamespaceExport(clause)) yield clause.name;
      else
        for (const item of clause.elements)
          if (!item.isTypeOnly) yield item.name;
    } else if (
      ts.isVariableStatement(statement) &&
      statement.modifiers?.some(
        (m) => m.kind === ts.SyntaxKind.ExportKeyword,
      ) &&
      !statement.modifiers.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)
    ) {
      for (const { name } of statement.declarationList.declarations)
        if (ts.isIdentifier(name)) yield name;
    }
  }
}

function duplicateExports(
  file: ts.SourceFile,
  specifier: DefinitionSource["specifier"],
  packageName: string,
  names?: ReadonlySet<string>,
) {
  const first = new Map<string, string>();
  const duplicates = new Set<string>();
  const diagnostics: DefinitionDiagnostic[] = [];
  for (const node of valueExports(file)) {
    const name = node.text;
    if ((names && !names.has(name)) || duplicates.has(name)) continue;
    const { line, character } = file.getLineAndCharacterOfPosition(
      node.getStart(file),
    );
    const position = `${line + 1}:${character + 1}`;
    const previous = first.get(name);
    if (!previous) {
      first.set(name, position);
      continue;
    }
    duplicates.add(name);
    const source = { specifier, exportPath: [name] };
    const path = ["indexes", name];
    diagnostics.push(
      toolingDiagnostics.create({
        code: "PH-DM-INDEX-EXPORT",
        source,
        definition: { kind: "package", key: packageName },
        path,
        message: `Repeated export of ${name} at ${position}.`,
        expected: `one named export ${name} in ${specifier}`,
        repair: `Keep one value export of ${name} in ${specifier}, then regenerate ./document-models.`,
        related: [
          { source, path, message: `The first export is at ${previous}.` },
        ],
      }),
    );
  }
  return diagnostics;
}

export function analyzeIndexSources(input: {
  root: string;
  roots: readonly string[];
  authored: (file: string) => boolean;
  entry?: DefinitionSource;
  packageName: string;
}): IndexAnalysis {
  const graph = new IndexSourceGraph(input.root, input.roots, input.authored);
  const entry = input.entry && graph.sourceFile(input.entry);
  const exports = entry
    ? graph.exported(entry)
    : new Map<string, ts.Expression>();
  const diagnostics: DefinitionDiagnostic[] = [];
  const models: ModelDeclaration[] = [];
  const indexRoots = new Set<string>();
  if (entry) indexRoots.add(entry.fileName);
  const packages: PackageDeclaration[] = [];
  const definition = { kind: "package", key: input.packageName } as const;
  const declarations = new Map<ts.CallExpression, string>();
  const edges = new Map<string, ReadonlySet<string>>();
  const relations = new Map<ts.CallExpression, string | undefined>();
  const sourceFor = (node: ts.Node) => graph.source(node);
  const exportedAt = (node: ts.Expression) =>
    [...exports].filter(([, value]) => value === node).map(([name]) => name);
  const missing = (node: ts.Node, name: string, message: string) => {
    diagnostics.push(
      toolingDiagnostics.create({
        code: "PH-DM-INDEX-EXPORT",
        source: sourceFor(node),
        definition,
        path: ["indexes", name],
        message,
        expected: `a named export ${name} in ${input.entry?.specifier ?? INDEX_ENTRY}`,
        repair: `Export ${name} under its declared name from ${input.entry?.specifier ?? INDEX_ENTRY}, then regenerate ./document-models.`,
      }),
    );
  };

  for (const file of graph.program.getSourceFiles()) {
    if (
      /^\.\/document-models\/(index|document-models|upgrade-manifests)\.[cm]?[jt]sx?$/.test(
        packageSpecifier(graph.root, file.fileName),
      )
    )
      continue;
    walk(file, (node) => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === "indexRestrictions" &&
        ts.isSourceFile(node.parent.parent.parent) &&
        node.initializer
      ) {
        if (
          exports.get("indexRestrictions") !== graph.resolve(node.initializer)
        )
          missing(
            node,
            "indexRestrictions",
            "The declared index restrictions are missing from the authored index entry.",
          );
      }
      if (!ts.isCallExpression(node)) return;
      if (memberName(node.expression) === "version") {
        const indexes = graph.option(node.arguments[0], "indexes");
        if (!indexes) return;
        const subject = versionSubject(graph, node);
        if (!subject) return;
        const source = sourceFor(node);
        const references = new Map<string, (readonly (string | number)[])[]>();
        const names = checkDeclarationCallback(
          graph,
          indexes,
          {
            source,
            path: ["version", "indexes"],
            ...(subject.documentType && {
              definition: {
                kind: "document-model",
                key: subject.documentType,
                version: subject.version,
              },
            }),
          },
          diagnostics,
          "indexes",
          node,
          references,
        );
        if (names.length) indexRoots.add(file.fileName);
        models.push({ source, ...subject, names, references });
        return;
      }
      const factory = graph.factory(node.expression);
      if (factory === "from" && node.arguments.length > 1)
        relations.set(node, undefined);
      if (factory !== "defineIndex") return;
      const exported = exportedAt(node);
      const name =
        literal(graph.option(node.arguments[0], "name")) ??
        exported.at(0) ??
        sourceFor(node).exportPath?.at(0) ??
        "<unknown>";
      declarations.set(node, name);
      if (exported.length !== 1 || exported[0] !== name) {
        missing(
          node,
          name,
          exported.length === 0
            ? `The declaration ${name} is not exported by the package index entry.`
            : `The plan ${name} is exported as ${exported.join(", ")}.`,
        );
      }
      const query = graph.option(node.arguments[0], "query", (value) => {
        diagnostics.push(
          toolingDiagnostics.create({
            code: "PH-DM-INDEX-REFERENCE",
            definition,
            source: sourceFor(node),
            path: ["indexes", name, "query"],
            message:
              "The package query cannot be resolved through an unknown spread or property name.",
            received: value.getText().slice(0, 180),
            repair:
              "Declare query directly or use an immutable options object with statically known fields.",
          }),
        );
      });
      if (query)
        checkDeclarationCallback(
          graph,
          query,
          {
            source: sourceFor(node),
            definition,
            path: ["indexes", name, "query"],
          },
          diagnostics,
          "query",
          node,
        );
    });
  }

  for (const [node, name] of declarations) {
    const { latestAliases, dependencies, projections } = uses(
      graph,
      node,
      declarations,
    );
    for (const projection of projections)
      if (relations.has(projection) && !relations.get(projection))
        relations.set(projection, name);
    edges.set(name, dependencies);
    const source = sourceFor(node);
    const previous = packages.find((plan) => plan.name === name);
    if (previous)
      diagnostics.push(
        toolingDiagnostics.create({
          code: "PH-DM-INDEX-NAME",
          source,
          definition,
          path: ["indexes", name],
          message: `Two declarations use the package index name ${name}.`,
          repair: "Rename one plan and its named export.",
          related: [
            {
              source: previous.source,
              path: ["indexes", name],
              message: "The first declaration is here.",
            },
          ],
        }),
      );
    packages.push({ name, source, latestAliases });
  }
  // A shared relation can be declared outside any defineIndex call. Check it
  // once at its definition, even if the source map is imported or aliased.
  for (const [node, owner] of relations) {
    const source = sourceFor(node);
    const name = owner ?? source.exportPath?.[0] ?? "<unknown>";
    for (const projection of projectionCallbacks(graph, node.arguments[1]))
      checkDeclarationCallback(
        graph,
        projection,
        { definition, source, path: ["indexes", name, "sources"] },
        diagnostics,
        "from",
        node,
      );
  }
  const cycle = shortestCycle(edges);
  if (cycle)
    diagnostics.push(
      toolingDiagnostics.create({
        code: "PH-DM-INDEX-CYCLE",
        source: packages.find((plan) => plan.name === cycle[0])?.source,
        definition,
        path: ["indexes", cycle[0], "sources"],
        message: `Index dependencies form a cycle: ${cycle.join(" → ")}.`,
        repair: `Remove the dependency from ${cycle[0]} to ${cycle[1]} and bind a versioned source instead.`,
      }),
    );

  if (indexRoots.size) {
    const names = new Set([...declarations.values(), "indexRestrictions"]);
    const visited = new Set<string>();
    function visit(file: string) {
      if (visited.has(file)) return;
      visited.add(file);
      const module = graph.program.getSourceFile(file);
      if (module)
        diagnostics.push(
          ...duplicateExports(
            module,
            packageSpecifier(graph.root, file),
            input.packageName,
            module === entry ? undefined : names,
          ),
        );
      for (const dependency of graph.unpinned.get(file) ?? []) {
        const specifier = packageSpecifier(graph.root, file);
        const plan = packages.find(
          ({ source }) => source.specifier === specifier,
        );
        diagnostics.push(
          toolingDiagnostics.create({
            code: "PH-DM-INDEX-SOURCE",
            source: plan?.source ?? { specifier },
            definition,
            path: plan
              ? ["indexes", plan.name, "sources"]
              : ["indexes", "sources"],
            message: `The index source cannot be pinned to one installed version of ${dependency}.`,
            repair:
              "Install one version at the project root, remove conflicting nested versions and include the exact version in the dependency’s package metadata.",
          }),
        );
      }
      for (const target of graph.imports.get(file)?.values() ?? []) {
        const path = packageSpecifier(graph.root, target);
        if (
          /^\.\/document-models\/(index|document-models|upgrade-manifests)\.[cm]?[jt]sx?$/.test(
            path,
          )
        ) {
          diagnostics.push(
            toolingDiagnostics.create({
              code: "PH-DM-INDEX-CYCLE",
              source: { specifier: packageSpecifier(graph.root, file) },
              definition,
              path: ["indexes", "sources"],
              message: `The authored index declaration imports its generated barrel ${path}.`,
              repair:
                "Import each model version directly from its authored family entry.",
            }),
          );
        }
        visit(target);
      }
    }
    for (const root of indexRoots) visit(root);
  }
  return { graph, models, packages, diagnostics, evidence: graph.evidence() };
}
