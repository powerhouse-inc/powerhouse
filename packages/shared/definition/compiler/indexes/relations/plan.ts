import type {
  DocumentModelDefinition,
  PHBaseState,
} from "../../../../document-model/index.js";
import type {
  IndexContribution,
  IndexField,
  IndexHandle,
  IndexParameter,
} from "../contract.js";
import type { HistoryBinding } from "../history/contract.js";
import type { IndexExpression } from "../model/expressions.js";
import type { SearchPlan } from "./channels.js";

export interface SourceModule {
  readonly documentModel: { readonly global: { readonly id: string } };
  readonly version: number;
  readonly definition: DocumentModelDefinition;
  readonly utils: { readonly createState: (...args: never[]) => PHBaseState };
  readonly indexes?: Readonly<Record<string, IndexHandle>>;
}

export type Fields = Readonly<Record<string, IndexField>>;
export type FieldTable = Readonly<Record<string, Fields>>;
export type Contribution = IndexContribution & { readonly setKey?: string };
export type SourceRows = Readonly<Record<string, readonly Contribution[]>>;
export type Parameters = Readonly<Record<string, IndexParameter>>;

export type HitColumn =
  | { readonly part: "key"; readonly index: number }
  | { readonly part: "value"; readonly name: string }
  | { readonly part: "itemId"; readonly index?: number }
  | { readonly part: "documentId" };

export type SourceBinding =
  | HistoryBinding
  | {
      readonly kind: "model";
      readonly documentType: string;
      readonly version: number;
      readonly direct: boolean;
      readonly columns: Readonly<Record<string, IndexExpression>>;
    }
  | {
      readonly kind: "index";
      readonly handle: IndexHandle;
      readonly columns: Readonly<Record<string, HitColumn>>;
    }
  | { readonly kind: "drive-folder"; readonly version: 1 };

export type Relations = Readonly<Record<string, readonly SourceBinding[]>>;
export type Column = { readonly alias: string; readonly name: string };
export type Probe = { readonly column: string; readonly outer: Column };
export type Measure = {
  readonly encoding?: "int32" | "integerString";
  readonly unit?: string;
  readonly scale?: number;
  readonly rounding?: "halfEven";
  readonly precision?: number;
};
export type Grain =
  | readonly string[]
  | { readonly arms: readonly (readonly string[])[] };
export type Aggregate = {
  readonly fn: "sum" | "avg" | "count" | "min" | "max";
  readonly input?: IndexExpression;
  readonly tuple?: readonly IndexExpression[];
  readonly distinct: boolean;
  readonly output?: string;
  readonly field: IndexField;
};
export type Join = {
  readonly kind: "inner" | "left";
  readonly alias: string;
  readonly on: IndexExpression;
  readonly probes: readonly Probe[];
};
export interface Select {
  readonly kind: "select";
  readonly from: string;
  readonly derived?: SetPlan;
  readonly joins: readonly Join[];
  readonly where?: IndexExpression;
  readonly groupBy: readonly IndexExpression[];
  readonly having?: IndexExpression;
  readonly aggregates: readonly Aggregate[];
  readonly exists: readonly Select[];
  readonly probes: readonly Probe[];
  readonly distinct: boolean;
  readonly select: readonly {
    readonly name: string;
    readonly expression: IndexExpression;
  }[];
}
export interface SetPlan {
  readonly kind: "union" | "unionAll";
  readonly arms: readonly QueryPlan[];
}
export type QueryPlan = Select | SetPlan;
export interface PackagePlan extends IndexHandle {
  readonly source: "package";
  readonly sources: Relations;
  readonly columns: Readonly<Record<string, readonly string[]>>;
  readonly query: QueryPlan;
  readonly result: Fields;
  readonly execution: "query" | "materialized";
  readonly cardinality: Readonly<Record<string, "one">>;
  readonly measures: Readonly<Record<string, Measure>>;
  readonly grain?: Grain;
  readonly parameters: Parameters;
  readonly search?: SearchPlan;
  readonly requiresStrict: boolean;
}

export function grouped(query: Select): boolean {
  return query.groupBy.length > 0 || query.aggregates.length > 0;
}

export function firstArm(plan: QueryPlan): Select {
  return plan.kind === "select" ? plan : firstArm(plan.arms[0]);
}
