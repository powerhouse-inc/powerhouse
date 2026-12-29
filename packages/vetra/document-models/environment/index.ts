/**
 * The Environment document model. Each version is a named export, and
 * `Environment` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { environmentUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { environmentV1 } from "./v1/index.js";
import { environmentV2 } from "./v2/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [environmentV1, environmentV2],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const EnvironmentV1 = family.at(1);
export const EnvironmentV2 = family.at(2);

export const Environment = EnvironmentV2;

export const environmentUpgradeManifest = family.upgradeManifest;

/**
 * The operations of version 2 only Labs writes: its verdicts, what it records
 * while it rolls a version out and writes the git repository, the settings
 * revision, who was refused at the gate, and the previews a pull request's
 * workflow opens and moves. `resumeFollowing` is a builder's: the owner says
 * to try a paused follow again.
 */
const LABS_ONLY_OPERATIONS = [
  "judge",
  "beginRollout",
  "dumpDone",
  "rolloutSucceeded",
  "rolloutFailed",
  "revertSucceeded",
  "revertFailed",
  "setWaitingFor",
  "syncPending",
  "syncSucceeded",
  "syncFailed",
  "setSettingsRevision",
  "addWaiting",
  "createPreview",
  "movePreview",
] as const satisfies readonly (keyof typeof EnvironmentV2.actions)[];

const operationsV2 = EnvironmentV2.definition.specifications
  .filter((specification) => specification.version === 2)
  .flatMap((specification) => specification.modules)
  .flatMap((module) => module.operations);

/** The action type each creator of version 2 makes, by the creator's key. */
const actionTypeOf = new Map(
  operationsV2.map((operation) => [operation.creatorKey, operation.actionType]),
);

/** The action types of version 2 only Labs writes. */
export const LABS_ONLY_ACTION_TYPES: ReadonlySet<string> = new Set(
  LABS_ONLY_OPERATIONS.map((key) => {
    const type = actionTypeOf.get(key);
    if (type === undefined)
      throw new Error(`Environment v2 has no operation ${key}.`);
    return type;
  }),
);

/** Every other action type of version 2: the ones a builder writes. */
export const BUILDER_ACTION_TYPES: ReadonlySet<string> = new Set(
  operationsV2
    .map((operation) => operation.actionType)
    .filter((type) => !LABS_ONLY_ACTION_TYPES.has(type)),
);

export {
  statusOf,
  type EnvironmentState,
  type EnvironmentStatus,
  type EnvironmentV1State,
} from "./status.js";
export * from "./patterns.js";
export { nameProblem } from "./v2/modules/lifecycle.js";
