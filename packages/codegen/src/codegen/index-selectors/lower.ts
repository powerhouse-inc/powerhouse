import {
  indexSelectorLanguage,
  type IndexSelectorExpression as Expr,
} from "document-model";
import { ts } from "ts-morph";
import type { SourceGraph } from "./source.js";
import {
  immutable,
  isFunction,
  propertyName,
  SourceIssue,
  unsupported,
  unwrap,
  type SelectorFunction,
} from "./source.js";

type Scope = { slots: number; names: Map<ts.Symbol, number> };

function nested(scope: Scope, count = 0): Scope {
  return { slots: scope.slots + count, names: new Map(scope.names) };
}

function bind(items: Expr[], body: Expr): Expr {
  return items.length ? ["bind", items, body] : body;
}

export class SelectorCompiler {
  private readonly active = new Set<ts.Node>();
  private readonly captures = new Map<
    ts.Expression,
    { slot: number; value: Expr }
  >();
  private remaining = 4096;
  private depth = 0;
  constructor(private readonly graph: SourceGraph) {}

  compile(fn: SelectorFunction): Expr {
    const root = { slots: 0, names: new Map<ts.Symbol, number>() };
    const body = this.lambda(fn, root, 1);
    if (!this.captures.size) return body;
    const values = [...this.captures.values()].map(({ value }) => value);
    this.remaining = 4096;
    return bind(values, this.lambda(fn, root, 1, values.length));
  }

  private visit(node: ts.Node, compile: () => Expr): Expr {
    if (--this.remaining < 0 || ++this.depth > 128) {
      throw new SourceIssue(
        node,
        "Selector exceeds the supported node count or nesting depth.",
        "LIMIT",
        "Reduce the selector or split the calculation into smaller indexes.",
      );
    }
    if (this.active.has(node)) {
      throw new SourceIssue(
        node,
        "Recursive selector dependencies are unsupported.",
        "SELECTOR",
        "Use a finite, non-recursive helper or an array operation.",
      );
    }
    this.active.add(node);
    const result = compile();
    this.active.delete(node);
    this.depth--;
    return result;
  }

  private pattern(
    name: ts.BindingName,
    slot: number,
    scope: Scope,
    bindings: Expr[],
  ) {
    if (ts.isIdentifier(name)) {
      const symbol = this.graph.symbol(name);
      if (!symbol) unsupported(name);
      scope.names.set(symbol, slot);
      return;
    }
    for (const [i, entry] of name.elements.entries()) {
      if (ts.isOmittedExpression(entry)) continue;
      if (entry.dotDotDotToken || entry.initializer) unsupported(entry);
      const key = ts.isArrayBindingPattern(name)
        ? i
        : entry.propertyName
          ? propertyName(entry.propertyName)
          : ts.isIdentifier(entry.name)
            ? entry.name.text
            : unsupported(entry);
      bindings.push(["get", ["slot", slot], ["literal", key]]);
      this.pattern(entry.name, scope.slots++, scope, bindings);
    }
  }

  private lambda(
    fn: SelectorFunction,
    parent: Scope,
    count: number,
    captures = 0,
  ): Expr {
    return this.visit(fn, () => {
      if (
        !fn.body ||
        fn.asteriskToken ||
        fn.modifiers?.some(
          (item) => item.kind === ts.SyntaxKind.AsyncKeyword,
        ) ||
        fn.parameters.length > count
      )
        unsupported(
          fn,
          fn.name?.getText() ??
            "async, generator or incompatible selector parameters",
        );
      const scope = nested(parent, count + captures);
      const bindings: Expr[] = [];
      for (const [i, param] of fn.parameters.entries()) {
        if (param.dotDotDotToken || param.initializer) unsupported(param);
        this.pattern(param.name, parent.slots + i, scope, bindings);
      }
      const body = ts.isBlock(fn.body)
        ? this.block(fn.body.statements, scope, fn.body)
        : this.expression(fn.body, scope);
      return bind(bindings, body);
    });
  }

