import type { DocumentModelDefinition } from "../../../../document-model/index.js";
import type {
  IndexField,
  IndexHandle,
  IndexPath,
  IndexRestriction,
} from "../contract.js";
import type { IndexExpression, IndexReference } from "./expressions.js";

export interface ModelModuleSource {
  readonly documentModel: { readonly global: { readonly id: string } };
  readonly version?: number;
  readonly definition?: DocumentModelDefinition;
}

export interface ModelBinding {
  readonly path: IndexPath;
  readonly alias: string;
  readonly optional: readonly number[];
}
export interface ModelList extends ModelBinding {
  readonly nullableItems: boolean;
}
export type SelectorShape =
  | { readonly kind: "scalar"; readonly field: IndexField }
  | { readonly kind: "opaque"; readonly nullable: boolean }
  | {
      readonly kind: "list";
      readonly nullable: boolean;
      readonly item: SelectorShape;
    }
  | {
      readonly kind: "object";
      readonly nullable: boolean;
      readonly name: string;
    };
export type SelectorRecord =
  | { readonly fields: Readonly<Record<string, SelectorShape>> }
  | { readonly variants: readonly string[] };
export type SelectorSignature = {
  readonly bindings: readonly (ModelBinding & {
    readonly shape: SelectorShape;
  })[];
  readonly types: Readonly<Record<string, SelectorRecord>>;
};
export interface ModelIndexSelector {
  readonly id: readonly [string, number, string, "select"];
  readonly revision: number;
  readonly runtime: 1;
  readonly decoder: 1;
  readonly inputs?: Readonly<Record<string, IndexPath>>;
  readonly reads?: readonly string[];
  readonly signature: SelectorSignature;
  readonly programDigest?: string;
}
export interface ModelIndexOptions {
  readonly selectorExecutor?: (request: {
    readonly selector: ModelIndexSelector;
    readonly handle: IndexHandle;
    readonly input: unknown;
    readonly signal?: AbortSignal;
  }) => Promise<unknown>;
  readonly signal?: AbortSignal;
  readonly restrictions?: readonly IndexRestriction[];
  readonly limits?: {
    readonly items?: number;
    readonly rows?: number;
    readonly bytes?: number;
    readonly keyBytes?: number;
  };
}
export type ModelMatch = ModelBinding & {
  readonly arms: Readonly<Record<string, readonly IndexExpression[] | null>>;
};
export interface ModelIndexPlan extends IndexHandle {
  readonly source: "model";
  readonly kind: "ordered";
  readonly documentType: string;
  readonly version: number;
  readonly mode: "item" | "set" | "document";
  readonly each?: readonly ModelList[];
  readonly maxPairs?: number;
  readonly id?: readonly IndexReference[];
  readonly expressions?: readonly IndexExpression[];
  readonly declared?: readonly IndexField[];
  readonly where?: readonly IndexExpression[];
  readonly values?: Readonly<Record<string, IndexExpression>>;
  readonly selector?: ModelIndexSelector;
  readonly match?: ModelMatch;
}
