import type { TextFunction, NumberFunction } from "./capture.js";
import type { Expression, ExpressionBuilder } from "kysely";
import type { ModelIndexLimits } from "./limits.js";
import type { PHBaseState } from "../../../../document-model/index.js";
import type {
  AnyFieldDescriptor,
  EnumDescriptor,
  SourceOf,
} from "../../../dsl/types.js";
import type {
  IndexAccessArgs,
  IndexHandle,
  IndexHit,
  IndexIdentity,
  IndexOrder,
  IndexScalar,
} from "../contract.js";

// Helpers can export any step of a Kysely case without importing Kysely.
export type {
  CaseBuilder as ModelCaseBuilder,
  CaseWhenBuilder as ModelCaseWhenBuilder,
  CaseThenBuilder as ModelCaseThenBuilder,
  CaseEndBuilder as ModelCaseEndBuilder,
  ExpressionWrapper as ModelCaseExpression,
} from "kysely";
type KyselyCase = ExpressionBuilder<Record<never, never>, never>["case"];
export interface ModelCaseFactory extends KyselyCase {}

/** A Kysely expression that index helpers can return across package boundaries. */
export interface ModelExpression<
  T extends IndexScalar = IndexScalar,
> extends Expression<T> {
  readonly expressionType: T | undefined;
}
type Value<E> = E extends ModelExpression<infer T> ? T : never;
type Predicate = ModelExpression<boolean | null>;
type ScalarOperand<T extends IndexScalar> = T | ModelExpression<T>;
type BooleanResult<T> = ModelExpression<
  null extends T ? boolean | null : boolean
>;
type Numeric = number | null;
type Text = string | null;
type Coalesced<T extends readonly ModelExpression[]> = T extends readonly [
  infer Head extends ModelExpression,
  ...infer Tail extends readonly ModelExpression[],
]
  ? null extends Value<Head>
    ? Exclude<Value<Head>, null> | Coalesced<Tail>
    : Value<Head>
  : null;
export interface ModelCoalesce {
  <const T extends readonly [ModelExpression, ...ModelExpression[]]>(
    ...args: T
  ): ModelExpression<Coalesced<T>>;
}

export interface ModelFunctions {
  <T extends string = string>(
    name: string extends T ? TextFunction : never,
    args: readonly ModelExpression<NonNullable<IndexScalar>>[],
  ): ModelExpression<T>;
  <T extends string = string>(
    name: string extends T ? TextFunction : never,
    args: readonly ModelExpression[],
  ): ModelExpression<T | null>;
  <T extends number = number>(
    name: number extends T ? NumberFunction : never,
    args: readonly ModelExpression<NonNullable<IndexScalar>>[],
  ): ModelExpression<T>;
  <T extends number = number>(
    name: number extends T ? NumberFunction : never,
    args: readonly ModelExpression[],
  ): ModelExpression<T | null>;
  <T extends boolean = boolean>(
    name: boolean extends T ? "is_missing" : never,
    args: readonly [ModelExpression],
  ): ModelExpression<T>;
  readonly coalesce: ModelCoalesce;
}

export interface ModelExpressionBuilder {
  <T extends IndexScalar>(
    lhs: ModelExpression<T>,
    op: "=" | "!=" | "<>" | "<" | ">" | "<=" | ">=",
    rhs: ScalarOperand<NoInfer<T>>,
  ): BooleanResult<T>;
  <T extends IndexScalar>(
    lhs: ModelExpression<T>,
    op: "in" | "not in",
    rhs: readonly ScalarOperand<NoInfer<T>>[],
  ): BooleanResult<T>;
  (
    lhs: ModelExpression,
    op: "is" | "is not",
    rhs: null,
  ): ModelExpression<boolean>;
  <A extends Numeric, B extends Numeric>(
    lhs: ModelExpression<A>,
    op: "+" | "-" | "*" | "/",
    rhs: ScalarOperand<B>,
  ): ModelExpression<null extends A | B ? Numeric : number>;
  (
    lhs: ModelExpression<Text>,
    op: "+" | "-" | "*",
    rhs: ModelExpression<Text>,
  ): ModelExpression<Text>;
  val<const T extends IndexScalar>(value: T): ModelExpression<T>;
  readonly fn: ModelFunctions;
  readonly case: ModelCaseFactory;
  and<T extends Predicate>(terms: readonly T[]): BooleanResult<Value<T>>;
  or<T extends Predicate>(terms: readonly T[]): BooleanResult<Value<T>>;
  not<T extends Predicate>(term: T): BooleanResult<Value<T>>;
  parens<E extends ModelExpression>(expression: E): E;
}

