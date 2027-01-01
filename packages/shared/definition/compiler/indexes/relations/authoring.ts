import type {
  AliasedExpression,
  AnyColumn,
  AnyColumnWithTable,
  Expression,
  ExpressionBuilder,
  ExpressionWrapper,
  ExtractTypeFromReferenceExpression,
  JoinBuilder,
  OperandValueExpressionOrList,
  Selection,
  SqlBool,
} from "kysely";
import type {
  AnyFieldDescriptor,
  EnumDescriptor,
  DefaultedOf,
  InputOf,
  RequiredOf,
  SourceOf,
} from "../../../dsl/types.js";
import type {
  IndexAccess,
  IndexAccessArgs,
  IndexHandle,
  IndexHit,
  IndexOrder,
  IndexScalar,
} from "../contract.js";
import type { IndexLimits } from "../query.js";
import type { Grain, Measure, SourceBinding, SourceModule } from "./plan.js";
import type { TextFunction, NumberFunction } from "../model/capture.js";
import type { SearchArgs, SearchDeclaration, SearchPlan } from "./channels.js";

type RecordKeys<T> = keyof T & string;
type Item<T> = T extends readonly (infer V)[] ? V : T;
type Surface<T> = { [K in keyof T]: T[K] };
export type ModuleState<M extends SourceModule> = ReturnType<
  M["utils"]["createState"]
>;
type Global<M extends SourceModule> =
  ModuleState<M> extends { global: infer G } ? G : never;
type ScalarColumns<G> = {
  [K in keyof G as G[K] extends IndexScalar ? K : never]: G[K];
};
export interface Relation<
  Row extends object = object,
  Args extends object = object,
> {
  readonly bindings: readonly SourceBinding[];
  readonly __row?: Row;
  readonly __args?: Args;
}
export type Sources = Readonly<Record<string, SourceModule | Relation>>;
type RowOf<S> =
  S extends Relation<infer R>
    ? R
    : S extends SourceModule
      ? ScalarColumns<Global<S>> & { $id: string }
      : never;
type CutFor<S extends Sources> = {
  [K in keyof S]: S[K] extends Relation<object, infer Args>
    ? Args extends { cut: infer Cut }
      ? Cut
      : never
    : never;
}[keyof S];
type RelationArgs<S extends Sources> = [CutFor<S>] extends [never]
  ? object
  : { cut: CutFor<S> };
type Tables<S extends Sources> = { [A in keyof S]: RowOf<S[A]> };
type RootOf<R> = R extends { $id: string }
  ? R extends { $itemId: infer I }
    ? { documentId: string; branch: string; itemId: I }
    : { documentId: string; branch: string }
  : { branch: string };

type IsUnion<T, U = T> = T extends U ? ([U] extends [T] ? false : true) : never;
type Ref<DB, T extends keyof DB> =
  | AnyColumnWithTable<DB, T>
  | (true extends IsUnion<keyof DB> ? never : AnyColumn<DB, T>);
type Selectable<DB, T extends keyof DB> =
  | Ref<DB, T>
  | `${Ref<DB, T>} as ${string}`
  | AliasedExpression<unknown, string>;
type InputRef<DB, T extends keyof DB> = Ref<DB, T> | Expression<unknown>;
type Predicate<DB, T extends keyof DB> =
  | Expression<SqlBool | null>
  | ((eb: ExpressionBuilder<DB, T>) => Expression<SqlBool | null>);
type Operator =
  | "="
  | "!="
  | "<>"
  | "<"
  | ">"
  | "<="
  | ">="
  | "is"
  | "is not"
  | "in"
  | "not in";

interface MeasureType<F extends string = string, V = unknown> {
  readonly __fn: F;
  readonly __input: V;
}
interface MeasureBuilder<F extends string, V> extends Expression<
  F extends "count"
    ? string
    : F extends "sum" | "avg"
      ? number | string | null
      : V | null
> {
  as<const A extends string>(alias: A): AliasedExpression<MeasureType<F, V>, A>;
  distinct(): MeasureBuilder<F, V>;
}
type MeasureFn<DB, T extends keyof DB, F extends string> = <
  R extends InputRef<DB, T>,
>(
  input: R,
) => MeasureBuilder<F, ExtractTypeFromReferenceExpression<DB, T, R>>;
type NonNullRef<DB, T extends keyof DB, R = Ref<DB, T>> = R extends string
  ? null extends ExtractTypeFromReferenceExpression<DB, T, R>
    ? never
    : R
  : never;
type RequiredOperand<DB, T extends keyof DB> =
  | NonNullRef<DB, T>
  | Expression<NonNullable<IndexScalar>>;
