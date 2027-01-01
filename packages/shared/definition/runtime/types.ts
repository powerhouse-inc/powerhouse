import type {
  Actions,
  DocumentModelDefinition,
  DocumentModelModule,
  PHBaseState,
  PHDocument,
  UpgradeManifest,
} from "../../document-model/index.js";
import type { DocumentModelVersionDefinition } from "../model/types.js";
import type { ModelIndexMap } from "../compiler/indexes/model/authoring.js";

/**
 * An ordinary `DocumentModelModule` with typed actions and the
 * stored definition it was compiled to. Hosts use `reducer`, `actions`,
 * `utils`, and `documentModel` as they use a generated module's.
 */
export type MaterializedDocumentModelModule<
  TState extends PHBaseState = PHBaseState,
  TActions extends Actions = Actions,
  TIndexes extends ModelIndexMap = Record<never, never>,
  TVersion extends number = number,
> = Omit<DocumentModelModule<TState>, "actions" | "version" | "indexes"> & {
  readonly version: TVersion;
  readonly indexes: TIndexes;
  readonly actions: TActions;
  readonly definition: DocumentModelDefinition;
};

type ModuleOfVersion<T> =
  T extends DocumentModelVersionDefinition<
    infer V,
    infer TState,
    infer TActions,
    infer TIndexes
  >
    ? MaterializedDocumentModelModule<TState, TActions, TIndexes, V>
    : never;

type VersionNumbered<TMember, TVersion extends number> =
  TMember extends DocumentModelVersionDefinition<infer TNumber, any, any>
    ? TVersion extends TNumber
      ? TMember
      : never
    : never;

/** One module per version, and the family's upgrade manifest. */
export type DocumentModelFamily<
  TVersions extends readonly DocumentModelVersionDefinition[] =
    readonly DocumentModelVersionDefinition[],
> = {
  readonly modules: {
    readonly [K in keyof TVersions]: ModuleOfVersion<TVersions[K]>;
  };
  readonly upgradeManifest: UpgradeManifest<readonly number[]>;
  at<const TVersion extends TVersions[number]["version"]>(
    version: TVersion,
  ): ModuleOfVersion<VersionNumbered<TVersions[number], TVersion>>;
};

/** The global state of a materialized module. */
export type GlobalStateOf<T> =
  T extends MaterializedDocumentModelModule<infer TState, any>
    ? TState extends { global: infer TGlobal }
      ? TGlobal
      : never
    : never;

/** The local state of a materialized module. */
export type LocalStateOf<T> =
  T extends MaterializedDocumentModelModule<infer TState, any>
    ? TState extends { local: infer TLocal }
      ? TLocal
      : never
    : never;

/** The document type of a materialized module. */
export type DocumentOf<T> =
  T extends MaterializedDocumentModelModule<infer TState, any>
    ? PHDocument<TState>
    : never;

/** Any action a materialized module's creators return. */
export type ActionOf<T> =
  T extends MaterializedDocumentModelModule<any, infer TActions>
    ? ReturnType<TActions[keyof TActions]>
    : never;
