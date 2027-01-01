import type {
  Action,
  Actions,
  baseActions,
  PHBaseState,
  SignalDispatch,
} from "../../document-model/index.js";
import type {
  DefinitionExampleDeclaration,
  StateRootDescriptor,
} from "../compiler/compile.js";
import type { DocumentModelActionType } from "../compiler/naming.js";
import type {
  ModelIndexContext,
  ModelIndexHandles,
  ModelIndexMap,
  ModelIndexToken,
} from "../compiler/indexes/model/authoring.js";
import type { RecordingModelId } from "./recording-models.js";
import type {
  ListedErrorClasses,
  OperationErrorEntry,
  UniqueErrorNames,
} from "../dsl/operation-error.js";
import type {
  AnyTypeDescriptor,
  InputDescriptor,
  InputOf,
  ObjectFields,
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
  TId extends string = string,
> = {
  readonly id: TId;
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

type ModelOperationContext<
  TInput extends OperationInput | undefined,
  TErrors extends readonly OperationErrorEntry[],
  TKey extends string,
  TScope extends "global" | "local",
> = {
  readonly errors: ListedErrorClasses<TErrors>;
  /** The action being reduced; its input is the same object as `reduce`'s input. */
  readonly action: Action & {
    readonly type: DocumentModelActionType<TKey>;
    readonly input: Mutable<OperationInputValue<TInput>>;
    readonly scope: TScope;
  };
  readonly dispatch: SignalDispatch | undefined;
};

/** What an operation takes as `input`: a `ph.input`, or its fields as a shortcut. */
type OperationInput = InputDescriptor | ObjectFields;

declare const anyInputBrand: unique symbol;

/**
 * Keeps a valid `input` valid when TypeScript can't infer it because another
 * option is wrong, so that the error names that option. The brand stops
 * inference from taking a declared input for this type.
 */
type AnyInput = OperationInput & { readonly [anyInputBrand]?: never };

/** The input of an operation that declares none. */
type NoInput = Readonly<{}>;

/** Whether an operation left `input` out. An input typed `any` was declared. */
type LeavesInputOut<TInput> = 0 extends 1 & TInput
  ? false
  : [TInput] extends [undefined]
    ? true
    : false;

/** What `reduce` and the action carry for an operation's `input`. */
type OperationInputValue<TInput extends OperationInput | undefined> =
  LeavesInputOut<TInput> extends true
    ? NoInput
    : TInput extends OperationInput
      ? InputOf<OperationInputDescriptor<TInput>>
      : never;

/** The `ph.input` an operation's `input` stands for. */
type OperationInputDescriptor<TInput extends OperationInput> =
  TInput extends InputDescriptor
    ? TInput
    : TInput extends ObjectFields
      ? InputDescriptor<TInput>
      : never;

type ModelOperationConfig<
  TState,
  TInput extends OperationInput | undefined,
  TErrors extends readonly OperationErrorEntry[],
  TKey extends string,
  TScope extends "global" | "local",
> = {
  readonly description?: string;
  /** A `ph.input`, or its fields alone as a shortcut. */
  readonly input?: TInput | AnyInput;
  readonly errors?: TErrors & UniqueErrorNames<TErrors>;
  readonly examples?: readonly DefinitionExampleDeclaration[];
  readonly template?: string | null;
  readonly reducerTemplate?: string | null;
  readonly reduce: (
    state: Mutable<TState>,
    input: Mutable<OperationInputValue<TInput>>,
    context: ModelOperationContext<TInput, TErrors, TKey, TScope>,
  ) => void;
};

// Tokens are opaque: carrying the configuration and callback types in every
// token would repeat them in each consumer's emitted declarations.
declare const operationTokenBrand: unique symbol;

/** An operation declared by a scope builder. */
export interface ModelOperationToken<
  TInput extends OperationInput | undefined = OperationInput | undefined,
  TScope extends "global" | "local" | "document" =
    | "global"
    | "local"
    | "document",
> {
  readonly kind: "powerhouse.document-model-operation";
  readonly [operationTokenBrand]?: {
    readonly input: TInput;
    readonly scope: TScope;
  };
}

declare const operationKeyBrand: unique symbol;

/** A token that also knows the key of the map it is returned in. */
export interface KeyedOperationToken<TKey extends string> {
  readonly kind: ModelOperationToken["kind"];
  readonly [operationKeyBrand]?: TKey;
}

/**
 * What `global` and `local` return. Outside a returned map the key is `any`,
 * and the plain token lets a declaration file name the type of an exported
 * helper.
 */
type BuiltOperation<
  TInput extends OperationInput | undefined,
  TScope extends "global" | "local",
  TKey extends string,
> = string extends TKey
  ? ModelOperationToken<TInput, TScope>
  : ModelOperationToken<TInput, TScope> & KeyedOperationToken<TKey>;

/** The map without its keys, so that declaration files never name them. */
type PlainTokens<TOperations> = {
  readonly [K in keyof TOperations]: NonNullable<
    TOperations[K]
  > extends ModelOperationToken<infer TInput, infer TScope>
    ? ModelOperationToken<TInput, TScope>
    : never;
};

/**
 * TypeScript's `NoInfer`, which a declaration file would name for every
 * operation. Without it, a type expected around an operation that leaves
 * `input` out, such as `satisfies Record<string, ModelOperationToken>`, would
 * choose its input.
 */
type NotInferred<T> = [T][T extends unknown ? 0 : never];

export interface ModelOperationBuilder<
  TState,
  TScope extends "global" | "local",
> {
  <
    const TInput extends OperationInput | undefined = undefined,
    const TErrors extends readonly OperationErrorEntry[] = readonly [],
    TKey extends string = any,
  >(
    config: ModelOperationConfig<TState, TInput, TErrors, TKey, TScope>,
  ): BuiltOperation<NotInferred<TInput>, TScope, TKey>;
}

type RecordOperationConfig<TInput extends OperationInput | undefined> = {
  readonly description?: string;
  /** A `ph.input`, or its fields alone as a shortcut. */
  readonly input?: TInput;
  readonly examples?: readonly DefinitionExampleDeclaration[];
  readonly template?: string | null;
  readonly reduce?: never;
};

export interface RecordOperationBuilder {
  <const TInput extends OperationInput | undefined = undefined>(
    config: RecordOperationConfig<TInput>,
  ): ModelOperationToken<NotInferred<TInput>, "document">;
}

type DeclaredInput<T> =
  T extends ModelOperationToken<infer TInput, any> ? TInput : never;
type InputOfOperation<T> = OperationInputValue<DeclaredInput<T>>;
type ScopeOfOperation<T> =
  T extends ModelOperationToken<any, infer TScope> ? TScope : never;

type ActionForOperation<T, TType extends string = string> = Action & {
  readonly type: TType;
  readonly input: InputOfOperation<T>;
  readonly scope: ScopeOfOperation<T>;
};

/** The keys of every member of a union; `keyof` gives only the shared ones. */
type KeysOfEach<T> = T extends unknown ? keyof T : never;

// `[input?: undefined]` makes a creator passed as an event handler or a `map`
// callback a type error; its argument would otherwise be recorded unseen.
type CreatorParameters<T> =
  LeavesInputOut<DeclaredInput<T>> extends true
    ? [input?: undefined]
    : unknown extends InputOfOperation<T>
      ? [input?: unknown]
      : string extends KeysOfEach<InputOfOperation<T>>
        ? [input: InputOfOperation<T>]
        : KeysOfEach<InputOfOperation<T>> extends never
          ? [input?: Record<string, never>]
          : undefined extends DeclaredInput<T>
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
  TIndexes extends ModelIndexMap = Record<never, never>,
> {
  readonly kind: "powerhouse.document-model-version";
  readonly version: TVersion;
  readonly documentType: string;
  readonly [versionTokenBrand]?: {
    readonly state: TState;
    readonly actions: TActions;
    readonly indexes: TIndexes;
  };
}

/** The context `defineDocumentModel` returns. */
export interface DocumentModelContext<
  TGlobal extends StateRootDescriptor,
  TLocal extends StateRootDescriptor | null,
  TVersion extends number,
> extends ModelContext<TGlobal, TLocal, TVersion, unknown> {}

/** The context of a platform model that also records document operations. */
export interface RecordingModelContext<
  TGlobal extends StateRootDescriptor,
  TLocal extends StateRootDescriptor | null,
  TVersion extends number,
> extends ModelContext<
  TGlobal,
  TLocal,
  TVersion,
  { readonly document: RecordOperationBuilder }
> {}

export type ContextFor<
  TId extends string,
  TGlobal extends StateRootDescriptor,
  TLocal extends StateRootDescriptor | null,
  TVersion extends number,
> = TId extends RecordingModelId
  ? RecordingModelContext<TGlobal, TLocal, TVersion>
  : DocumentModelContext<TGlobal, TLocal, TVersion>;

interface ModelContext<
  TGlobal extends StateRootDescriptor,
  TLocal extends StateRootDescriptor | null,
  TVersion extends number,
  TExtraBuilders,
> {
  module<
    const TKey extends string,
    // Only the `kind`: a token here would be a candidate for each operation's
    // own types.
    const TOperations extends Readonly<
      Record<string, Pick<ModelOperationToken, "kind">>
    >,
  >(
    key: TKey,
    config: {
      readonly description?: string;
      readonly operations: (
        builders: {
          readonly global: ModelOperationBuilder<
            Mutable<SourceOf<TGlobal>>,
            "global"
          >;
          readonly local: ModelOperationBuilder<
            LocalStateOfDescriptor<TLocal>,
            "local"
          >;
        } & TExtraBuilders,
      ) => TOperations & {
        readonly [K in keyof TOperations]: KeyedOperationToken<K & string>;
      };
    },
  ): ModelModuleToken<
    ModelState<TGlobal, TLocal>,
    ActionsForOperationTokens<PlainTokens<TOperations>>,
    TKey
  >;

  version<
    const TModules extends readonly ModelModuleToken<
      ModelState<TGlobal, TLocal>,
      Actions
    >[],
    const TIndexes extends Readonly<Record<string, ModelIndexToken>> = Record<
      never,
      never
    >,
  >(config: {
    readonly modules: TModules;
    readonly indexes?: (
      context: ModelIndexContext<
        SourceOf<TGlobal>,
        TLocal extends StateRootDescriptor ? SourceOf<TLocal> : null,
        TVersion
      >,
    ) => TIndexes;
  }): DocumentModelVersionDefinition<
    TVersion,
    ModelState<TGlobal, TLocal>,
    ActionsOfModules<TModules>,
    ModelIndexHandles<TIndexes, TVersion>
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
