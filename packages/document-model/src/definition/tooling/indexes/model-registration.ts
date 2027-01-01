import { DOCUMENT_MODEL_ENTRY_FILES } from "@powerhousedao/shared/clis/definition-sources";
import type { DefinitionDiagnostic } from "@powerhousedao/shared/document-model";
import { dirname, join } from "node:path";
import { realpathSync } from "node:fs";
import ts from "typescript-5.9";
import { toolingDiagnostics } from "../diagnostic-codes.js";
import type { DiscoveryResolution } from "../definition-source-resolution.js";
import { authoredModelSource, packageSpecifier } from "../model-directories.js";
import {
  type registrationSources,
  unreadableDiagnostic,
} from "../model-sources.js";
import { IndexSourceGraph, propertyName, memberName } from "./source-graph.js";
import {
  dormantDeclaration,
  mappedDefinitions,
  methodReceiver,
  modelDeclaration,
  modelIdentity,
  modelWrites,
  runtimeInputs,
} from "./model-inputs.js";
import type { NormalizedDocumentModelArtifact } from "../adapters/types.js";
import type { LoadedDefinitionSet } from "../definition-source-types.js";
import { missingCreations, missingFamilyMembers } from "./loaded-models.js";

type Candidate = ReturnType<typeof registrationSources>["files"][number];

