/** Writing a version's module files: each operation with the body of its schema-first reducer. */
import { camelCase, pascalCase } from "change-case";
import type { Project } from "ts-morph";
import {
  type ObjectLiteralExpression,
  Node,
  type SourceFile,
  SyntaxKind,
} from "ts-morph";
import {
  callFrameOwner,
  freeName,
  importBindings,
  stableArrow,
  variableNames,
} from "../migration-ast.js";
import {
  checkMovedSource,
  GENERATED_HEADER,
  type Input,
  isPropertyName,
  literal,
  type ModulePlan,
  refuse,
  sourceFile,
  unwrapExpression,
  type VersionContext,
} from "./context.js";
import { rebaseText, resolveSpecifier } from "./imports.js";
import {
  entriesText,
  GENERATED_ERROR_FILE,
  operationKey,
  valueImportsFrom,
} from "./operation-errors.js";

/**
 * Every name a reducer file declares or uses, globals such as Error included,
 * which a name the module file adds at the top level must not shadow.
 */
function usedNames(file: SourceFile): Set<string> {
  const names = new Set(topLevelBindings(file).keys());
  for (const identifier of file.getDescendantsOfKind(SyntaxKind.Identifier)) {
    if (!isPropertyName(identifier)) names.add(identifier.getText());
  }
  return names;
}

/** The `export const <name> = { ... }` operations object of a reducer file. */
export function operationsObject(file: SourceFile, binding: string) {
  for (const statement of file.getVariableStatements()) {
    if (!statement.hasExportKeyword()) continue;
    for (const declaration of statement.getDeclarations()) {
      if (declaration.getName() !== binding) continue;
      const initializer = declaration.getInitializer();
      if (initializer === undefined) continue;
      const value = unwrapExpression(initializer);
      if (!Node.isObjectLiteralExpression(value)) continue;
      return { statement, declaration, object: value };
    }
  }
  return undefined;
}

/**
 * Each name the file's top level binds, with the statements that bind it:
 * imports, variables (with the property names a destructuring pattern
 * reads), functions, classes, interfaces, type aliases, enums, namespaces,
 * `import X = …`, and the names an export declaration exports. A name can
 * have several statements, such as an interface and a class it merges with.
 */
export function topLevelBindings(file: SourceFile): Map<string, Node[]> {
  const bindings = new Map<string, Node[]>();
  const bind = (name: string | undefined, statement: Node) => {
    if (name === undefined) return;
    const statements = bindings.get(name) ?? [];
    if (!statements.includes(statement)) statements.push(statement);
    bindings.set(name, statements);
  };
  for (const statement of file.getStatements()) {
    if (Node.isImportDeclaration(statement)) {
      for (const { local } of importBindings(statement)) {
        bind(local.getText(), statement);
      }
    } else if (Node.isVariableStatement(statement)) {
      for (const declaration of statement.getDeclarations()) {
        for (const name of variableNames(declaration)) bind(name, statement);
      }
    } else if (
      Node.isFunctionDeclaration(statement) ||
      Node.isClassDeclaration(statement) ||
      Node.isInterfaceDeclaration(statement) ||
      Node.isTypeAliasDeclaration(statement) ||
      Node.isEnumDeclaration(statement) ||
      Node.isModuleDeclaration(statement) ||
      Node.isImportEqualsDeclaration(statement)
    ) {
      bind(statement.getName(), statement);
    } else if (Node.isExportDeclaration(statement)) {
      bind(statement.getNamespaceExport()?.getName(), statement);
      for (const named of statement.getNamedExports()) {
        bind(
          (named.getAliasNode() ?? named.getNameNode()).getText(),
          statement,
        );
      }
    }
  }
  return bindings;
}

export type OperationReducer = {
  readonly leading: string;
  readonly text: string;
  /** The reducer function the operation calls by name, its action cast. */
  readonly referenced?: string;
};

/** The function an operation property holds, when it holds one inline. */
export function operationFunction(
  object: ObjectLiteralExpression,
  methodName: string,
): Node | undefined {
  const property = object.getProperty(methodName);
  if (property === undefined) return undefined;
  if (Node.isMethodDeclaration(property)) return property;
  if (!Node.isPropertyAssignment(property)) return undefined;
  const initializer = unwrapExpression(property.getInitializerOrThrow());
  return Node.isArrowFunction(initializer) ||
    Node.isFunctionExpression(initializer)
    ? initializer
    : undefined;
}