declare const referenceValue: unique symbol;
declare const listElement: unique symbol;
declare const enumDomain: unique symbol;
// Keep stored enum symbols visible through Kysely's case and coalesce
// result types, including arms containing ordinary string literals.
type Stored<T> = [NonNullable<T>] extends [string]
  ? string extends T
    ? T
    : (T & ModelEnumDomain<NonNullable<T>>) | Extract<T, null>
  : T;
/** Opaque source field used by the index builder and selector inputs. */
export interface ModelFieldReference<T> {
  readonly [referenceValue]: T;
}

/** Opaque list element type for item and set projections. */
export interface ModelListReference<T> {
  readonly [listElement]: T;
}

/** Preserves the declared enum values through expression inference. */
export interface ModelEnumDomain<T> {
  readonly [enumDomain]?: T;
}
type Optional<T> = null extends T ? null : never;
type Reference<T, Depth extends unknown[] = []> = ModelFieldReference<T> &
  ([T] extends [IndexScalar]
    ? ModelExpression<Stored<Extract<T, IndexScalar>>>
    : NonNullable<T> extends readonly (infer U)[]
      ? ModelListReference<NonNullable<U>>
      : Depth["length"] extends 9
        ? Record<never, never>
        : {
            readonly [P in keyof NonNullable<T>]: Reference<
              NonNullable<T>[P] | Optional<T>,
              [...Depth, unknown]
            >;
          });
type DocumentView<G, L, V extends number> = {
  readonly header: {
    readonly id: string;
    readonly name: string;
    readonly documentType: string;
    readonly slug: string;
    readonly branch: string;
    readonly createdAtUtcIso: string;
  };
  readonly state: {
    readonly global: G;
    readonly document: { readonly version: V };
  } & ([L] extends [null] ? Record<never, never> : { readonly local: L });
};

export interface ModelColumnContext<S extends PHBaseState> {
  readonly doc: Reference<
    DocumentView<
      S extends { global: infer G } ? G : never,
      S extends { local: infer L } ? (keyof L extends never ? null : L) : null,
      number
    >
  >;
  readonly eb: ModelExpressionBuilder;
}

type OrderOption = "asc" | "desc" | IndexOrder;
type Key = readonly [IndexScalar, ...IndexScalar[]];
type ExpressionKey = readonly [ModelExpression, ...ModelExpression[]];
type Domain<T> = T extends ModelEnumDomain<infer D extends string> ? D : never;
export type ModelExpressionOutput<T> = [Domain<T>] extends [never]
  ? T extends number
    ? number
    : T extends boolean
      ? boolean
      : T extends string
        ? string
        : T
  : Domain<T> | Extract<T, null>;
type ExpressionValues<E extends ExpressionKey> = {
  readonly [I in keyof E]: ModelExpressionOutput<Value<E[I]>>;
};
type Payload = Readonly<Record<string, ModelExpression>>;
type PayloadValues<P extends Payload> = {
  readonly [K in keyof P]: ModelExpressionOutput<Value<P[K]>>;
};
type OrderedKey<K extends Key, O> = {
  readonly [I in keyof K]: I extends keyof O
    ? O[I] extends { nulls: "first" | "last" }
      ? K[I]
      : NonNullable<K[I]>
    : NonNullable<K[I]>;
};
type Hit<K extends Key, O, I, V> = {
  readonly key: OrderedKey<K, O>;
  readonly documentId: string;
  readonly branch: string;
} & (I extends IndexIdentity ? { readonly itemId: I } : Record<never, never>) &
  (keyof V extends never ? Record<never, never> : { readonly value: V });
