import type {
  Action,
  Actions,
  baseActions,
  PHBaseState,
  SignalDispatch,
} from "@powerhousedao/shared/document-model";
import type {
  DefinitionExampleDeclaration,
  StateRootDescriptor,
} from "../compiler/compile.js";
import type { DocumentModelActionType } from "../compiler/naming.js";
import type { RecordErrorDeclaration } from "../compiler/record-form-errors.js";
import type {
  ListedErrorClasses,
  OperationErrorEntry,
  UniqueErrorNames,
} from "../dsl/operation-error.js";
import type {
  AnyTypeDescriptor,
  InputDescriptor,
  InputOf,
  SourceOf,
} from "../dsl/types.js";

type Mutable<T> = T extends readonly (infer TItem)[]
  ? Mutable<TItem>[]
  : T extends object
    ? { -readonly [K in keyof T]: Mutable<T[K]> }
    : T;

type StateScopeDeclaration<TSchema extends StateRootDescriptor> = {
  readonly schema: TSchema;
  readonly initialValue: SourceOf<TSchema>;
  readonly examples?: readonly DefinitionExampleDeclaration[];
};

type EmptyLocalScopeDeclaration = {
  readonly schema: null;
  readonly initialValue: Readonly<Record<string, never>>;
  readonly examples?: readonly DefinitionExampleDeclaration[];
};

type LocalScopeDeclaration<TLocal extends StateRootDescriptor | null> =
  TLocal extends StateRootDescriptor
    ? StateScopeDeclaration<TLocal>
    : EmptyLocalScopeDeclaration;

type LocalScopeEntry<TLocal extends StateRootDescriptor | null> = [
  TLocal,
] extends [null]
  ? { readonly local?: EmptyLocalScopeDeclaration }
  : { readonly local: LocalScopeDeclaration<TLocal> };

/**
 * A model without local state can omit `scopes.local`, which
 * means `local: { schema: null, initialValue: {} }`.
 */
export type DocumentModelConfig<
  TGlobal extends StateRootDescriptor,
  TLocal extends StateRootDescriptor | null,
  TVersion extends number,
> = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly extension: string;
  readonly version: TVersion;
  readonly author: {
    readonly name: string;
    readonly website?: string | null;
  };
  readonly changeLog?: readonly string[];
  readonly scopes: {
    readonly auxiliaryTypes?: readonly AnyTypeDescriptor[];
    readonly global: StateScopeDeclaration<TGlobal>;
  } & LocalScopeEntry<TLocal>;
};

type LocalStateOfDescriptor<TLocal extends StateRootDescriptor | null> =
  TLocal extends StateRootDescriptor
    ? Mutable<SourceOf<TLocal>>
    : Record<string, never>;

/** The document state a model's descriptors describe. */
export type ModelState<
  TGlobal extends StateRootDescriptor,
  TLocal extends StateRootDescriptor | null,
> = PHBaseState & {
  global: Mutable<SourceOf<TGlobal>>;
  local: LocalStateOfDescriptor<TLocal>;
};

type ErrorDeclarations = Readonly<Record<string, RecordErrorDeclaration>>;

/** An operation's `errors`: a list of `ph.error` classes, or the record form. */
type OperationErrors = readonly OperationErrorEntry[] | ErrorDeclarations;

type RecordErrorCodeOf<TKey extends string, TError> = TError extends {
  readonly code: infer TCode extends string;
}
  ? TCode extends ""
    ? TError extends { readonly name: string }
      ? string
      : TKey
    : TCode
  : TKey;

type RecordErrorClasses<TErrors extends ErrorDeclarations> = {
  readonly [K in keyof TErrors & string]: new (
    message?: string,
  ) => Error & { readonly errorCode: RecordErrorCodeOf<K, TErrors[K]> };
};

type OperationErrorClasses<TErrors extends OperationErrors> =
  TErrors extends readonly unknown[]
    ? ListedErrorClasses<TErrors>
    : TErrors extends ErrorDeclarations
      ? RecordErrorClasses<TErrors>
      : never;

type ModelOperationContext<
  TInput extends InputDescriptor,
  TErrors extends OperationErrors,
> = {
  readonly errors: OperationErrorClasses<TErrors>;
  /** The action being reduced; its input is the same object as `reduce`'s input. */
  readonly action: Action & { readonly input: Mutable<InputOf<TInput>> };
  readonly dispatch: SignalDispatch | undefined;
};

type ModelOperationConfig<
  TState,
  TInput extends InputDescriptor,
  TErrors extends OperationErrors,
> = {
  readonly description?: string;
  readonly input: TInput;
  readonly errors?: TErrors &
    (TErrors extends readonly unknown[] ? UniqueErrorNames<TErrors> : unknown);
  readonly examples?: readonly DefinitionExampleDeclaration[];
  readonly template?: string | null;
  readonly reducerTemplate?: string | null;
  readonly reduce: (
    state: Mutable<TState>,
    input: Mutable<InputOf<TInput>>,
    context: ModelOperationContext<TInput, TErrors>,
  ) => void;
};