/**
 * A reducer defined elsewhere and named by the operations object. It takes the
 * schema-first signature, which may declare fewer than the three arguments
 * the generated reducer supplies. Reflect.apply keeps that invocation intact.
 */
function referencedReducer(
  path: string,
  leading: string,
  reference: Node,
): OperationReducer {
  const name = reference.getText();
  if (!stableArrow(reference)) {
    refuse(
      path,
      reference.getStartLineNumber(),
      `${name} is not an immutable arrow reference, so its receiver or selected function could change when the operations object is replaced.`,
      "Use a const arrow helper that captures its dependencies explicitly, or leave this legacy document model as it is.",
    );
  }
  if (reference.getSourceFile().getLocal("Reflect") !== undefined) {
    refuse(
      path,
      reference.getStartLineNumber(),
      `${name} needs Reflect.apply to keep the call the legacy document model made, but this file declares Reflect.`,
      "Rename the local Reflect binding before migrating this model.",
    );
  }
  const taken = new Set([name]);
  const state = freeName(taken, "state");
  taken.add(state);
  const input = freeName(taken, "_input");
  taken.add(input);
  const context = freeName(taken, "context");
  return {
    leading,
    text: `// ph migrate: ${name} keeps its signature from the legacy document model and all three arguments.\nreduce: (${state}, ${input}, ${context}) => Reflect.apply(${name}, undefined, [${state}, ${context}.action, ${context}.dispatch])`,
    referenced: name,
  };
}

/** The original reducer of `method`, spelled as the operation's `reduce`. */
export function operationReducer(
  path: string,
  object: ObjectLiteralExpression,
  operationsName: string,
  methodName: string,
): OperationReducer {
  const property = object.getProperty(methodName);
  if (property === undefined) {
    refuse(
      path,
      object.getStartLineNumber(),
      `${operationsName} has no ${methodName}, so this operation has no reducer to keep.`,
      `Add ${methodName} to ${operationsName}, or run ph generate to scaffold it, then migrate again.`,
    );
  }
  const leading = property
    .getLeadingCommentRanges()
    .map((range) => range.getText())
    .join("\n");
  let fn: Node | undefined;
  if (Node.isMethodDeclaration(property)) fn = property;
  else if (Node.isPropertyAssignment(property)) {
    const initializer = unwrapExpression(property.getInitializerOrThrow());
    if (
      Node.isArrowFunction(initializer) ||
      Node.isFunctionExpression(initializer)
    ) {
      fn = initializer;
    } else if (Node.isIdentifier(initializer)) {
      return referencedReducer(path, leading, initializer);
    }
  } else if (Node.isShorthandPropertyAssignment(property)) {
    return referencedReducer(path, leading, property.getNameNode());
  }
  if (
    fn === undefined ||
    !(
      Node.isMethodDeclaration(fn) ||
      Node.isArrowFunction(fn) ||
      Node.isFunctionExpression(fn)
    )
  ) {
    refuse(
      path,
      property.getStartLineNumber(),
      `${operationsName}.${methodName} is neither a method nor a function, so its reducer cannot be read.`,
      `Write ${methodName} as a method of ${operationsName}.`,
    );
  }
  if (fn.isAsync() || ("isGenerator" in fn && fn.isGenerator())) {
    refuse(
      path,
      fn.getStartLineNumber(),
      `${operationsName}.${methodName} is async or a generator, and a reducer changes the state synchronously.`,
      `Make ${methodName} a plain synchronous function.`,
    );
  }
  const body = fn.getBody();
  if (body === undefined) {
    refuse(
      path,
      fn.getStartLineNumber(),
      `${operationsName}.${methodName} has no body.`,
      `Give ${methodName} a body.`,
    );
  }
  if (Node.isFunctionExpression(fn) && fn.getName() !== undefined) {
    refuse(
      path,
      fn.getStartLineNumber(),
      `${operationsName}.${methodName} is a named function expression, whose local function binding would be lost.`,
      "Call the function from a const arrow helper and reference that helper from the operations object.",
    );
  }
  const readsEnclosingFrame = (node: Node) => {
    const owner = callFrameOwner(node);
    return (
      owner === fn ||
      (Node.isArrowFunction(fn) && !owner?.getAncestors().includes(fn))
    );
  };
  const ownArguments = fn
    .getDescendantsOfKind(SyntaxKind.Identifier)
    .find(
      (node) =>
        node.getText() === "arguments" &&
        !isPropertyName(node) &&
        readsEnclosingFrame(node),
    );
  if (ownArguments !== undefined) {
    refuse(
      path,
      ownArguments.getStartLineNumber(),
      `${operationsName}.${methodName} reads arguments, whose values change in the converted reducer.`,
      "Use the named state, action and dispatch parameters instead of arguments.",
    );
  }
  const ownThis = fn
    .getDescendantsOfKind(SyntaxKind.ThisKeyword)
    .find((node) => readsEnclosingFrame(node));
  if (ownThis !== undefined) {
    refuse(
      path,
      ownThis.getStartLineNumber(),
      `${operationsName}.${methodName} uses this, which means ${operationsName} only while the generated reducer calls it.`,
      `Call a shared helper function instead of this.${ownThis
        .getParentOrThrow()
        .getText()
        .replace(/^this\./, "")}.`,
    );
  }
  const params = fn.getParameters();
  if (params.length > 3 || params.some((param) => param.getName() === "this")) {
    refuse(
      path,
      fn.getStartLineNumber(),
      `${operationsName}.${methodName} declares parameters beyond state, action and dispatch.`,
      "Move the additional bindings into the reducer body, or declare a separate helper function.",
    );
  }
  for (const param of params) {
    if (param.isRestParameter()) {
      refuse(
        path,
        param.getStartLineNumber(),
        `${operationsName}.${methodName} takes a rest parameter.`,
        "Name the state, action and dispatch parameters.",
      );
    }
  }
  const binding = (index: number) => {
    const param = params.at(index);
    if (param === undefined) return undefined;
    const initializer = param.getInitializer();
    return `${param.getNameNode().getText()}${initializer === undefined ? "" : ` = ${initializer.getText()}`}`;
  };
  const stateParam = binding(0) ?? "_state";
  const action = binding(1);
  const dispatch = binding(2);
  const context = [
    action !== undefined &&
      (action === "action" ? "action" : `action: ${action}`),
    dispatch !== undefined &&
      (dispatch === "dispatch" ? "dispatch" : `dispatch: ${dispatch}`),
  ].filter(Boolean);
  const bodyText = Node.isBlock(body)
    ? body.getText()
    : `{\n${body.getText()};\n}`;
  const inputName = freeName(
    new Set(
      fn
        .getDescendantsOfKind(SyntaxKind.Identifier)
        .map((identifier) => identifier.getText()),
    ),
    "_input",
  );
  return {
    leading,
    text: `reduce(${stateParam}, ${inputName}${context.length === 0 ? "" : `, { ${context.join(", ")} }`}) ${bodyText}`,
  };
}

