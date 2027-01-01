import type {
  IndexContribution,
  IndexHandle,
  IndexHit,
  IndexIdentity,
  IndexScalar,
} from "../contract.js";
import { normalizeHistoryCut } from "../history/cut.js";
import { isHistoryBinding } from "../history/source.js";
import { IndexExpressionOverflow } from "../model/operators.js";
import { ModelIndexError } from "../model/error.js";
import { IndexQueryError } from "../errors.js";
import {
  evaluateIndexExpression,
  type IndexExpression,
} from "../model/expressions.js";
import {
  effectiveIndexLimits,
  matchesIndexQuery,
  normalizeIndexParameters,
  type IndexLimits,
  type NormalizedIndexQuery,
} from "../query.js";
import {
  compareIndexHits,
  compareIndexValues,
  encodeIndexKey,
  identifyIndexHit,
} from "../values.js";
import { MeasureAccumulator } from "./aggregates.js";
import {
  column,
  type IndexCandidateProjection,
  type Frame,
} from "./candidates.js";
import { grainAt } from "./analysis.js";
import { reject, isList, same } from "./checks.js";
import {
  grouped,
  type Contribution,
  type PackagePlan,
  type Probe,
  type QueryPlan,
  type Select,
  type SourceRows,
} from "./plan.js";
import { rankHits, validateIndexSearch } from "./search.js";
import type { RankedHits } from "./channels.js";

type Values = Readonly<Record<string, IndexScalar>>;
type Row = {
  readonly columns: Values;
  readonly root?: IndexContribution;
  readonly identity?: readonly string[];
  readonly grain?: string;
  readonly arm?: number;
};
interface Request {
  readonly cut?: NormalizedIndexQuery["cut"];
  readonly params?: Readonly<Record<string, unknown>>;
  readonly search?: unknown;
  readonly branch?: string;
  readonly failOnProjectionError?: boolean;
  readonly snapshot?: boolean;
  readonly prefix?: readonly IndexScalar[];
  readonly range?: NormalizedIndexQuery["range"];
}

const text = { type: "String", codec: "text-v1", nullable: false };
function compareIdentity(a?: IndexIdentity, b?: IndexIdentity): number {
  const left = typeof a === "string" ? [a] : (a ?? []);
  const right = typeof b === "string" ? [b] : (b ?? []);
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const cmp = compareIndexValues(text, left[i], right[i]);
    if (cmp) return cmp;
  }
  return left.length - right.length;
}

function identityOf(frame: Frame, plan: PackagePlan): string[] {
  const result: string[] = [];
  for (const [alias, row] of Object.entries(frame)) {
    result.push(alias, row ? "present" : "absent");
    if (!row) continue;
    result.push(row.documentId, row.branch);
    if (row.itemId !== undefined)
      result.push(
        ...(typeof row.itemId === "string" ? [row.itemId] : row.itemId),
      );
    if (row.setKey !== undefined) result.push(row.setKey);
    if (plan.sources[alias][0].kind === "drive-folder")
      result.push(row.columns.nodeId as string);
  }
  return result;
}

function visibleRows(
  plan: PackagePlan,
  input: SourceRows,
  request: Request,
  maxRows: number,
): SourceRows {
  let branch = request.branch;
  let count = 0;
  return Object.fromEntries(
    Object.keys(plan.sources).map((alias) => {
      const rows = input[alias];
      if (!isList(rows)) reject("INDEX_UNAVAILABLE");
      const binding = plan.sources[alias][0];
      const folder = binding.kind === "drive-folder";
      const seen = new Set<string>();
      const sorted: Contribution[] = [];
      for (const row of rows) {
        branch ??= row.branch;
        if (!row.branch || !row.documentId || branch !== row.branch)
          reject("INDEX_UNAVAILABLE");
        if (
          isHistoryBinding(binding) &&
          (typeof row.itemId !== "string" || !row.itemId)
        )
          reject("INDEX_UNAVAILABLE");
        if (folder) {
          const nodeId = row.columns.nodeId;
          if (typeof nodeId !== "string" || !nodeId)
            reject("INDEX_UNAVAILABLE");
          const identity = JSON.stringify([
            row.documentId,
            row.branch,
            "folder",
            nodeId,
          ]);
          if (seen.has(identity)) continue;
          seen.add(identity);
        }
        if (++count > maxRows) reject("INDEX_LIMIT");
        sorted.push(row);
      }
      sorted.sort(
        (a, b) =>
          compareIdentity(a.documentId, b.documentId) ||
          compareIdentity(a.itemId, b.itemId) ||
          compareIdentity(a.setKey, b.setKey) ||
          (folder
            ? compareIdentity(
                a.columns.nodeId as string,
                b.columns.nodeId as string,
              )
            : 0),
      );
      return [alias, sorted];
    }),
  );
}