type Access =
  | {
      readonly audience: string;
      readonly scope?: never;
      readonly traversal?: never;
      readonly require?: never;
    }
  | {
      readonly audience?: string;
      readonly scope: "drive";
      readonly require: "read";
      readonly traversal?: "direct" | "descendants";
    };
type Mode = "document" | "item" | "set";

declare const planToken: unique symbol;
export interface ModelIndexToken<
  H extends IndexHit = IndexHit,
  A extends object = object,
  M extends Mode = Mode,
> {
  readonly [planToken]: { readonly hit: H; readonly args: A; readonly mode: M };
}

/** Chainable result of a model index helper, including computed and item indexes. */
export interface ModelIndexSteps<
  K extends Key,
  I,
  V,
  M extends Mode,
  O,
  A,
> extends ModelIndexToken<Hit<K, O, I, V>, IndexAccessArgs<A>, M> {
  order<const T extends { readonly [P in keyof K]: OrderOption }>(
    options: T,
  ): ModelIndexSteps<K, I, V, M, T, A>;
  access<const T extends Access>(options: T): ModelIndexSteps<K, I, V, M, O, T>;
  limits(options: ModelIndexLimits): this;
}

/** A document key still supports expression filters and included fields. */
export interface DirectModelIndexSteps<
  K extends Key,
  V = Record<never, never>,
  O = Record<never, never>,
  A = Record<never, never>,
> extends ModelIndexSteps<K, undefined, V, "document", O, A> {
  where(predicate: Predicate): DirectModelIndexSteps<K, V, O, A>;
  include<const P extends Payload>(
    fields: P,
  ): DirectModelIndexSteps<K, PayloadValues<P>, O, A>;
  order<const T extends { readonly [P in keyof K]: OrderOption }>(
    options: T,
  ): DirectModelIndexSteps<K, V, T, A>;
  access<const T extends Access>(options: T): DirectModelIndexSteps<K, V, O, T>;
}

export type ModelIndexMap = Readonly<Record<string, IndexHandle>>;
export type ModelIndexHandles<
  T extends Record<string, ModelIndexToken>,
  Version extends number,
> = {
  readonly [K in keyof T]: T[K] extends ModelIndexToken<
    infer H,
    infer A,
    infer M
  >
    ? IndexHandle<H, A> & {
        readonly name: K;
        readonly source: "model";
        readonly kind: "ordered";
        readonly mode: M;
        readonly version: Version;
      }
    : never;
} extends infer Handles
  ? { readonly [P in keyof Handles]: Handles[P] }
  : never;

type Descriptor =
  | EnumDescriptor
  | (AnyFieldDescriptor & { readonly kind: "scalar" | "ref" });
type Signature = readonly [Descriptor, ...Descriptor[]];
type Tuple<D extends Signature> = {
  readonly [P in keyof D]: Extract<SourceOf<D[P]>, IndexScalar>;
};
type Expected<D extends Signature> = {
  readonly [P in keyof D]: ModelExpression<
    Extract<SourceOf<D[P]>, IndexScalar>
  >;
};
type DescriptorMap = Readonly<Record<string, Descriptor>>;
type RecordOf<D extends DescriptorMap> = {
  readonly [K in keyof D]: Extract<SourceOf<D[K]>, IndexScalar>;
};
type IdField = AnyFieldDescriptor & {
  readonly required: true;
  readonly kind: "scalar";
  readonly __types?: { readonly source: string };
};
type IdDescriptor = IdField | readonly [IdField, ...IdField[]];
type IdValue<I> = I extends readonly unknown[]
  ? { readonly [P in keyof I]: string }
  : string;