/**
 * The local name of each error the module's operations list: the binding of
 * the reducer file's import from a generated error file, which ph migrate
 * points at errors.ts, or a name the module file imports from errors.ts.
 */
function errorBindings(
  context: VersionContext,
  plan: ModulePlan,
  reducer: { readonly file: SourceFile; readonly path: string } | undefined,
  taken: Set<string>,
): { readonly local: (name: string) => string; readonly text: string } {
  const bound =
    reducer === undefined
      ? new Map<string, string>()
      : valueImportsFrom(
          context.input,
          reducer.file,
          reducer.path,
          (target) =>
            target.startsWith(`${context.dir}/gen/`) &&
            GENERATED_ERROR_FILE.test(target),
        );
  const locals = new Map<string, string>();
  const added: string[] = [];
  for (const operation of plan.stored.operations) {
    for (const { name } of context.errors.entries.get(
      operationKey(plan.stored.name, operation.name),
    ) ?? []) {
      if (locals.has(name)) continue;
      let local = bound.get(name);
      if (local === undefined) {
        local = freeName(taken, name);
        taken.add(local);
        added.push(local === name ? name : `${name} as ${local}`);
      }
      locals.set(name, local);
    }
  }
  return {
    local: (name) => locals.get(name)!,
    text:
      added.length === 0
        ? ""
        : `import { ${added.join(", ")} } from "../errors.js";\n`,
  };
}