type ScalarFunction<DB, T extends keyof DB, Name extends string, V> = {
  <O extends V = V>(
    name: V extends O ? Name : never,
    args: readonly RequiredOperand<DB, T>[],
  ): ExpressionWrapper<DB, T, O>;
  <O extends V | null = V>(
    name: V extends O ? Name : never,
    args: readonly InputRef<DB, T>[],
  ): ExpressionWrapper<DB, T, O | null>;
};
type Operand<R> = R extends Expression<infer V> ? V : R;
type BinaryResult<L, Op, R> = Op extends "is" | "is not"
  ? boolean
  : Op extends "in" | "not in"
    ? R extends readonly []
      ? boolean
      : boolean | Extract<L | Operand<Item<R>>, null>
    :
        | (Op extends Operator ? boolean : NonNullable<L>)
        | Extract<L | Operand<R>, null>;

type BooleanTerms<DB, T extends keyof DB> = <V extends boolean | null>(
  terms: readonly Expression<V>[],
) => ExpressionWrapper<DB, T, boolean | Extract<V, null>>;

type SelectBuilder<DB, T extends keyof DB> = {
  readonly and: BooleanTerms<DB, T>;
  readonly or: BooleanTerms<DB, T>;

  <
    L extends InputRef<DB, T>,
    Op extends Operator | "+" | "-" | "*" | "/",
    R extends OperandValueExpressionOrList<DB, T, L>,
  >(
    lhs: L,
    op: Op,
    rhs: R,
  ): ExpressionWrapper<
    DB,
    T,
    BinaryResult<ExtractTypeFromReferenceExpression<DB, T, L>, Op, R>
  >;
  readonly fn: ScalarFunction<DB, T, TextFunction, string> &
    ScalarFunction<DB, T, NumberFunction, number> & {
      readonly coalesce: ExpressionBuilder<DB, T>["fn"]["coalesce"];
      readonly countAll: () => MeasureBuilder<"count", never>;
      readonly count: MeasureFn<DB, T, "count">;
      readonly min: MeasureFn<DB, T, "min">;
      readonly max: MeasureFn<DB, T, "max">;
      readonly sum: MeasureFn<DB, T, "sum">;
      readonly avg: MeasureFn<DB, T, "avg">;
      <V extends boolean = boolean>(
        name: boolean extends V ? "is_missing" : never,
        args: readonly [InputRef<DB, T>],
      ): ExpressionWrapper<DB, T, V>;
    };
} & Omit<ExpressionBuilder<DB, T>, "fn" | "eb">;

type JoinArgs<DB, T extends keyof DB> =
  | [left: Ref<DB, T>, right: Ref<DB, T>]
  | [on: (join: JoinBuilder<DB, T>) => JoinBuilder<DB, T>];
type Outer<DB, A extends keyof DB> = {
  [K in keyof DB]: K extends A
    ? { [C in keyof DB[K]]: DB[K][C] | null }
    : DB[K];
};

type Shape<
  O extends object = object,
  R extends object = object,
  G extends boolean = boolean,
  D extends boolean = boolean,
> = {
  readonly output: O;
  readonly root: R;
  readonly grouped: G;
  readonly distinct: D;
};
export interface Statement {
  readonly __arms: readonly Shape[];
  toOperationNode(): unknown;
}

interface Compound<A extends readonly Shape[]> extends Statement {
  readonly __arms: A;
  unionAll<Q extends Statement>(
    other: Q,
  ): Compound<readonly [...A, ...Q["__arms"]]>;
  union<Q extends Statement>(
    other: Q,
  ): Compound<readonly [Shape<A[0]["output"], object, false, true>]>;
  as<const Name extends string>(alias: Name): Derived<Name, A[0]["output"]>;
}

interface Derived<Name extends string, O extends object> {
  readonly __alias: Name;
  readonly __columns: O;
}

interface Select<
  DB,
  T extends keyof DB,
  R extends object,
  Correlated = unknown,
  O extends object = Record<never, never>,
  G extends boolean = false,
  D extends boolean = false,