type IdRef = ModelFieldReference<string> & ModelExpression<string>;
type IdRefs = IdRef | readonly [IdRef, ...IdRef[]];
type ItemDefinition = {
  readonly key: ExpressionKey;
  readonly where?: Predicate;
} & (
  | { readonly id: IdRefs; readonly include?: Payload }
  | { readonly id?: never; readonly include?: never }
);
type ItemResult<R> = R extends ModelIndexToken
  ? R
  : R extends ItemDefinition
    ? ModelIndexSteps<
        ExpressionValues<R["key"]>,
        R extends { id: infer I } ? IdValue<I> : undefined,
        R extends { include: infer V extends Payload }
          ? PayloadValues<V>
          : Record<never, never>,
        R extends { id: IdRefs } ? "item" : "set",
        Record<never, never>,
        Record<never, never>
      >
    : never;

type SelectorValue<T> = T extends readonly (infer E)[]
  ? readonly SelectorValue<E>[]
  : T extends object
    ? {
        readonly [P in keyof T as null extends T[P] ? never : P]: SelectorValue<
          T[P]
        >;
      } & {
        readonly [
          P in keyof T as null extends T[P] ? P : never
        ]?: SelectorValue<T[P]>;
      }
    : T;
type Inputs = Readonly<Record<string, ModelFieldReference<unknown>>>;
type InputRecord<M extends Inputs> = {
  readonly [P in keyof M]: M[P] extends ModelFieldReference<infer T>
    ? SelectorValue<T>
    : never;
};
type View = { readonly header: unknown; readonly state: object };
type Root<D extends View> = "header" | `state.${keyof D["state"] & string}`;
type ReadView<
  D extends View,
  R extends readonly Root<D>[],
> = ("header" extends R[number]
  ? { readonly header: SelectorValue<D["header"]> }
  : Record<never, never>) &
  (Extract<R[number], `state.${string}`> extends never
    ? Record<never, never>
    : {
        readonly state: SelectorValue<{
          [
            K in keyof D["state"] as K extends string
              ? `state.${K}` extends R[number]
                ? K
                : never
              : never
          ]: D["state"][K];
        }>;
      });
type Selection<
  K extends Signature,
  V extends DescriptorMap,
  I,
> = I extends IdDescriptor
  ? readonly ({
      readonly id: IdValue<I>;
      readonly key: Tuple<K>;
    } & (keyof V extends never
      ? { readonly value?: never }
      : { readonly value: RecordOf<V> }))[]
  :
      | (keyof V extends never
          ? Tuple<K>
          : { readonly key: Tuple<K>; readonly value: RecordOf<V> })
      | null;
type ComputeOptions<K extends Signature, V extends DescriptorMap, I, T> = {
  readonly key: K;
  readonly revision: number;
  readonly select: (input: T) => NoInfer<Selection<K, V, I>>;
} & (I extends IdDescriptor ? { readonly id: I } : { readonly id?: never });
type Computed<
  K extends Signature,
  V extends DescriptorMap,
  I,
> = ModelIndexSteps<
  Tuple<K>,
  I extends IdDescriptor ? IdValue<I> : undefined,
  RecordOf<V>,
  I extends IdDescriptor ? "item" : "document",
  Record<never, never>,
  Record<never, never>
>;