/** A module file, and the helper names it took over from its reducer file. */
export function moduleFileText(
  context: VersionContext,
  plan: ModulePlan,
): { readonly text: string; readonly helpers: ReadonlyMap<string, string> } {
  const { input, project, modelCamel } = context;
  const reducer =
    plan.reducerFile === undefined
      ? undefined
      : sourceFile(project, input, plan.reducerFile);
  if (reducer !== undefined && plan.reducerFile !== undefined) {
    checkMovedSource(reducer, plan.reducerFile);
  }
  const found =
    reducer === undefined
      ? undefined
      : operationsObject(
          reducer,
          `${context.modelCamel}${plan.pascal}Operations`,
        );
  // The reducer file, its path and its operations object, which exist together.
  const source =
    reducer === undefined ||
    found === undefined ||
    plan.reducerFile === undefined
      ? undefined
      : { file: reducer, path: plan.reducerFile, ...found };
  if (plan.stored.operations.length > 0 && source === undefined) {
    refuse(
      plan.reducerFile ?? `${context.dir}/src/reducers`,
      undefined,
      `No directly exported reducer object for the ${plan.stored.name} module was found.`,
      "Declare the operations object directly with export const, or run ph generate to restore its scaffold, then migrate again.",
    );
  }
  const taken = reducer === undefined ? new Set<string>() : usedNames(reducer);
  taken.add("Reflect");
  if (source !== undefined) {
    const expected = new Set(
      plan.stored.operations.map(
        (operation) => `${camelCase(operation.name)}Operation`,
      ),
    );
    const seen = new Set<string>();
    for (const property of source.object.getProperties()) {
      const name =
        Node.isPropertyAssignment(property) ||
        Node.isMethodDeclaration(property) ||
        Node.isShorthandPropertyAssignment(property)
          ? property.getNameNode()
          : undefined;
      const key =
        name !== undefined && Node.isIdentifier(name)
          ? name.getText()
          : name !== undefined && Node.isStringLiteral(name)
            ? name.getLiteralValue()
            : undefined;
      if (key === undefined || !expected.has(key) || seen.has(key)) {
        refuse(
          source.path,
          property.getStartLineNumber(),
          `${source.declaration.getName()} contains a spread, computed, extra, accessor or duplicate member whose behavior cannot be preserved when replacing the operations object.`,
          "Keep exactly one plain member for each stored operation and move other initialization into separate declarations before migrating.",
        );
      }
      seen.add(key);
    }
    const operationsName = source.declaration.getName();
    const selfUse = source.file
      .getDescendantsOfKind(SyntaxKind.Identifier)
      .find(
        (identifier) =>
          identifier.getText() === operationsName &&
          identifier !== source.declaration.getNameNode() &&
          identifier.getFirstAncestorByKind(SyntaxKind.ExportDeclaration) ===
            undefined,
      );
    if (selfUse !== undefined) {
      refuse(
        source.path,
        selfUse.getStartLineNumber(),
        `The reducer file calls ${operationsName} itself, which the converted module does not export.`,
        "Move the shared logic into a helper function and call that from each reducer.",
      );
    }
  }
  const errorImports = errorBindings(context, plan, source, taken);
  const moduleConst = freeName(taken, plan.constName);
  const scopes = freeName(taken, "scopes");
  taken.add(moduleConst).add(scopes);
  /** What the module imports from the definition: name → local name. */
  const imported = new Map<string, string>();
  const fromDefinition = (name: string) => {
    let local = imported.get(name);
    if (local === undefined) {
      local = freeName(taken, name);
      taken.add(local);
      imported.set(name, local);
    }
    return local;
  };
  const operationEntries = (from: NonNullable<typeof source>) =>
    plan.stored.operations.map((operation) => {
      const key = camelCase(operation.name);
      const methodName = `${key}Operation`;
      const reduce = operationReducer(
        from.path,
        from.object,
        from.declaration.getName(),
        methodName,
      );
      if (reduce.referenced !== undefined) {
        context.notes.push(
          `Version ${context.version}: the ${operation.name} reducer calls ${reduce.referenced} through Reflect.apply, preserving its signature from the legacy document model and all three arguments.`,
        );
      }
      const errors =
        context.errors.entries.get(
          operationKey(plan.stored.name, operation.name),
        ) ?? [];
      const examples = (operation.examples ?? []).map(
        (example) =>
          `{ key: ${literal(example.id)}, value: ${literal(example.value)} }`,
      );
      const entries = [
        typeof operation.description === "string" &&
          operation.description !== "" &&
          `description: ${literal(operation.description)}`,
        `input: ${fromDefinition(`${pascalCase(key)}Input`)}`,
        errors.length > 0 &&
          `errors: ${entriesText(errors, errorImports.local)}`,
        examples.length > 0 && `examples: [${examples.join(", ")}]`,
        reduce.text,
      ].filter(Boolean);
      const scope = operation.scope === "local" ? "local" : "global";
      return `${reduce.leading === "" ? "" : `${reduce.leading}\n`}${key}: ${scopes}.${scope}({\n${entries.join(",\n")},\n})`;
    });
  // A module with operations has a source; one without has nothing to reduce.
  const operations = source === undefined ? [] : operationEntries(source);
  const declaration = `export const ${moduleConst} = ${fromDefinition(`${modelCamel}Model`)}.module(${literal(plan.key)}, {\n${
    typeof plan.stored.description === "string" &&
    plan.stored.description !== ""
      ? `description: ${literal(plan.stored.description)},\n`
      : ""
  }operations: (${scopes}) => ({\n${operations.join(",\n")}\n}),\n});`;

  const header = `/**\n * The ${context.model.name} ${plan.stored.name} operations of version ${context.version}: their errors and reducers.\n * Migrated from the reducers of the legacy document model by ph migrate.\n */`;
  const imports: string[] = [];
  const body: string[] = [];
  /** Names the reducer file exported besides its reducers, which now live in the module file. */
  const helpers = new Map<string, string>();
  if (reducer !== undefined) {
    for (const statement of reducer.getStatements()) {
      if (Node.isImportDeclaration(statement)) {
        imports.push(statement.getText());
        continue;
      }
      if (found !== undefined && statement === found.statement) {
        const modifiers = found.statement
          .getModifiers()
          .map((node) => node.getText());
        const prefix = [
          ...modifiers,
          found.statement.getDeclarationKind(),
        ].join(" ");
        for (const sibling of found.statement.getDeclarations()) {
          if (sibling === found.declaration) {
            body.push(declaration);
          } else {
            body.push(`${prefix} ${sibling.getText()};`);
            if (found.statement.isExported()) {
              const name = sibling.getNameNode();
              const bound = Node.isIdentifier(name)
                ? [name]
                : name
                    .getDescendantsOfKind(SyntaxKind.BindingElement)
                    .map((element) => element.getNameNode())
                    .filter(Node.isIdentifier);
              for (const identifier of bound) {
                helpers.set(identifier.getText(), plan.path);
              }
            }
          }
        }
        continue;
      }
      body.push(statement.getFullText().replace(GENERATED_HEADER, "").trim());
      for (const name of exportedNamesOfStatement(statement)) {
        helpers.set(name, plan.path);
      }
    }
  }
  if (found === undefined) body.push(declaration);
  const moved = [...imports, ...body].join("\n\n");
  const definitionImports = [...imported]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, local]) => (name === local ? name : `${name} as ${local}`));
  const text = `${header}\nimport { ${definitionImports.join(", ")} } from "../definition.js";\n${errorImports.text}\n${
    plan.reducerFile === undefined
      ? moved
      : rebaseText(moved, plan.reducerFile, plan.path)
  }\n`;
  return { text, helpers };
}