  private block(
    statements: readonly ts.Statement[],
    scope: Scope,
    at: ts.Node,
  ): Expr {
    const bindings: Expr[] = [];
    for (const [i, statement] of statements.entries()) {
      if (
        ts.isVariableStatement(statement) &&
        statement.declarationList.flags & ts.NodeFlags.Const
      ) {
        for (const item of statement.declarationList.declarations) {
          if (!immutable(item)) unsupported(item);
          if (
            ts.isIdentifier(item.name) &&
            isFunction(this.graph.resolve(item.initializer))
          )
            continue;
          bindings.push(this.expression(item.initializer, scope));
          this.pattern(item.name, scope.slots++, scope, bindings);
        }
      } else if (
        ts.isFunctionDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) ||
        ts.isEmptyStatement(statement)
      )
        continue;
      else if (
        ts.isReturnStatement(statement) &&
        statement.expression &&
        i === statements.length - 1
      ) {
        return bind(bindings, this.expression(statement.expression, scope));
      } else if (ts.isIfStatement(statement)) {
        const branch = (node: ts.Statement) =>
          this.block(
            ts.isBlock(node) ? node.statements : [node],
            nested(scope),
            node,
          );
        if (statement.elseStatement && i !== statements.length - 1)
          unsupported(statements[i + 1]);
        return bind(
          bindings,
          this.visit(statement, () => [
            "if",
            this.expression(statement.expression, scope),
            branch(statement.thenStatement),
            statement.elseStatement
              ? branch(statement.elseStatement)
              : this.block(statements.slice(i + 1), nested(scope), statement),
          ]),
        );
      } else unsupported(statement, ts.SyntaxKind[statement.kind]);
    }
    throw new SourceIssue(
      at,
      "The selector must return a value on every path.",
      "SELECTOR",
      "Return a key, an identified row list, or null for a skipped document.",
    );
  }

  private reference(node: ts.Expression, scope: Scope): Expr {
    const symbol = this.graph.symbol(node);
    const slot = symbol && scope.names.get(symbol);
    if (slot !== undefined) return ["slot", slot];
    if (
      ts.isIdentifier(node) &&
      node.text === "undefined" &&
      !symbol?.valueDeclaration
    )
      return ["missing"];
    const declaration = this.graph.declaration(node);
    if (!declaration) unsupported(node);
    const value =
      ts.isVariableDeclaration(declaration) && immutable(declaration)
        ? unwrap(declaration.initializer)
        : ts.isExportAssignment(declaration)
          ? unwrap(declaration.expression)
          : unsupported(node);
    if (
      ts.isArrayLiteralExpression(value) ||
      ts.isObjectLiteralExpression(value)
    ) {
      throw new SourceIssue(
        node,
        "Selector captures mutable data " + node.getText() + ".",
        "SELECTOR",
        "Use a primitive constant or Object.freeze on a literal with primitive members.",
        node.getText(),
      );
    }
    const existing = this.captures.get(value);
    if (existing) return ["slot", existing.slot];
    const result = this.expression(value, scope);
    if (result[0] === "array" || result[0] === "object") {
      if (
        !ts.isCallExpression(value) ||
        !ts.isPropertyAccessExpression(value.expression) ||
        value.expression.name.text !== "freeze"
      )
        unsupported(node);
      const captured = this.captures.size + 1;
      this.captures.set(value, { slot: captured, value: result });
      return ["slot", captured];
    }
    return result;
  }

  private call(node: ts.CallExpression, scope: Scope): Expr {
    if (ts.isOptionalChain(node)) unsupported(node);
    const target = unwrap(node.expression);
    const lower = (arg: ts.Expression) => this.expression(arg, scope);
    const args = node.arguments;
    const fn = this.graph.resolve(target);
    if (isFunction(fn))
      return bind(args.map(lower), this.lambda(fn, scope, args.length));
    if (
      ts.isIdentifier(target) &&
      target.text === "String" &&
      !this.graph.checker.getSymbolAtLocation(target)
    ) {
      return ["call", "String", args.map(lower)];
    }
    if (ts.isPropertyAccessExpression(target)) {
      const method = target.name.text;
      const receiver = unwrap(target.expression);
      if (
        ts.isIdentifier(receiver) &&
        !this.graph.checker.getSymbolAtLocation(receiver)
      ) {
        const name = receiver.text + "." + method;
        if (indexSelectorLanguage.intrinsic(name))
          return ["call", name, args.map(lower)];
        if (name === "Object.freeze" && args.length === 1) {
          const value = unwrap(args[0]);
          if (
            !ts.isObjectLiteralExpression(value) &&
            !ts.isArrayLiteralExpression(value)
          )
            unsupported(value);
          const literal = lower(value);
          const elements =
            literal[0] === "array"
              ? literal[1]
              : literal[0] === "object"
                ? literal[1].map(([, element]) => element)
                : [];
          if (!elements.every((element) => element[0] === "literal"))
            unsupported(value);
          return literal;
        }
        unsupported(target, receiver.text);
      }
      if (indexSelectorLanguage.iteration(method) || method === "reduce") {
        const reduce = method === "reduce";
        if (args.length !== (reduce ? 2 : 1)) unsupported(node, method);
        const callback = this.graph.resolve(args[0]);
        if (!isFunction(callback)) unsupported(args[0]);
        const array = lower(receiver);
        const body = this.lambda(callback, scope, reduce ? 4 : 3);
        return reduce
          ? ["reduce", array, lower(args[1]), body]
          : ["iterate", method, array, body];
      }
      if (method !== "String" && indexSelectorLanguage.intrinsic(method))
        return ["call", method, [lower(receiver), ...args.map(lower)]];
    }
    return unsupported(target);
  }

  private expression(raw: ts.Expression, scope: Scope): Expr {
    const node = unwrap(raw);
    const lower = (arg: ts.Expression) => this.expression(arg, scope);
    return this.visit(node, () => {
      if (ts.isStringLiteralLike(node)) return ["literal", node.text];
      if (ts.isNumericLiteral(node)) return ["literal", Number(node.text)];
      if (node.kind === ts.SyntaxKind.NullKeyword) return ["literal", null];
      if (
        node.kind === ts.SyntaxKind.TrueKeyword ||
        node.kind === ts.SyntaxKind.FalseKeyword
      ) {
        return ["literal", node.kind === ts.SyntaxKind.TrueKeyword];
      }
      if (ts.isIdentifier(node)) return this.reference(node, scope);
      if (ts.isArrayLiteralExpression(node))
        return ["array", node.elements.map(lower)];
      if (ts.isObjectLiteralExpression(node)) {
        const entries: [string, Expr][] = [];
        for (const prop of node.properties) {
          if (
            ts.isShorthandPropertyAssignment(prop) &&
            !prop.objectAssignmentInitializer
          ) {
            entries.push([prop.name.text, lower(prop.name)]);
          } else if (ts.isPropertyAssignment(prop)) {
            const name = propertyName(prop.name);
            if (name === "__proto__") unsupported(prop.name);
            entries.push([name, lower(prop.initializer)]);
          } else unsupported(prop);
        }
        return ["object", entries];
      }
      if (
        ts.isPropertyAccessExpression(node) ||
        ts.isElementAccessExpression(node)
      ) {
        const literal = this.graph.enumLiteral(node);
        if (literal !== undefined) return ["literal", literal];
        if (ts.isPropertyAccessExpression(node) && this.graph.declaration(node))
          return this.reference(node, scope);
        if (ts.isOptionalChain(node) && !node.questionDotToken)
          unsupported(node);
        const key: Expr = ts.isPropertyAccessExpression(node)
          ? ["literal", node.name.text]
          : lower(node.argumentExpression);
        return [
          node.questionDotToken ? "optional" : "get",
          lower(node.expression),
          key,
        ];
      }
      if (ts.isCallExpression(node)) return this.call(node, scope);
      if (ts.isTypeOfExpression(node))
        return ["unary", "typeof", lower(node.expression)];
      if (ts.isPrefixUnaryExpression(node)) {
        const op = ts.tokenToString(node.operator);
        if (op === "!" || op === "-" || op === "+")
          return ["unary", op, lower(node.operand)];
      }
      if (ts.isConditionalExpression(node))
        return [
          "if",
          lower(node.condition),
          lower(node.whenTrue),
          lower(node.whenFalse),
        ];
      if (ts.isBinaryExpression(node)) {
        const op = node.operatorToken.getText();
        if (
          (op === "==" || op === "!=") &&
          unwrap(node.right).kind === ts.SyntaxKind.NullKeyword
        ) {
          const check: Expr = ["unary", "nullish", lower(node.left)];
          return op === "==" ? check : ["unary", "!", check];
        }
        if (!indexSelectorLanguage.binary(op)) unsupported(node.operatorToken);
        return ["binary", op, lower(node.left), lower(node.right)];
      }
      if (ts.isTemplateExpression(node)) {
        let result: Expr = ["literal", node.head.text];
        for (const span of node.templateSpans) {
          result = [
            "binary",
            "+",
            result,
            ["call", "String", [lower(span.expression)]],
          ];
          if (span.literal.text)
            result = ["binary", "+", result, ["literal", span.literal.text]];
        }
        return result;
      }
      return unsupported(node);
    });
  }
}
