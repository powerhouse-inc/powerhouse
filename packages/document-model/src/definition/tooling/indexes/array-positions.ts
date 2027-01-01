import ts from "typescript-5.9";
import { type IndexSourceGraph, isConstant, unwrap } from "./source-graph.js";
import type { Add, Path } from "./collection-inputs.js";
import { type CallInputs, returned } from "./call-inputs.js";

// Only use positions if every reference to the list is accounted for.
// Otherwise the ordinary collection trace follows all possible elements.
export function arrayPositions(graph: IndexSourceGraph) {
  const offsets = new Map<
    ts.ArrayLiteralExpression,
    Map<ts.CallExpression, number>
  >();

  function local(node: ts.Node) {
    if (
      !ts.isVariableDeclaration(node) ||
      !isConstant(node) ||
      !ts.isIdentifier(node.name) ||
      !ts.isVariableStatement(node.parent.parent) ||
      node.parent.parent.modifiers?.some(
        (m) => m.kind === ts.SyntaxKind.ExportKeyword,
      )
    )
      return;
    return node;
  }

  function read(reference: ts.Identifier, callbacks: boolean) {
    const get = reference.parent;
    if (
      !ts.isElementAccessExpression(get) ||
      get.expression !== reference ||
      !ts.isNumericLiteral(get.argumentExpression)
    )
      return false;
    const use = get.parent;
    // Invoking a non-arrow element as a method can mutate its receiver.
    return (
      ((ts.isPropertyAccessExpression(use) ||
        ts.isElementAccessExpression(use)) &&
        use.expression === get) ||
      (callbacks && ts.isCallExpression(use) && use.expression === get)
    );
  }

  function appendOffsets(list: ts.ArrayLiteralExpression) {
    const positions = new Map<ts.CallExpression, number>();
    offsets.set(list, positions);
    const binding = local(list.parent);
    if (!binding || list.elements.some(ts.isSpreadElement)) return positions;
    const block = binding.parent.parent.parent;
    let invoked = false;
    const items = [...list.elements];
    for (const ref of graph.localUses(binding)) {
      const member = ref.parent;
      if (ts.isElementAccessExpression(member) && read(ref, true)) {
        if (!read(ref, false)) invoked = true;
        continue;
      }
      const call = member.parent;
      if (
        !ts.isPropertyAccessExpression(member) ||
        member.name.text !== "push" ||
        !ts.isCallExpression(call) ||
        call.expression !== member ||
        !ts.isExpressionStatement(call.parent) ||
        call.parent.parent !== block ||
        call.arguments.some(ts.isSpreadElement)
      ) {
        positions.clear();
        return positions;
      }
      positions.set(call, items.length);
      items.push(...call.arguments);
    }
    if (
      invoked &&
      !items.every((item) => ts.isArrowFunction(graph.resolve(item)))
    )
      positions.clear();
    return positions;
  }

  function position(list: ts.ArrayLiteralExpression, push: ts.CallExpression) {
    return (offsets.get(list) ?? appendOffsets(list)).get(push);
  }

  // A loop with one unconditional append per item preserves the index
  // of its input, including when it awaits each task. Require a private
  // input literal and a result used only for fixed reads.
  function projected(
    call: ts.CallExpression,
    fn: ts.SignatureDeclaration,
    path: Path,
    add: Add,
  ) {
    const index = Number(path[0]);
    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      call.arguments.length !== 1 ||
      fn.parameters.length !== 1 ||
      fn.parameters[0].dotDotDotToken ||
      !("body" in fn) ||
      !fn.body ||
      !ts.isBlock(fn.body) ||
      fn.body.statements.length !== 3
    )
      return false;
    const values = unwrap(call.arguments[0]);
    if (
      !ts.isArrayLiteralExpression(values) ||
      values.elements.some(ts.isSpreadElement)
    )
      return false;
    const item = values.elements.at(index);
    if (!item) return false;
    const [start, loop, end] = fn.body.statements;
    if (
      !ts.isVariableStatement(start) ||
      start.declarationList.declarations.length !== 1 ||
      !ts.isForOfStatement(loop) ||
      !ts.isVariableDeclarationList(loop.initializer) ||
      !ts.isReturnStatement(end) ||
      !end.expression
    )
      return false;
    const target = local(start.declarationList.declarations[0]);
    const element = loop.initializer.declarations.at(0);
    if (
      !target?.initializer ||
      !ts.isArrayLiteralExpression(target.initializer) ||
      target.initializer.elements.length ||
      !element ||
      !ts.isIdentifier(element.name) ||
      !isConstant(element) ||
      graph.symbol(loop.expression)?.valueDeclaration !== fn.parameters[0] ||
      graph.symbol(end.expression)?.valueDeclaration !== target
    )
      return false;
    const body =
      ts.isBlock(loop.statement) && loop.statement.statements.length === 1
        ? loop.statement.statements[0]
        : loop.statement;
    if (
      !ts.isExpressionStatement(body) ||
      !ts.isCallExpression(body.expression)
    )
      return false;
    const push = body.expression;
    if (
      push.arguments.length !== 1 ||
      !ts.isPropertyAccessExpression(push.expression) ||
      push.expression.name.text !== "push" ||
      graph.symbol(push.expression.expression)?.valueDeclaration !== target
    )
      return false;
    const receiver = local(
      ts.isAwaitExpression(call.parent) ? call.parent.parent : call.parent,
    );
    if (
      !receiver ||
      !graph.localUses(receiver).every((ref) => read(ref, false))
    )
      return false;
    const arg = push.arguments[0];
    const result = ts.isAwaitExpression(arg) ? arg.expression : arg;
    const tail = path.slice(1);
    if (graph.symbol(result)?.valueDeclaration === element) {
      add(item, tail);
      return true;
    }
    if (
      !ts.isCallExpression(result) ||
      result.arguments.length ||
      graph.symbol(result.expression)?.valueDeclaration !== element
    )
      return false;
    const work = graph.resolve(item);
    if (!ts.isArrowFunction(work) || work.parameters.length) return false;
    return returned(work, (expr) => add(expr, tail), tail);
  }
  // A map over a private literal preserves positions. A spread, an
  // escaping result or a callback with access to the source array can
  // break that correspondence, so keep the wider iteration in those cases.
  const elements = new Map<CallInputs, Map<number, CallInputs>>();
  function mapped(
    call: ts.CallExpression,
    site: CallInputs,
    key: Path[number],
  ): CallInputs {
    if (
      typeof key !== "string" ||
      !site.iteration ||
      site.args.length ||
      !ts.isArrowFunction(site.fn) ||
      !site.fn.parameters.length ||
      site.fn.parameters.length > 2 ||
      site.fn.parameters.some((p) => p.dotDotDotToken) ||
      site.fn.parameters.at(1)?.initializer
    )
      return site;
    const source = unwrap(site.iteration.source);
    const list = graph.resolve(source);
    if (list !== source) {
      const binding = local(list.parent);
      if (
        !binding ||
        !graph
          .localUses(binding)
          .every((ref) => ref === source || read(ref, false))
      )
        return site;
    }
    if (
      !ts.isArrayLiteralExpression(list) ||
      list.elements.some(ts.isSpreadElement)
    )
      return site;
    const index = Number(key);
    const item = list.elements.at(index);
    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      key !== String(index) ||
      !item ||
      ts.isOmittedExpression(item)
    )
      return site;
    const parent = call.parent;
    const binding = local(parent);
    if (
      binding
        ? !graph
            .localUses(binding)
            .every(
              (ref) =>
                read(ref, false) ||
                (ts.isVariableDeclaration(ref.parent) &&
                  ref.parent.initializer === ref &&
                  ts.isArrayBindingPattern(ref.parent.name)),
            )
        : !(
            ts.isVariableDeclaration(parent) &&
            ts.isArrayBindingPattern(parent.name)
          ) &&
          !(ts.isElementAccessExpression(parent) && parent.expression === call)
    )
      return site;
    const byIndex = elements.get(site) ?? new Map<number, CallInputs>();
    elements.set(site, byIndex);
    const narrowed = byIndex.get(index) ?? {
      ...site,
      args: [item],
      iteration: undefined,
    };
    byIndex.set(index, narrowed);
    return narrowed;
  }
  return { position, projected, mapped };
}