type IdOf<Many extends boolean> = Many extends true ? IdDescriptor : undefined;
type SelectedInputs<M> = { readonly inputs: M; readonly reads?: never };
type SelectedReads<R> = { readonly reads: R; readonly inputs?: never };
type ReadRoots<D extends View> = readonly [Root<D>, ...Root<D>[]];
export interface ModelIndexCompute<D extends View, Many extends boolean> {
  <
    const K extends Signature,
    const M extends Inputs,
    const I extends IdOf<Many>,
  >(
    options: ComputeOptions<K, Record<never, never>, I, InputRecord<M>> &
      SelectedInputs<M> & { readonly include?: never },
  ): Computed<K, Record<never, never>, I>;
  <
    const K extends Signature,
    const R extends ReadRoots<D>,
    const I extends IdOf<Many>,
  >(
    options: ComputeOptions<K, Record<never, never>, I, ReadView<D, R>> &
      SelectedReads<R> & { readonly include?: never },
  ): Computed<K, Record<never, never>, I>;
  <
    const K extends Signature,
    const M extends Inputs,
    const V extends DescriptorMap,
    const I extends IdOf<Many>,
  >(
    options: ComputeOptions<K, V, I, InputRecord<M>> &
      SelectedInputs<M> & { readonly include: V },
  ): Computed<K, V, I>;
  <
    const K extends Signature,
    const R extends ReadRoots<D>,
    const V extends DescriptorMap,
    const I extends IdOf<Many>,
  >(
    options: ComputeOptions<K, V, I, ReadView<D, R>> &
      SelectedReads<R> & { readonly include: V },
  ): Computed<K, V, I>;
}

type VariantReference<T> = ModelFieldReference<T> & {
  readonly [P in T extends object ? keyof T : never]: Reference<
    T extends object ? (P extends keyof T ? T[P] : never) : never
  >;
};
export interface ModelIndexEach {
  <T extends NonNullable<IndexScalar>>(
    list: ModelListReference<T>,
  ): ModelIndexSteps<
    readonly [T],
    undefined,
    Record<never, never>,
    "set",
    Record<never, never>,
    Record<never, never>
  >;
  <T, const R extends ItemDefinition | ModelIndexToken>(
    list: ModelListReference<T>,
    item: (value: Reference<T>) => R,
  ): ItemResult<R>;
}

export interface ModelIndexPairs {
  <A, B, const R extends ItemDefinition & { id: readonly [IdRef, IdRef] }>(
    left: ModelListReference<A>,
    right: ModelListReference<B>,
    options: { readonly maxPairs: number },
    item: (left: Reference<A>, right: Reference<B>) => R,
  ): ItemResult<R>;
}

export interface ModelIndexPath {
  <T, K extends keyof NonNullable<T> & string>(
    source: ModelFieldReference<T>,
    segment: K,
  ): Reference<NonNullable<T>[K] | Optional<T>>;
}

export interface ModelIndexMatch {
  <T, const K extends ExpressionKey>(
    source: ModelFieldReference<T>,
    arms: Readonly<
      Record<string, (member: VariantReference<NonNullable<T>>) => K | null>
    >,
  ): DirectModelIndexSteps<ExpressionValues<K>>;
}

export interface ModelIndexBuilder<D extends View> {
  <E extends ModelExpression>(
    expression: E,
  ): DirectModelIndexSteps<readonly [ModelExpressionOutput<Value<E>>]>;
  <const E extends ExpressionKey>(
    expressions: E,
  ): DirectModelIndexSteps<ExpressionValues<E>>;
  <const K extends Signature>(declaration: {
    readonly key: K;
    readonly expression:
      | Expected<NoInfer<K>>
      | (K extends readonly [Descriptor] ? Expected<NoInfer<K>>[0] : never);
  }): DirectModelIndexSteps<Tuple<K>>;
  readonly each: ModelIndexEach;
  readonly pairs: ModelIndexPairs;
  readonly compute: ModelIndexCompute<D, false>;
  readonly computeMany: ModelIndexCompute<D, true>;
  readonly path: ModelIndexPath;
  readonly match: ModelIndexMatch;
}

/** The indexes callback parameter for a builder returned by defineDocumentModel. */
export type ModelIndexContextOf<TModel> = TModel extends {
  version(options: infer Options): unknown;
}
  ? Options extends { readonly indexes?: (context: infer Context) => unknown }
    ? Context
    : never
  : never;

export interface ModelIndexContext<G, L, V extends number> {
  readonly doc: Reference<DocumentView<G, L, V>>;
  readonly eb: ModelExpressionBuilder;
  readonly index: ModelIndexBuilder<DocumentView<G, L, V>>;
}