// The loader walks plain values, not every binding mentioned by an export.
// Walk back from those values through materialize to the original declarations.
// Keep this static: preview must never call a project function.
function exportedModels(
  graph: IndexSourceGraph,
  entries: readonly ts.SourceFile[],
  assignments: ReturnType<typeof modelWrites>,
  includeDefinitions = false,
) {
  const models = new Set<ts.CallExpression>();
  const tokens = new Set<ts.Expression>();
  const active = new Set<ts.Expression>();
  function scope() {
    return {
      definition: new Set<ts.Expression>(),
      module: new Set<ts.Expression>(),
      spreads: new Map<Set<string>, Set<ts.Expression>>(),
    };
  }
  let seen = scope();
  const parameters = new Map<ts.Declaration, ts.Expression>();
  const publication = { models, tokens };
  const possible = runtimeInputs(graph, assignments, parameters, publication);
  const dynamic = runtimeInputs(graph, assignments, new Map(), publication);
  const wrappers = new Set<ts.Node>();
  const expanded = new Set<ts.CallExpression>();

  function selected(value: ts.Expression) {
    const receiver = methodReceiver(value, parameters);
    if (receiver) return receiver;
    const member = graph.memberAccess(value);
    if (member?.key !== undefined) {
      const self = methodReceiver(member.receiver, parameters);
      return graph.select(self ?? member.receiver, member.key) ?? self;
    }
    const declaration = graph.symbol(value)?.valueDeclaration;
    if (declaration && ts.isParameter(declaration))
      return parameters.get(declaration);
  }

  function returned(node: ts.Node, materialized: boolean) {
    if (ts.isReturnStatement(node) || ts.isYieldExpression(node)) {
      if (node.expression) visit(node.expression, materialized);
    } else if (!ts.isFunctionLike(node))
      ts.forEachChild(node, (child) => returned(child, materialized));
  }

  function selectFamily(
    input: ts.Expression,
    key: ts.Expression,
    method: boolean,
  ) {
    const receiver = graph.resolve(input);
    const modules =
      (ts.isPropertyAccessExpression(receiver) ||
        ts.isElementAccessExpression(receiver)) &&
      memberName(receiver) === "modules";
    if (!modules && !method) return false;
    const literal = graph.resolve(key);
    const negative =
      ts.isPrefixUnaryExpression(literal) &&
      literal.operator === ts.SyntaxKind.MinusToken &&
      ts.isNumericLiteral(literal.operand);
    const requested = negative
      ? -Number(literal.operand.text)
      : ts.isNumericLiteral(literal)
        ? Number(literal.text)
        : undefined;
    if (requested === undefined) return false;
    const family = modules ? graph.resolve(receiver.expression) : receiver;
    if (
      !ts.isCallExpression(family) ||
      graph.factory(family.expression) !== "materialize" ||
      !family.arguments.length
    )
      return false;
    const token = graph.resolve(family.arguments[0]);
    if (!ts.isCallExpression(token)) return false;
    const origin = modelDeclaration(graph, token);
    if (origin?.kind !== "defineDocumentModelFamily") return false;
    const versions = graph.option(origin.options, "versions");
    if (
      !versions ||
      !ts.isArrayLiteralExpression(versions) ||
      versions.elements.some(ts.isSpreadElement)
    )
      return false;
    for (const site of origin.sites) models.add(site);
    for (const [index, version] of versions.elements.entries()) {
      if (modules) {
        if (
          (method && requested < 0
            ? versions.elements.length + requested
            : requested) !== index
        )
          continue;
      } else {
        const compiled = graph.resolve(version);
        if (
          ts.isCallExpression(compiled) &&
          ts.isPropertyAccessExpression(compiled.expression)
        ) {
          const model = graph.resolve(compiled.expression.expression);
          const source =
            ts.isCallExpression(model) && modelDeclaration(graph, model);
          const number = source
            ? modelIdentity(graph, source).version
            : undefined;
          if (number !== undefined && number !== requested) continue;
        }
      }
      visit(version, true);
    }
    return true;
  }

  function call(
    value: ts.CallExpression,
    materialized: boolean,
    covered?: Set<string>,
  ) {
    const declaration = modelDeclaration(graph, value);
    if (declaration) {
      if (materialized || declaration.materialized)
        for (const site of declaration.sites) models.add(site);
      if (!declaration.materialized) {
        for (const argument of value.arguments) visit(argument, materialized);
        return;
      }
    }
    const callee = graph.resolve(value.expression);
    const fn =
      ts.isArrowFunction(callee) || ts.isFunctionExpression(callee)
        ? callee
        : graph.symbol(callee)?.valueDeclaration;
    if (
      fn &&
      (ts.isFunctionDeclaration(fn) ||
        ts.isArrowFunction(fn) ||
        ts.isFunctionExpression(fn) ||
        ts.isMethodDeclaration(fn)) &&
      fn.body
    ) {
      // Re-entering a wrapper shadows its parameters. Following the
      // possible inputs once also avoids expanding shared subtrees once
      // for every path through a chain of collection helpers.
      if (wrappers.has(fn) || expanded.has(value)) {
        dynamic.follow(value, materialized);
        return;
      }
      if (parameters.size) expanded.add(value);
      wrappers.add(fn);
      const outer = seen;
      // A registry can publish a collection via this.items even when
      // list() takes no arguments. Bind the receiver at each invocation.
      const member = graph.memberAccess(value.expression);
      if (member && !ts.isArrowFunction(fn)) {
        parameters.set(
          fn,
          methodReceiver(member.receiver, parameters) ?? member.receiver,
        );
      }
      if (fn.parameters.length || parameters.has(fn)) seen = scope();
      // Trace what a local wrapper returns. Discarded parameters do not
      // register a model just because the call site passed one.
      for (const [index, param] of fn.parameters.entries()) {
        const argument = value.arguments.at(index) ?? param.initializer;
        if (argument && !param.dotDotDotToken) parameters.set(param, argument);
      }
      if (ts.isBlock(fn.body)) returned(fn.body, materialized);
      else visit(fn.body, materialized);
      parameters.delete(fn);
      for (const param of fn.parameters) parameters.delete(param);
      seen = outer;
      wrappers.delete(fn);
      return;
    }
    if (
      ts.isPropertyAccessExpression(callee) ||
      ts.isElementAccessExpression(callee)
    ) {
      const name = memberName(callee);
      const owner = graph.resolve(callee.expression);
      if (
        name === "assign" &&
        ts.isIdentifier(owner) &&
        owner.text === "Object" &&
        !graph.symbol(owner)?.valueDeclaration
      ) {
        const keys = covered ?? new Set<string>();
        for (const source of [...value.arguments].reverse())
          visit(source, materialized, keys);
        return;
      }
      const mapped = mappedDefinitions(graph, value);
      if (mapped) {
        visit(mapped, true);
        return;
      }
      if (name === "version" || name === "at") {
        const key = value.arguments.at(0);
        if (name === "at" && key && selectFamily(callee.expression, key, true))
          return;
        visit(callee.expression, materialized);
        return;
      }
    }
    const input = value.arguments.at(0);
    if (input && graph.factory(value.expression) === "materialize")
      visit(input, true);
    else possible.follow(value, materialized);
  }

  function record(
    object: ts.ObjectLiteralExpression,
    materialized: boolean,
    covered: Set<string>,
  ) {
    // Earlier fields can be replaced by later fields, including spreads.
    for (const member of [...object.properties].reverse()) {
      if (ts.isSpreadAssignment(member)) {
        visit(member.expression, materialized, covered);
        continue;
      }
      const name = propertyName(member.name);
      if (name !== undefined) {
        if (covered.has(name)) continue;
        covered.add(name);
      }
      if (ts.isPropertyAssignment(member))
        visit(member.initializer, materialized);
      else if (ts.isShorthandPropertyAssignment(member))
        visit(member.name, materialized);
    }
  }

  function visit(
    expr: ts.Expression,
    materialized: boolean,
    covered?: Set<string>,
  ) {
    const value = graph.resolve(expr);
    if (materialized) tokens.add(value);
    if (active.has(value)) return;
    // A shared collection can be reachable by many paths. Each function
    // binding needs its own cache. Within one record the set of overwritten
    // keys only grows, so visiting the same spread again cannot add fields.
    let visited = materialized ? seen.definition : seen.module;
    if (covered) {
      visited = seen.spreads.get(covered) ?? new Set();
      seen.spreads.set(covered, visited);
    }
    if (visited.has(value)) return;
    visited.add(value);
    active.add(value);
    try {
      // Resolving registry.items can return its empty array initializer.
      // The containing object may have been populated by a method later.
      let owner: ts.Node = value;
      while (ts.isPropertyAssignment(owner.parent)) owner = owner.parent.parent;
      if (ts.isVariableDeclaration(owner.parent)) possible.writes(owner.parent);
      if (ts.isFunctionLike(value)) return;
      if (
        ts.isElementAccessExpression(value) &&
        selectFamily(value.expression, value.argumentExpression, false)
      )
        return;
      if (ts.isCallExpression(value)) call(value, materialized, covered);
      else if (ts.isObjectLiteralExpression(value))
        record(value, materialized, covered ?? new Set());
      else if (ts.isArrayLiteralExpression(value)) {
        for (const element of value.elements) visit(element, materialized);
      } else if (ts.isSpreadElement(value))
        visit(value.expression, materialized);
      else if (ts.isConditionalExpression(value)) {
        const condition = graph.resolve(value.condition);
        if (condition.kind !== ts.SyntaxKind.FalseKeyword)
          visit(value.whenTrue, materialized);
        if (condition.kind !== ts.SyntaxKind.TrueKeyword)
          visit(value.whenFalse, materialized);
      } else {
        const picked = selected(value);
        if (picked) visit(picked, materialized, covered);
        else if (ts.isAwaitExpression(value))
          visit(value.expression, materialized, covered);
        else if (
          ts.isPropertyAccessExpression(value) &&
          memberName(value) === "modules"
        )
          visit(value.expression, materialized);
        else possible.follow(value, materialized);
      }
    } finally {
      active.delete(value);
    }
  }

  for (const entry of entries) {
    const symbol = graph.checker.getSymbolAtLocation(entry);
    for (const exported of symbol
      ? graph.checker.getExportsOfModule(symbol)
      : []) {
      const declaration = exported.valueDeclaration;
      if (declaration && ts.isVariableDeclaration(declaration))
        possible.writes(declaration);
    }
    for (const value of graph.exported(entry).values())
      visit(value, includeDefinitions);
  }
  return publication;
}