export function exportedNamesOfStatement(statement: Node): string[] {
  if (
    (Node.isFunctionDeclaration(statement) ||
      Node.isClassDeclaration(statement) ||
      Node.isInterfaceDeclaration(statement) ||
      Node.isTypeAliasDeclaration(statement) ||
      Node.isEnumDeclaration(statement)) &&
    statement.isExported()
  ) {
    const name = statement.getName();
    return name === undefined ? [] : [name];
  }
  if (Node.isVariableStatement(statement) && statement.isExported()) {
    return statement
      .getDeclarations()
      .flatMap((declaration) =>
        Node.isIdentifier(declaration.getNameNode())
          ? [declaration.getName()]
          : [],
      );
  }
  return [];
}

/** Imports of the generated reducer: binding name → reducer file. */
export function reducerFiles(project: Project, input: Input, dir: string) {
  const path = `${dir}/gen/reducer.ts`;
  const map = new Map<string, string>();
  if (!input.files.has(path)) return map;
  const file = sourceFile(project, input, path);
  for (const declaration of file.getImportDeclarations()) {
    const target = resolveSpecifier(
      input.files,
      input,
      path,
      declaration.getModuleSpecifierValue(),
    );
    if (target === undefined || !target.includes("/src/reducers/")) continue;
    for (const named of declaration.getNamedImports()) {
      map.set(named.getName(), target);
    }
  }
  return map;
}