function deduplicate(rows: readonly Row[]): Row[] {
  const unique = new Map<string, Row>();
  for (const { columns } of rows)
    unique.set(JSON.stringify(columns), { columns });
  return [...unique.values()];
}

class Evaluation {
  readonly sources: SourceRows;
  readonly params: NormalizedIndexQuery["params"];
  private readonly probes = new Map<
    readonly Probe[],
    Map<string, IndexContribution[]>
  >();
  private readonly bound = new Map<IndexExpression, IndexExpression>();
  private readonly materialized?: ReturnType<
    IndexCandidateProjection["authorize"]
  >;
  private combinations = 0;
  private groups = 0;
  private partial = false;
  private readonly limits: IndexLimits;
  private readonly grains = new Map<Select, number>();
  constructor(
    readonly plan: PackagePlan,
    sources: SourceRows,
    readonly request: Request,
    projection?: IndexCandidateProjection,
    limits?: Partial<IndexLimits>,
  ) {
    this.limits = effectiveIndexLimits(plan, limits);
    if (request.range && !request.prefix)
      this.request = { ...request, prefix: [] };
    normalizeHistoryCut(plan, request.cut);
    try {
      this.params = normalizeIndexParameters(plan, request.params);
    } catch {
      reject("INDEX_INVALID_QUERY");
    }
    if (plan.kind !== "ordered")
      validateIndexSearch(plan, request.search, "execution");
    this.sources = visibleRows(plan, sources, request, this.limits.maxRows);
    if (plan.grain) this.numberGrains(plan.query);
    if (plan.execution === "materialized")
      this.materialized = projection?.authorize(plan, this.sources);
  }

  private bind(expr: IndexExpression): IndexExpression {
    if (expr.kind !== "operation") return expr;
    const known = this.bound.get(expr);
    if (known) return known;
    const args = expr.args.map((arg) => this.bind(arg));
    const rhs = args[1];
    if (
      (expr.op === "in" || expr.op === "not in") &&
      args.length === 2 &&
      rhs.kind === "reference" &&
      rhs.alias === "$params"
    ) {
      const values = this.params[rhs.path[0]];
      if (isList(values))
        args.splice(
          1,
          1,
          ...values.map((value) => ({
            kind: "literal" as const,
            value,
            field: rhs.field,
          })),
        );
    }
    const result = { ...expr, args };
    this.bound.set(expr, result);
    return result;
  }

  private value(
    expr: IndexExpression,
    query: Select,
    row: Frame,
    aggregates?: readonly IndexScalar[],
  ): IndexScalar {
    return evaluateIndexExpression(this.bind(expr), (alias, path) => {
      if (alias === "$params") return this.params[path[0]];
      if (alias === "$aggregate") return aggregates?.[Number(path[0])];
      if (alias === "$exists")
        return !this.rows(query.exists[Number(path[0])], row).next().done;
      return column(row[alias], path[0]);
    });
  }

  private candidates(
    alias: string,
    probes: readonly Probe[],
    frame: Frame,
  ): readonly IndexContribution[] {
    if (!probes.length) return this.sources[alias];
    const choose = this.materialized?.get(probes);
    if (choose) return choose(frame);
    const key = probes.map(({ outer }) =>
      column(frame[outer.alias], outer.name),
    );
    if (key.some((value) => value == null)) return [];
    let lookup = this.probes.get(probes);
    if (!lookup) {
      lookup = new Map<string, IndexContribution[]>();
      this.probes.set(probes, lookup);
      for (const row of this.sources[alias]) {
        const values = probes.map((p) => column(row, p.column));
        if (values.some((value) => value == null)) continue;
        const identity = JSON.stringify(values);
        const entries = lookup.get(identity);
        if (entries) entries.push(row);
        else lookup.set(identity, [row]);
      }
    }
    return lookup.get(JSON.stringify(key)) ?? [];
  }