function missingModel(
  root: string,
  { entry, directory }: Candidate,
  identity?: ReturnType<typeof modelIdentity>,
) {
  const { id, version } = identity ?? {};
  const name = id && version !== undefined ? `${id}@${version}` : id;
  const specifier = packageSpecifier(root, entry.path);
  const unit = packageSpecifier(root, directory.path) + "/";
  const layout =
    directory.kind === "stored"
      ? directory.name + ".json"
      : directory.kind === "generated"
        ? "gen/ or v<N>/gen/"
        : undefined;
  return toolingDiagnostics.create({
    code: "PH-PKG-DEFINITION-UNREGISTERED",
    source: { specifier },
    ...(id && {
      definition: {
        kind: "document-model" as const,
        key: id,
        ...(version !== undefined && { version }),
      },
    }),
    path: [],
    message: layout
      ? `${unit} contains ${layout}, so discovery treats it as a legacy model and skips a model declared or re-exported in ${specifier}.`
      : `No model entry exports ${name ?? "the model"} declared in ${specifier}.`,
    expected: "a model exported by a discovered document model entry",
    received: layout
      ? "a model declaration in a legacy directory"
      : "no model export",
    repair: layout
      ? "Move the authored model to a separate model directory and export it from that directory's index.ts."
      : `Export the value returned by materialize from ${unit}index.ts, directly or in a plain collection.`,
  });
}

function entryDependencies(
  graph: IndexSourceGraph,
  entries: readonly ts.SourceFile[],
) {
  const files = new Set(entries.map((entry) => entry.fileName));
  for (const file of files)
    for (const dependency of graph.imports.get(file)?.values() ?? [])
      files.add(dependency);
  return files;
}

