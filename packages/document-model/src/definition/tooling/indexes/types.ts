import type {
  IndexAccess,
  IndexReadSignature,
  IndexDependency,
  IndexField,
  IndexHandle,
  IndexId,
  IndexKeyField,
  IndexParameter,
  IndexRestriction,
  IndexSelectorProgram,
  IndexSelectorRevision,
  ModelIndexPlan,
  ModelIndexSelector,
  PackagePlan,
} from "@powerhousedao/shared/definition/internal";
import type {
  DefinitionCheckReport,
  DefinitionDiagnostic,
  DefinitionPath,
  DefinitionSource,
  Sha256Digest,
  SubgraphDefinition,
  SubgraphIndexBindingDefinition,
} from "@powerhousedao/shared/document-model";
import type { IndexSourceEvidence } from "./contract.js";

export type IndexCoverage = {
  readonly documentType: string;
  readonly coveredVersions: readonly number[];
} & (
  | { readonly inventory: "unknown"; readonly uncoveredVersions?: never }
  | {
      readonly inventory?: never;
      readonly uncoveredVersions: readonly number[];
    }
);

export type IndexHandleLocation = {
  readonly specifier: string;
  readonly exportPath: readonly string[];
};

export type IndexOperator = {
  readonly name: string;
  readonly version: number;
  readonly timeZoneDatabase?: string;
};

export type IndexTrace = {
  readonly strategy: "model" | PackagePlan["execution"];
  readonly scope: IndexHandle["scope"];
  readonly access: IndexAccess;
  readonly pushdownRequirements: readonly string[];
  readonly fields: readonly {
    readonly target: DefinitionPath;
    readonly via: readonly (IndexOperator & {
      readonly argument: number;
      readonly role?: "when" | "then" | "else";
    })[];
    readonly alias?: string;
    readonly path?: DefinitionPath;
    readonly binding?: string;
    readonly literal?: true;
    readonly codec?: string;
  }[];
  readonly selectors: readonly (Omit<ModelIndexSelector, "signature"> & {
    readonly alias: string;
  })[];
  readonly parameters: readonly {
    readonly name: string;
    readonly position: number;
    readonly field: IndexParameter;
  }[];
};

export type IndexSignature = IndexReadSignature;

export type IndexManifestPlan = {
  readonly id: IndexId;
  readonly declaration: DefinitionSource;
  readonly handle: IndexHandleLocation;
  readonly plan: ModelIndexPlan | PackagePlan;
  readonly signature: IndexSignature;
  readonly coverage: readonly IndexCoverage[];
  readonly requiredCapabilities: readonly string[];
  readonly operators: readonly IndexOperator[];
  readonly latestAliases?: readonly string[];
};

export type IndexExample = Readonly<Record<string, unknown>>;
export type IndexInspection = Omit<IndexManifestPlan, "plan"> & {
  readonly name: string;
  readonly planDigest: string;
  readonly kind: IndexHandle["kind"];
  readonly scope: IndexHandle["scope"];
  readonly hit: {
    readonly kind: IndexHandle["mode"];
    readonly itemId?: string | readonly string[];
    readonly arms?: IndexHandle["arms"];
  };
  readonly key: readonly IndexKeyField[];
  readonly include: Readonly<Record<string, IndexField>>;
  readonly sources: readonly IndexDependency[];
  readonly access: IndexAccess;
  readonly parameters: Readonly<Record<string, IndexParameter>>;
  readonly limits: Readonly<Record<string, number>>;
  readonly defaults: {
    readonly consistency: "eventual" | "complete";
    readonly failOnProjectionError: boolean;
  };
  readonly example: IndexExample;
  readonly derivation: Readonly<Record<string, unknown>>;
  readonly trace?: IndexTrace;
};

export type IndexBinding = Extract<
  SubgraphIndexBindingDefinition,
  { role: "data" }
>;
export type IndexPublication = {
  readonly subgraph: string;
  readonly coordinate: string;
  readonly signature: Sha256Digest;
  readonly target: IndexId;
  readonly binding: IndexBinding;
  readonly wireNames: readonly string[];
  readonly positions: readonly number[];
  readonly codecs: readonly string[];
  readonly defaults: Readonly<Record<string, unknown>>;
  readonly example: IndexExample;
};

export type IndexSubgraph = {
  readonly name: string;
  readonly source: DefinitionSource;
  readonly definition: Extract<SubgraphDefinition, { schemaKind: "typed" }>;
};

export type IndexManifest = {
  readonly kind: "powerhouse.index-manifest";
  readonly formatVersion: 1;
  readonly packageName: string;
  readonly packageVersion?: string;
  readonly releaseLine: string;
  readonly catalogDigest: Sha256Digest;
  readonly plans: readonly IndexManifestPlan[];
  readonly restrictions: readonly IndexRestriction[];
  readonly exportsRestrictions: boolean;
  readonly publications: readonly IndexPublication[];
  readonly selectors: readonly IndexSelectorProgram[];
  readonly sourceEvidence: IndexSourceEvidence;
};

export const changeKinds = [
  "unverified",
  "removed",
  "breaking",
  "added",
  "rebuild",
  "rebind",
  "unchanged",
] as const;
export const changeCauses = [
  "inventory",
  "source",
  "coverage",
  "selector",
  "operator",
  "codec",
  "dependency",
  "storage",
  "policy",
  "publication",
  "signature",
] as const;
export const changeActions = [
  "verifyBaseline",
  "backfill",
  "rebuild",
  "rebind",
  "migrateConsumers",
  "drain",
  "retire",
] as const;

export type IndexChange = {
  readonly id: IndexId;
  readonly publication?: readonly [subgraph: string, coordinate: string];
  readonly beforeDigest?: string | null;
  readonly afterDigest?: string | null;
  readonly change: (typeof changeKinds)[number];
  readonly causes: readonly (typeof changeCauses)[number][];
  readonly dependents: readonly IndexId[];
  readonly actions: readonly (typeof changeActions)[number][];
};

export type IndexAbsence = {
  readonly kind: "powerhouse.index-baseline";
  readonly formatVersion: 1;
  readonly packageName: string;
  readonly releaseLine: string;
  readonly state: "absent";
  readonly evidenceRef: string;
};

export type IndexHistoryEntry = {
  readonly packageName: string;
  readonly releaseLine: string;
  readonly registration?:
    | { readonly kind: "initial"; readonly evidenceRef: string }
    | {
        readonly kind: "pre-index";
        readonly evidenceRef: string;
        readonly operations: readonly string[];
      };
  readonly accepted: readonly IndexManifest[];
  readonly migrations?: readonly {
    readonly from: Sha256Digest;
    readonly to: Sha256Digest;
    readonly evidenceRef: string;
  }[];
};

export type IndexReleaseHistory = {
  readonly kind: "powerhouse.index-release-history";
  readonly formatVersion: 1;
  readonly packages: readonly IndexHistoryEntry[];
};

export type IndexComparison = {
  readonly baseline?: IndexManifest | IndexAbsence;
  readonly baselineDigest?: Sha256Digest;
  readonly revisions: readonly IndexSelectorRevision[];
  readonly changes: readonly IndexChange[];
  readonly diagnostics: readonly DefinitionDiagnostic[];
};

export type IndexReview = {
  readonly profile: "edit" | "release";
  readonly manifest?: IndexManifest;
  readonly baselineDigest?: Sha256Digest;
  readonly requirements?: DefinitionCheckReport["indexRequirements"];
  readonly changes: readonly IndexChange[];
  readonly diagnostics: readonly DefinitionDiagnostic[];
};