  private rowValue<T>(operation: () => T): T | undefined {
    try {
      return operation();
    } catch (error) {
      if (!(error instanceof ModelIndexError) || error.issue !== "EXPRESSION")
        throw error;
      const strict =
        this.request.failOnProjectionError ?? this.plan.requiresComplete;
      if (this.plan.requiresStrict || this.request.snapshot || strict)
        reject("INDEX_INCOMPLETE");
      this.partial = true;
      return;
    }
  }

  private tick(): void {
    if (++this.combinations > this.limits.maxCombinations)
      reject("INDEX_LIMIT");
  }

  private *join(query: Select, frame: Frame, index: number): Generator<Frame> {
    const join = query.joins.at(index);
    if (!join) {
      const predicate = query.where;
      if (
        !predicate ||
        this.rowValue(() => this.value(predicate, query, frame)) === true
      )
        yield frame;
      return;
    }
    const one = Object.hasOwn(this.plan.cardinality, join.alias);
    let matched = false;
    let single: Frame | undefined;
    for (const contribution of this.candidates(
      join.alias,
      join.probes,
      frame,
    )) {
      this.tick();
      const next = { ...frame, [join.alias]: contribution };
      if (this.rowValue(() => this.value(join.on, query, next)) !== true)
        continue;
      if (one && matched) reject("INDEX_EVALUATION_FAILED");
      matched = true;
      if (one) single = next;
      else yield* this.join(query, next, index + 1);
    }
    if (single) yield* this.join(query, single, index + 1);
    if (!matched && join.kind === "left")
      yield* this.join(query, { ...frame, [join.alias]: null }, index + 1);
  }

  private *rows(query: Select, outer: Frame = {}): Generator<Frame> {
    if (query.derived) {
      for (const row of this.query(query.derived)) {
        const source = {
          documentId: "",
          derived: row,
          branch: "",
          columns: row.columns,
        };
        yield* this.join(query, { [query.from]: source }, 0);
      }
      return;
    }
    for (const contribution of this.candidates(
      query.from,
      query.probes,
      outer,
    )) {
      if (query.probes.length) this.tick();
      yield* this.join(query, { ...outer, [query.from]: contribution }, 0);
    }
  }

  private numberGrains(query: QueryPlan, derived = false): void {
    if (query.kind !== "select") {
      for (const arm of query.arms) this.numberGrains(arm, derived);
    } else if (query.derived) this.numberGrains(query.derived, true);
    else if (derived || grouped(query))
      this.grains.set(query, this.grains.size);
  }

  private grain(query: Select, frame: Frame): string | undefined {
    if (!this.plan.grain) return;
    if (query.derived) return frame[query.from]?.derived?.grain;
    const arm = this.grains.get(query);
    if (arm === undefined) return;
    const grain = grainAt(this.plan.grain, arm);
    if (!grain) return;
    const identity = grain.map((name) => {
      const [alias, key] = name.split(".");
      return column(frame[alias], key);
    });
    return JSON.stringify([arm, ...identity]);
  }

  private select(
    query: Select,
    row: Frame,
    aggregates?: readonly IndexScalar[],
  ): Values {
    return Object.fromEntries(
      query.select.map(({ name, expression }) => [
        name,
        this.value(expression, query, row, aggregates),
      ]),
    );
  }

  private inBounds(key: readonly IndexScalar[]): boolean {
    if (
      key.some(
        (value, i) => value === null && this.plan.key[i].nulls === "skip",
      )
    )
      return false;
    return (
      !this.request.prefix ||
      matchesIndexQuery(
        this.plan,
        { key },
        this.request as NormalizedIndexQuery,
      )
    );
  }