export function checkModelRegistrations(
  selection:
    | Pick<DiscoveryResolution, "packageRoot" | "sourceSet">
    | LoadedDefinitionSet,
  candidates: readonly Candidate[],
  active?: IndexSourceGraph,
  artifacts?: readonly NormalizedDocumentModelArtifact[],
  reached?: ReadonlySet<string>,
) {
  const loaded = "documentModels" in selection ? selection : undefined;
  const versions = new Map<string, Set<number>>();
  for (const { value } of loaded?.documentModels ?? []) {
    const id = value.documentModel.global.id;
    const known = versions.get(id) ?? new Set<number>();
    if (value.version !== undefined) known.add(value.version);
    versions.set(id, known);
  }
  if (loaded && artifacts) {
    const missing = missingFamilyMembers(loaded, artifacts, versions);
    if (missing.length) return missing;
  }
  if (loaded?.modelCreations) {
    const missing = missingCreations(loaded);
    if (missing.length) return missing;
    candidates = candidates.filter(
      ({ entry, directory }) =>
        directory.kind !== "module" || !reached?.has(entry.real),
    );
    if (!candidates.length) return [];
  }
  // Keep dormant modules out of the executable preflight. Legacy generated
  // code can legitimately depend on files the upcoming install will supply.
  const root = realpathSync.native(selection.packageRoot);
  const graph =
    active &&
    candidates.every(({ entry }) => active.program.getSourceFile(entry.real))
      ? active
      : new IndexSourceGraph(
          root,
          [
            ...new Set([
              ...selection.sourceSet.sources.map(({ specifier }) =>
                realpathSync.native(join(root, specifier)),
              ),
              ...candidates.map(({ entry }) => entry.real),
            ]),
          ],
          (file) => authoredModelSource(root, file),
        );
  if (graph.configDiagnostic) return [graph.configDiagnostic];
  const entries = selection.sourceSet.sources.flatMap(
    (source) => graph.sourceFile(source) ?? [],
  );
  const imported = reached ?? entryDependencies(graph, entries);
  const assignments = modelWrites(graph);
  const { models: published, tokens } = exportedModels(
    graph,
    entries,
    assignments,
  );
  const errors: DefinitionDiagnostic[] = [];
  for (const candidate of candidates) {
    const { directory, entry } = candidate;
    const source = graph.program.getSourceFile(entry.real);
    if (!source) {
      errors.push(
        unreadableDiagnostic(selection.packageRoot, {
          path: entry.path,
          error: new Error("Source unavailable during model discovery"),
        }),
      );
      continue;
    }
    function missing(node: ts.Node): DefinitionDiagnostic | undefined {
      if (ts.isCallExpression(node)) {
        const declaration = modelDeclaration(graph, node);
        // A factory in a function body is a template. Check invocations
        // here and verify dynamically created versions after import.
        if (declaration && !ts.findAncestor(node, ts.isFunctionLike)) {
          const identity = modelIdentity(graph, declaration);
          const { id, version } = identity;
          const actual = id && loaded ? versions.get(id) : undefined;
          const registered =
            loaded && id && (!reached || reached.has(entry.real))
              ? actual &&
                (version === undefined
                  ? published.has(node)
                  : actual.has(version))
              : published.has(node);
          if (!registered) {
            // A lone version and its one-member family compile to the same
            // module. A larger family also owns the transitions between versions.
            const members =
              declaration.kind === "defineDocumentModelFamily"
                ? graph.option(declaration.options, "versions")
                : undefined;
            if (
              !members ||
              !ts.isArrayLiteralExpression(members) ||
              members.elements.length !== 1 ||
              !tokens.has(graph.resolve(members.elements[0]))
            )
              return missingModel(selection.packageRoot, candidate, identity);
          }
        }
      }
      return ts.forEachChild(node, missing);
    }
    const hiddenEntry =
      directory.kind !== "module" &&
      dirname(entry.path) === directory.path &&
      DOCUMENT_MODEL_ENTRY_FILES.some((name) => name === entry.name);
    const dormant = !imported.has(reached ? entry.real : source.fileName)
      ? dormantDeclaration(graph, source)
      : undefined;
    const error = dormant
      ? missingModel(
          selection.packageRoot,
          candidate,
          modelIdentity(graph, dormant),
        )
      : missing(source);
    if (error) errors.push(error);
    else if (
      hiddenEntry &&
      [...exportedModels(graph, [source], assignments, true).models].some(
        (call) => !published.has(call),
      )
    ) {
      errors.push(missingModel(selection.packageRoot, candidate));
    }
  }
  return errors;
}