> extends Compound<readonly [Shape<O, R, G, D>]> {
  select<const S extends Selectable<DB, T> | readonly Selectable<DB, T>[]>(
    columns: S | ((eb: SelectBuilder<DB, T>) => S),
  ): Select<DB, T, R, Correlated, O & Selection<DB, T, Item<S>>, G, D>;
  innerJoin<A extends Exclude<keyof DB, T> & string>(
    alias: A,
    ...args: JoinArgs<DB, T | A>
  ): Select<DB, T | A, R, Correlated, O, G, D>;
  leftJoin<A extends Exclude<keyof DB, T> & string>(
    alias: A,
    ...args: JoinArgs<DB, T | A>
  ): Select<Outer<DB, A>, T | A, R, Correlated, O, G, D>;
  where<L extends InputRef<DB, T>>(
    lhs: L,
    op: Operator,
    rhs: OperandValueExpressionOrList<DB, T, L>,
  ): Select<DB, T, R, Correlated, O, G, D>;
  where(
    predicate: Predicate<DB & Correlated, T>,
  ): Select<DB, T, R, Correlated, O, G, D>;
  whereRef(
    left: Ref<DB, T>,
    op: Operator,
    right: Ref<DB, T>,
  ): Select<DB, T, R, Correlated, O, G, D>;
  having<L extends InputRef<DB, T>>(
    lhs: L,
    op: Operator,
    rhs: OperandValueExpressionOrList<DB, T, L>,
  ): Select<DB, T, R, Correlated, O, G, D>;
  having(predicate: Predicate<DB, T>): Select<DB, T, R, Correlated, O, G, D>;
  groupBy(
    columns:
      | Ref<DB, T>
      | readonly Ref<DB, T>[]
      | ((
          eb: ExpressionBuilder<DB, T>,
        ) => InputRef<DB, T> | readonly InputRef<DB, T>[]),
  ): Select<DB, T, R, Correlated, O, true, D>;
  distinct(): Select<DB, T, R, Correlated, O, G, true>;
}

interface Database<DB> {
  selectFrom<A extends RecordKeys<DB>>(alias: A): Select<DB, A, RootOf<DB[A]>>;
  selectFrom<A extends string, O extends object>(
    source: Derived<A, O>,
  ): Select<Record<A, O>, A, object, DB>;
}
export type ValueDescriptor =
  | (AnyFieldDescriptor & { readonly kind: "scalar" | "ref" })
  | EnumDescriptor;
export type ParameterInput =
  | ValueDescriptor
  | {
      readonly list: ValueDescriptor;
      readonly maxItems: number;
      readonly defaultValue?: readonly NonNullable<IndexScalar>[];
    };
export type ParameterMap = Readonly<Record<string, ParameterInput>>;
type Descriptor<P> = P extends { list: infer D } ? D : P;
type ParameterValue<P> = P extends { list: infer D }
  ? readonly Exclude<InputOf<D>, undefined>[] | Extract<InputOf<D>, null>
  : InputOf<P>;
type RequiredParameters<P> = {
  [K in keyof P]: P[K] extends { defaultValue: readonly unknown[] }
    ? never
    : Descriptor<P[K]> extends EnumDescriptor
      ? K
      : RequiredOf<Descriptor<P[K]>> extends true
        ? DefaultedOf<Descriptor<P[K]>> extends true
          ? never
          : K
        : never;
}[keyof P];
type ArgumentValues<P> = Surface<
  { [K in RequiredParameters<P>]: ParameterValue<P[K]> } & {
    [K in Exclude<keyof P, RequiredParameters<P>>]?: ParameterValue<P[K]>;
  }
>;
type ParameterArgs<P> = [keyof P] extends [never]
  ? object
  : [RequiredParameters<P>] extends [never]
    ? { params?: ArgumentValues<P> }
    : { params: ArgumentValues<P> };
type QueryParameters<P> = {
  [K in keyof P]: P[K] extends { list: infer D }
    ? readonly Expression<SourceOf<D>>[]
    : Expression<SourceOf<P[K]>>;
};
type Output<Q extends Statement> = Q["__arms"][0]["output"];
type Ordering = readonly (IndexOrder | "asc" | "desc")[];
type Measures = Readonly<Record<string, Measure>>;
type Results = Readonly<Record<string, ValueDescriptor>>;
type OutputNames<Q extends Statement> = RecordKeys<Output<NoInfer<Q>>>;
type MeasureNames<Q extends Statement> = {
  [K in OutputNames<Q>]: Output<Q>[K] extends MeasureType ? K : never;
}[OutputNames<Q>];
type AllowedNames<D> = D extends SearchDeclaration ? keyof D : never;
type CommonOptions =
  | "name"
  | "sources"
  | "parameters"
  | "query"
  | "order"
  | "result"
  | "measures"
  | "cardinality"
  | "grain"
  | "execution"
  | "access"
  | "limits";
type OptionsFor<K> = K extends { kind: infer N }
  ? Extract<SearchDeclaration, { kind?: N }>
  : Extract<SearchDeclaration, { kind?: "ordered" }>;
type ExtraProperties<D> = Exclude<
  keyof D,
  CommonOptions | AllowedNames<OptionsFor<D>>
>;
export type PackageOptions<
  S extends Sources,
  P extends ParameterMap,
  Q extends Statement,
  K extends readonly string[],
  M extends Measures,
  A extends IndexAccess,
  Order extends Ordering,
  Res extends Results,
  Kind extends SearchDeclaration,