  private group(query: Select): Row[] {
    type Group = {
      row?: Frame;
      measures: MeasureAccumulator[];
      seen?: Map<string, string>;
    };
    const groups = new Map<string, Group>();
    const add = (id: string): Group => {
      if (++this.groups > this.limits.maxGroups) reject("INDEX_LIMIT");
      const group: Group = {
        measures: query.aggregates.map(
          (aggregate) => new MeasureAccumulator(aggregate),
        ),
      };
      groups.set(id, group);
      return group;
    };
    if (!query.groupBy.length) add("[]");
    const dimensions = query.groupBy.map(
      (group) =>
        query.select.find((item) => same(item.expression, group))!.name,
    );
    const positions = this.plan.key.map((field) =>
      dimensions.indexOf(field.name!),
    );
    const dimensionKey = !query.distinct && positions.every((i) => i >= 0);
    for (const frame of this.rows(query)) {
      const values = query.groupBy.map((group) =>
        this.value(group, query, frame),
      );
      if (dimensionKey && !this.inBounds(positions.map((i) => values[i])))
        continue;
      const inputs = this.rowValue(() =>
        query.aggregates.map((agg) =>
          agg.tuple
            ? agg.tuple.map((x) => this.value(x, query, frame))
            : agg.input
              ? this.value(agg.input, query, frame)
              : true,
        ),
      );
      if (!inputs) continue;
      const id = JSON.stringify(values);
      const group = groups.get(id) ?? add(id);
      group.row ??= frame;
      const contribution = this.grain(query, frame);
      if (contribution !== undefined) {
        const signature = JSON.stringify(inputs);
        group.seen ??= new Map();
        const prior = group.seen.get(contribution);
        if (prior !== undefined) {
          if (signature !== prior) reject("INDEX_EVALUATION_FAILED");
          continue;
        }
        group.seen.set(contribution, signature);
      }
      inputs.forEach((value, index) => group.measures[index].add(value));
    }

    const result: Row[] = [];
    for (const group of groups.values()) {
      const totals = group.measures.map((measure) => measure.finish());
      const row = group.row ?? {};
      if (query.having && this.value(query.having, query, row, totals) !== true)
        continue;
      if (result.length >= this.limits.maxRows) reject("INDEX_LIMIT");
      result.push({ columns: this.select(query, row, totals) });
    }
    return result;
  }

  private query(query: QueryPlan): Row[] {
    const limit = this.limits.maxRows;
    if (query.kind !== "select") {
      const rows: Row[] = [];
      for (const [arm, part] of query.arms.entries()) {
        for (const row of this.query(part)) {
          if (rows.length >= limit) reject("INDEX_LIMIT");
          rows.push({ ...row, arm });
        }
      }
      return query.kind === "union" ? deduplicate(rows) : rows;
    }
    const rows: Row[] = grouped(query) ? this.group(query) : [];
    if (!grouped(query))
      for (const frame of this.rows(query)) {
        const columns = this.rowValue(() => this.select(query, frame));
        if (!columns) continue;
        if (rows.length >= limit) reject("INDEX_LIMIT");
        const root = frame[query.from]!;
        rows.push({
          columns,
          root,
          grain: this.grain(query, frame),
          identity: identityOf(frame, this.plan),
        });
      }
    return query.distinct ? deduplicate(rows) : rows;
  }

  run(): RankedHits {
    const hits: IndexHit[] = [];
    const included = Object.keys(this.plan.include);
    for (const row of this.query(this.plan.query)) {
      const key = this.plan.key.map((f) => row.columns[f.name!]);
      if (!this.inBounds(key)) continue;
      if (
        key.length &&
        encodeIndexKey(this.plan.key, key).length > this.limits.keyBytes
      )
        reject("INDEX_LIMIT");
      const meta = this.plan.arms![row.arm ?? 0];
      const root = row.root;
      hits.push(
        identifyIndexHit(
          {
            key,
            ...(row.arm !== undefined && { arm: row.arm }),
            ...(root && { branch: root.branch }),
            ...(root && meta.mode === "row" && { documentId: root.documentId }),
            ...(root?.itemId !== undefined && { itemId: root.itemId }),
            ...(included.length && {
              value: Object.fromEntries(
                included.map((k) => [k, row.columns[k]]),
              ),
            }),
          },
          row.identity ?? [],
        ),
      );
    }
    if (this.plan.kind !== "ordered")
      return rankHits(this.plan, hits, this.request.search);
    hits.sort((a, b) => compareIndexHits(this.plan, a, b));
    return this.partial
      ? Object.assign(hits, { partial: true as const })
      : hits;
  }
}

export function evaluatePackageIndex(
  handle: IndexHandle,
  sources: SourceRows,
  request: Request = {},
  projection?: IndexCandidateProjection,
  limits?: Partial<IndexLimits>,
): RankedHits {
  if (handle.source !== "package") reject("INDEX_CAPABILITY_MISSING");
  try {
    return new Evaluation(
      handle as PackagePlan,
      sources,
      request,
      projection,
      limits,
    ).run();
  } catch (error) {
    if (error instanceof IndexQueryError) throw error;
    if (error instanceof IndexExpressionOverflow) reject("INDEX_OVERFLOW");
    if (error instanceof ModelIndexError && error.issue === "CAPABILITY")
      reject("INDEX_CAPABILITY_MISSING");
    return reject("INDEX_EVALUATION_FAILED");
  }
}