// Tokens are opaque: carrying the configuration and callback types in every
// token would repeat them in each consumer's emitted declarations.
declare const operationTokenBrand: unique symbol;

/** An operation declared by a scope builder. */
export interface ModelOperationToken<
  TInput extends InputDescriptor = InputDescriptor,
  TScope extends "global" | "local" = "global" | "local",
> {
  readonly kind: "powerhouse.document-model-operation";
  readonly [operationTokenBrand]?: {
    readonly input: TInput;
    readonly scope: TScope;
  };
}

export interface ModelOperationBuilder<
  TState,
  TScope extends "global" | "local",
> {
  <
    const TInput extends InputDescriptor,
    const TErrors extends OperationErrors = Record<never, never>,
  >(
    config: ModelOperationConfig<TState, TInput, TErrors>,
  ): ModelOperationToken<TInput, TScope>;
}

type InputOfOperation<T> =
  T extends ModelOperationToken<infer TInput, any> ? InputOf<TInput> : never;
type ScopeOfOperation<T> =
  T extends ModelOperationToken<any, infer TScope> ? TScope : never;

type ActionForOperation<T, TType extends string = string> = Action & {
  readonly type: TType;
  readonly input: InputOfOperation<T>;
  readonly scope: ScopeOfOperation<T>;
};

type CreatorParameters<T> = keyof InputOfOperation<T> extends never
  ? [input?: InputOfOperation<T>]
  : [input: InputOfOperation<T>];

export type ActionsForOperationTokens<
  TOperations extends Readonly<Record<string, ModelOperationToken>>,
> = {
  readonly [K in keyof TOperations]: (
    ...args: CreatorParameters<TOperations[K]>
  ) => ActionForOperation<TOperations[K], DocumentModelActionType<K & string>>;
};

declare const moduleTokenBrand: unique symbol;

/** A module declared by `context.module`. */
export interface ModelModuleToken<
  TState extends PHBaseState = PHBaseState,
  TActions extends Actions = Actions,
  TKey extends string = string,
> {
  readonly kind: "powerhouse.document-model-module";
  readonly [moduleTokenBrand]?: {
    readonly state: TState;
    readonly actions: TActions;
    readonly key: TKey;
  };
}

type UnionToIntersection<T> = (
  T extends unknown ? (value: T) => void : never
) extends (value: infer TIntersection) => void
  ? TIntersection
  : never;

type ModelActionsOf<TModules extends readonly ModelModuleToken[]> =
  UnionToIntersection<
    TModules[number] extends ModelModuleToken<any, infer TActions, any>
      ? TActions
      : never
  >;

type ActionsOfModules<
  TModules extends readonly ModelModuleToken[],
  TModelActions = ModelActionsOf<TModules>,
> = TModelActions & Omit<typeof baseActions, keyof TModelActions>;

declare const versionTokenBrand: unique symbol;

/**
 * A compiled model version. `materialize` turns it into a
 * document model module; `defineDocumentModelFamily` composes several.
 */
export interface DocumentModelVersionDefinition<
  TVersion extends number = number,
  TState extends PHBaseState = PHBaseState,
  TActions extends Actions = Actions,
> {
  readonly kind: "powerhouse.document-model-version";
  readonly version: TVersion;
  readonly documentType: string;
  readonly [versionTokenBrand]?: {
    readonly state: TState;
    readonly actions: TActions;
  };
}

type DocumentModelVersionConfig<TModules extends readonly ModelModuleToken[]> =
  {
    readonly modules: TModules;
  };

/** The context `defineDocumentModel` returns. */
export interface DocumentModelContext<
  TGlobal extends StateRootDescriptor,
  TLocal extends StateRootDescriptor | null,
  TVersion extends number,
> {
  module<
    const TKey extends string,
    const TOperations extends Readonly<Record<string, ModelOperationToken>>,
  >(
    key: TKey,
    config: {
      readonly description?: string;
      readonly operations: (builders: {
        readonly global: ModelOperationBuilder<
          Mutable<SourceOf<TGlobal>>,
          "global"
        >;
        readonly local: ModelOperationBuilder<
          LocalStateOfDescriptor<TLocal>,
          "local"
        >;
      }) => TOperations;
    },
  ): ModelModuleToken<
    ModelState<TGlobal, TLocal>,
    ActionsForOperationTokens<TOperations>,
    TKey
  >;

  version<
    const TModules extends readonly ModelModuleToken<
      ModelState<TGlobal, TLocal>,
      Actions
    >[],
  >(
    config: DocumentModelVersionConfig<TModules>,
  ): DocumentModelVersionDefinition<
    TVersion,
    ModelState<TGlobal, TLocal>,
    ActionsOfModules<TModules>
  >;
}

declare const familyTokenBrand: unique symbol;

/**
 * The checked versions of one document type and their upgrade
 * manifest. `materialize` turns it into one module per version.
 */
export interface DocumentModelFamilyDefinition<
  TVersions extends readonly DocumentModelVersionDefinition[] =
    readonly DocumentModelVersionDefinition[],
> {
  readonly kind: "powerhouse.document-model-family";
  readonly documentType: string;
  readonly [familyTokenBrand]?: {
    readonly versions: TVersions;
  };
}