> = {
  readonly name: string;
  readonly sources: S;
  readonly parameters?: P;
  readonly query: (context: {
    readonly db: Database<Tables<S>>;
    readonly params: QueryParameters<P>;
  }) => Q;
  readonly key?: K &
    (Statement extends Q ? unknown : readonly RecordKeys<Output<NoInfer<Q>>>[]);
  readonly order?: Kind extends {
    kind: "text" | "spatial" | "vector" | "hybrid";
  }
    ? never
    : Order & { readonly length: NoInfer<K>["length"] };
  readonly result?: Res &
    (Statement extends Q
      ? unknown
      : Record<Exclude<keyof Res, OutputNames<Q>>, never>);
  readonly measures?: M &
    (Statement extends Q
      ? unknown
      : Record<Exclude<keyof M, MeasureNames<NoInfer<Q>>>, never>);
  readonly cardinality?: Partial<Record<RecordKeys<S>, "one">>;
  readonly grain?: Grain;
  readonly execution?: "query" | "materialized";
  readonly access?: A;
  readonly limits?: Partial<IndexLimits>;
} & Kind &
  Record<ExtraProperties<Kind>, never> &
  (Statement extends Q
    ? unknown
    : { readonly fields?: readonly OutputNames<Q>[] });

type Returned<T, M, G> =
  T extends MeasureType<infer F, infer V>
    ? F extends "count"
      ? M extends { encoding: "int32" }
        ? number
        : string
      :
          | (F extends "min" | "max"
              ? NonNullable<V>
              : M extends { encoding: "int32" }
                ? number
                : string)
          | (G extends true ? (null extends V ? null : never) : null)
    : T;
type Resolved<O, G, M, Res> = {
  [K in keyof O]: K extends keyof Res
    ? SourceOf<Res[K]>
    : Returned<O[K], K extends keyof M ? M[K] : Record<never, never>, G>;
};
type KeyTuple<O, K extends readonly string[], Order extends Ordering> = {
  readonly [I in keyof K]: K[I] extends keyof O
    ? Extract<
        I extends keyof Order
          ? Order[I] extends { nulls: "first" | "last" }
            ? O[K[I]]
            : NonNullable<O[K[I]]>
          : NonNullable<O[K[I]]>,
        IndexScalar
      >
    : never;
};
type Payload<O, K extends readonly string[]> =
  Exclude<keyof O, K[number]> extends never
    ? Record<never, never>
    : { value: Omit<O, K[number]> };
type Identity<
  S extends Shape,
  K extends readonly string[],
  Kind,
> = Kind extends SearchPlan
  ? S["root"]
  : K extends readonly []
    ? Record<never, never>
    : true extends S["distinct"] | S["grouped"]
      ? Record<never, never>
      : S["root"];
type Result<
  S extends Shape,
  K extends readonly string[],
  Order extends Ordering,
  M,
  Res,
  Kind,
  O = Resolved<S["output"], S["grouped"], M, Res>,
> = Identity<S, K, Kind> & { key: KeyTuple<O, K, Order> } & Payload<O, K>;
type Hits<
  Arms extends readonly Shape[],
  K extends readonly string[],
  Order extends Ordering,
  M,
  Res,
  Kind,
> = Arms extends readonly [infer S extends Shape]
  ? Surface<Result<S, K, Order, M, Res, Kind>>
  : {
      [I in keyof Arms]: Surface<
        Result<Arms[I], K, Order, M, Res, Kind> & {
          arm: I extends `${infer N extends number}` ? N : never;
        }
      >;
    }[number];
type Ranked<Kind> = Kind extends { kind: "spatial" }
  ? { distance: number }
  : Kind extends { kind: "text" | "vector" | "hybrid" }
    ? { score: number }
    : Record<never, never>;
export type PackageHandle<
  S extends Sources,
  P extends ParameterMap,
  Q extends Statement,
  K extends readonly string[],
  M extends Measures,
  A extends IndexAccess,
  Order extends Ordering,
  Res extends Results,
  Kind extends SearchDeclaration,
> = IndexHandle<
  Extract<Hits<Q["__arms"], K, Order, M, Res, Kind> & Ranked<Kind>, IndexHit>,
  IndexAccessArgs<A> & ParameterArgs<P> & SearchArgs<Kind> & RelationArgs<S>
> & {
  readonly source: "package";
  readonly kind: Kind extends { kind: infer V } ? V : "ordered";
};

export type PackageIndexQuery<
  S extends Sources,
  P extends ParameterMap = Record<never, never>,
> = {
  readonly db: Database<Tables<S>>;
  readonly params: QueryParameters<P>;
};
export type PackageIndexSource = SourceModule | Relation;
