import type {
  DefinitionDiagnostic,
  SubgraphDefinition,
  SubgraphIndexBindingDefinition,
  SubgraphIndexLimit,
} from "../../document-model/index.js";
import type { IndexHandle, IndexHitOf } from "../compiler/indexes/contract.js";
import type {
  AnyFieldDescriptor,
  AnyTypeDescriptor,
  InputDescriptor,
  InterfaceDescriptor,
  ListDescriptor,
  ObjectDescriptor,
  ObjectFields,
  OutputOf,
  SourceOf,
  UnionDescriptor,
} from "../dsl/types.js";

type IndexScope = {
  readonly drive: string;
  readonly folder?: string;
  readonly sources?: Readonly<
    Record<string, { readonly drive: string; readonly folder?: string }>
  >;
};

type IndexFieldSpec<T> =
  | {
      readonly public: true;
      readonly constant: string | boolean | number;
      readonly index?: never;
      readonly list?: never;
    }
  | {
      readonly index: T & IndexHandle;
      readonly scope?: IndexScope;
      readonly keyNames?: readonly string[];
      readonly audience?: string;
      readonly public?: never;
    };

type IndexOutputSpec<T, TType> =
  | { readonly args?: never; readonly type?: never; readonly list?: never }
  | {
      readonly args: ObjectFields;
      readonly type: TType;
      readonly list: {
        readonly limit: SubgraphIndexLimit;
        readonly map: (
          hit: T extends IndexHandle ? IndexHitOf<T> : never,
        ) => TType extends ListDescriptor
          ? NonNullable<OutputOf<TType>>[number]
          : never;
      };
      readonly arguments?: Readonly<Record<string, string>>;
    };

export type SubgraphIndexBinding = {
  readonly definition: SubgraphIndexBindingDefinition;
  readonly handle?: IndexHandle;
  readonly row?: AnyFieldDescriptor;
};

type MaybePromise<T> = T | Promise<T>;

type NoArgs = Readonly<Record<never, AnyFieldDescriptor>>;

/**
 * What a resolver receives. `subgraph` is the instance the
 * host serves, so a resolver reaches its services and helpers through it.
 */
export type SubgraphResolverCall<TParent, TArgs, TSubgraph, TRequest, TInfo> = {
  readonly parent: TParent;
  readonly args: TArgs;
  readonly request: TRequest;
  readonly info: TInfo;
  readonly subgraph: TSubgraph;
};

/** What a `resolveType` function receives. */
export type SubgraphResolveTypeCall<TValue, TSubgraph, TRequest, TInfo> = {
  readonly value: TValue;
  readonly request: TRequest;
  readonly info: TInfo;
  readonly subgraph: TSubgraph;
};

/**
 * The arguments a resolver receives: the resolved input form,
 * with defaults applied, as a reducer receives an operation input.
 */
export type SubgraphArgsOf<TArgs extends ObjectFields> = SourceOf<
  InputDescriptor<TArgs>
>;

type FieldSpec<TArgs extends ObjectFields, TType extends AnyFieldDescriptor> = {
  readonly args?: TArgs;
  readonly type: TType;
  readonly description?: string;
  readonly deprecated?: string;
};

type Resolver<
  TParent,
  TArgs extends ObjectFields,
  TResult,
  TSubgraph,
  TRequest,
  TInfo,
> = (
  call: SubgraphResolverCall<
    TParent,
    SubgraphArgsOf<TArgs>,
    TSubgraph,
    TRequest,
    TInfo
  >,
) => MaybePromise<TResult>;

/**
 * An entry of a `Subgraph` class: a root field, a computed
 * field, an abstract type's `resolveType`, or a type no field reaches. Only
 * the entry builders create one, and it is frozen.
 */
export type SubgraphEntry<
  TSubgraph = unknown,
  TRequest = unknown,
  TInfo = unknown,
> = {
  readonly kind:
    | "query"
    | "mutation"
    | "subscription"
    | "computed-field"
    | "resolve-type"
    | "type"
    | "root"
    | "entity";
  /** Type-only; it makes an entry accept a narrower subgraph, request and info. */
  readonly __types?: (
    subgraph: TSubgraph,
    request: TRequest,
    info: TInfo,
  ) => void;
};

/**
 * The entry builders, bound to a subgraph, request and info
 * type. A missing `resolve`, `subscribe` or `resolveType` is reported by
 * `compileSubgraph`, not thrown here.
 */
export type SubgraphEntryBuilders<TSubgraph, TRequest, TInfo> = {
  indexQueries<
    const THandles extends Record<string, unknown>,
    const TOutputs extends Record<string, unknown>,
  >(
    container: string,
    spec: {
      readonly typeName: string;
      readonly scope?: IndexScope;
      readonly fields: {
        readonly [K in keyof THandles]: IndexFieldSpec<THandles[K]>;
      } & {
        readonly [K in keyof TOutputs]: IndexOutputSpec<
          THandles[K & string],
          TOutputs[K]
        >;
      };
    },
  ): readonly SubgraphEntry<TSubgraph, TRequest, TInfo>[];

  query<TType extends AnyFieldDescriptor, TArgs extends ObjectFields = NoArgs>(
    name: string,
    spec: FieldSpec<TArgs, TType> & {
      readonly resolve: Resolver<
        undefined,
        TArgs,
        OutputOf<TType>,
        TSubgraph,
        TRequest,
        TInfo
      >;
    },
  ): SubgraphEntry<TSubgraph, TRequest, TInfo>;

  mutation<
    TType extends AnyFieldDescriptor,
    TArgs extends ObjectFields = NoArgs,
  >(
    name: string,
    spec: FieldSpec<TArgs, TType> & {
      readonly resolve: Resolver<
        undefined,
        TArgs,
        OutputOf<TType>,
        TSubgraph,
        TRequest,
        TInfo
      >;
    },
  ): SubgraphEntry<TSubgraph, TRequest, TInfo>;

  /** With `resolve`, each event is mapped to the field's value. */
  subscription<
    TType extends AnyFieldDescriptor,
    TEvent,
    TArgs extends ObjectFields = NoArgs,
  >(
    name: string,
    spec: FieldSpec<TArgs, TType> & {
      readonly subscribe: Resolver<
        undefined,
        TArgs,
        AsyncIterable<TEvent>,
        TSubgraph,
        TRequest,
        TInfo
      >;
      readonly resolve: Resolver<
        TEvent,
        TArgs,
        OutputOf<TType>,
        TSubgraph,
        TRequest,
        TInfo
      >;
    },
  ): SubgraphEntry<TSubgraph, TRequest, TInfo>;
  /** Without `resolve`, each event carries the field's value under its name. */
  subscription<
    TName extends string,
    TType extends AnyFieldDescriptor,
    TArgs extends ObjectFields = NoArgs,
  >(
    name: TName,
    spec: FieldSpec<TArgs, TType> & {
      readonly subscribe: Resolver<
        undefined,
        TArgs,
        AsyncIterable<{ readonly [K in TName]: OutputOf<TType> }>,
        TSubgraph,
        TRequest,
        TInfo
      >;
    },
  ): SubgraphEntry<TSubgraph, TRequest, TInfo>;

  /** A field that `resolve` computes, added to an object type. */
  field<
    TParent extends ObjectDescriptor,
    TType extends AnyFieldDescriptor,
    TArgs extends ObjectFields = NoArgs,
  >(
    parent: TParent,
    name: string,
    spec: FieldSpec<TArgs, TType> & {
      readonly resolve: Resolver<
        OutputOf<TParent>,
        TArgs,
        OutputOf<TType>,
        TSubgraph,
        TRequest,
        TInfo
      >;
    },
  ): SubgraphEntry<TSubgraph, TRequest, TInfo>;

  /** Names the object type of a value of an interface or union. */
  resolveType<TAbstract extends InterfaceDescriptor | UnionDescriptor>(
    type: TAbstract,
    resolveType: (
      call: SubgraphResolveTypeCall<
        OutputOf<TAbstract>,
        TSubgraph,
        TRequest,
        TInfo
      >,
    ) => MaybePromise<string | undefined>,
  ): SubgraphEntry<TSubgraph, TRequest, TInfo>;

  /**
   * Serves a named type, and every type it reaches, that no field reaches:
   * typically an object type that only an interface leads to. It binds no
   * resolver.
   */
  type(type: AnyTypeDescriptor): SubgraphEntry<TSubgraph, TRequest, TInfo>;

  /**
   * Describes a root type, named by the kind of its fields: `"query"`
   * describes `Query`. Some entry of that kind must exist.
   */
  root(
    kind: "query" | "mutation" | "subscription",
    spec: { readonly description: string },
  ): SubgraphEntry<TSubgraph, TRequest, TInfo>;

  /**
   * Makes an object type an Apollo Federation entity with the key `key`, a
   * selection of its fields such as `"id"`, served as `@key(fields: key)`.
   * One entry per key. The host resolves a reference to the representation
   * it receives.
   */
  entity(
    type: ObjectDescriptor,
    spec: { readonly key: string },
  ): SubgraphEntry<TSubgraph, TRequest, TInfo>;
};

type BoundResolver<TSubgraph, TRequest, TInfo> = (
  call: SubgraphResolverCall<unknown, unknown, TSubgraph, TRequest, TInfo>,
) => unknown;

/**
 * @experimental The functions bound to one schema coordinate. A host builds
 * its resolver map from these without calling `getSchema` again.
 */
export type SubgraphBinding<TSubgraph, TRequest, TInfo> =
  | {
      readonly kind: "index";
      readonly typeName: string;
      readonly fieldName: string;
      readonly binding: SubgraphIndexBinding;
    }
  | {
      readonly kind: "query" | "mutation" | "computed-field";
      readonly typeName: string;
      readonly fieldName: string;
      readonly resolve: BoundResolver<TSubgraph, TRequest, TInfo>;
    }
  | {
      readonly kind: "subscription";
      readonly typeName: "Subscription";
      readonly fieldName: string;
      readonly subscribe: BoundResolver<TSubgraph, TRequest, TInfo>;
      readonly resolve?: BoundResolver<TSubgraph, TRequest, TInfo>;
    }
  | {
      readonly kind: "resolve-type";
      readonly typeName: string;
      readonly fieldName: null;
      readonly resolveType: (
        call: SubgraphResolveTypeCall<unknown, TSubgraph, TRequest, TInfo>,
      ) => unknown;
    };

/**
 * @experimental The result of `compileSubgraph`. `definition` is present
 * exactly when `diagnostics` holds no error; `bindings` is then keyed by
 * coordinate (`Type.field`, or the type name for `resolveType`) and is empty
 * otherwise.
 */
export type SubgraphCompilation<TSubgraph, TRequest, TInfo> = {
  readonly definition?: SubgraphDefinition & { readonly schemaKind: "typed" };
  readonly bindings: ReadonlyMap<
    string,
    SubgraphBinding<TSubgraph, TRequest, TInfo>
  >;
  readonly diagnostics: readonly DefinitionDiagnostic[];
};
