import {
  baseReducerCapabilities,
  capabilitiesOf,
  derivesByRule,
  isBaseReducerVersion,
  resolveBaseReducerVersion,
  usesRetractionRule,
} from "./base-reducer-protocol.js";
import { isDenied } from "./denied.js";
import {
  appendRows,
  appendWithoutApplying,
  assertReplayIndices,
  hashDocumentStateForScope,
  replayDocument,
  requireStateReducer,
  updateHeaderRevision,
  type PHDocument,
  type PHDocumentHeader,
} from "./documents.js";
import {
  HashMismatchError,
  UnsupportedDocumentModelVersionError,
} from "./errors.js";
import {
  operationOutcome,
  type DocumentOperations,
  type Operation,
} from "./operations.js";
import { PURGE_DOCUMENT } from "./purge.js";
import { scopeDeriver } from "./retraction.js";
import { backfillAuthState } from "./state.js";
import type { PHBaseState } from "./state.js";
import type {
  Reducer,
  ReplayDocumentOptions,
  SignalDispatch,
  UpgradeDocumentAction,
} from "./types.js";
import {
  applyDeleteDocumentAction,
  applyUpgradeDocumentAction,
  computeUpgradeTransitions,
  type UpgradeManifest,
} from "./upgrades.js";

export type VersionedReducers = Record<number, Reducer<PHBaseState>>;

export type VersionedReplayConfig = {
  reducers: VersionedReducers;
  upgradeManifest?: UpgradeManifest<readonly number[]>;
};

function highestReducerVersion(reducers: VersionedReducers): number {
  const keys = Object.keys(reducers).map(Number);
  if (keys.length === 0) {
    throw new Error("VersionedReplayConfig.reducers must not be empty");
  }
  return Math.max(...keys);
}

/**
 * Version-aware document replay. Replays a versioned document through per-version
 * reducers, applying upgrade transitions at segment boundaries.
 *
 * Algorithm (D5):
 *   a. Build spine from operations["document"]. Empty spine or no upgrades → legacy fallback.
 *   b. Collect applied UPGRADE_DOCUMENT ops from the spine.
 *   c. Seed state from the creation upgrade (fromVersion===0). Missing seed with validated
 *      upgrades throws. Otherwise replay state.json with the creation reducer.
 *   d. Identify validated upgrades (fromVersion > 0, version increases). Compute per-scope
 *      boundaries using revision snapshot (preferred) or timestamp fallback.
 *   e. Loop over version segments, replaying each scope's ops through the matching reducer,
 *      then applying the upgrade transition before the next segment.
 *   f. Set header.revision["document"], verify per-scope hashes against state at op-time
 *      (not post-upgrade state) when checkHashes is false, and map timestamps from input.
 *
 * operations must include ALL scopes (document scope is NOT stripped).
 * reuseOperationResultingState is ignored by this function — zip operations never carry
 * resultingState.
 */
export function replayDocumentVersioned<TState extends PHBaseState>(
  initialState: TState,
  operations: DocumentOperations,
  config: VersionedReplayConfig,
  header: PHDocumentHeader,
  dispatch?: SignalDispatch,
  options?: ReplayDocumentOptions,
): PHDocument<TState> {
  const { checkHashes = true, skipIndexValidation } = options || {};

  // A header number this build does not know runs as the passed version, else
  // as the highest this build runs; a header without one throws.
  const known = isBaseReducerVersion(header.protocolVersions?.["base-reducer"]);
  const unknown = resolveBaseReducerVersion(header.protocolVersions);
  const caps =
    known || unknown === undefined
      ? baseReducerCapabilities(header)
      : capabilitiesOf(options?.protocolVersion ?? unknown);

  const spine = (operations["document"] ?? [])
    .slice()
    .sort((a, b) => a.index - b.index);

  const upgrades = spine.filter(
    (op) =>
      op.action.type === "UPGRADE_DOCUMENT" &&
      operationOutcome(op).kind === "applied",
  );

  function requireReducer(version: number): Reducer<TState> {
    if (!Object.hasOwn(config.reducers, version)) {
      throw new UnsupportedDocumentModelVersionError(
        header.documentType,
        version,
        Object.keys(config.reducers)
          .map(Number)
          .sort((a, b) => a - b),
      );
    }
    return config.reducers[version] as unknown as Reducer<TState>;
  }

  const replayStoredState = (version: number): PHDocument<TState> => {
    // document-scope ops are applied by dedicated platform handlers; auth ops replay here
    const replayOps = Object.fromEntries(
      Object.entries(operations).filter(([s]) => s !== "document"),
    ) as DocumentOperations;
    const result = replayDocument(
      initialState,
      replayOps,
      requireReducer(version),
      header,
      dispatch,
      {},
      options,
    );
    return { ...result, operations };
  };

  const seedAction = upgrades.at(0)?.action as
    | UpgradeDocumentAction
    | undefined;
  if (seedAction?.input.fromVersion !== 0) {
    return replayStoredState(highestReducerVersion(config.reducers));
  }

  const seedInput = seedAction.input as {
    initialState?: TState;
    state?: TState;
  };
  const seedState = seedInput.initialState ?? seedInput.state;

  // Older single-version factories wrote 0 on creation. Use the same v1
  // reducer as the registry without changing the stored state or history.
  const startVersion =
    seedAction.input.toVersion === 0 ? 1 : seedAction.input.toVersion;

  const validatedUpgrades = upgrades.filter((op) => {
    const a = op.action as UpgradeDocumentAction;
    return a.input.fromVersion > 0 && a.input.fromVersion < a.input.toVersion;
  });

  if (!seedState) {
    if (validatedUpgrades.length > 0) {
      throw new Error(
        `Cannot reconstruct versioned history: the creation UPGRADE_DOCUMENT operation ` +
          `carries no initialState, but the document has ${validatedUpgrades.length} version-changing ` +
          `upgrade(s) recorded after creation. Pre-migration states cannot be reconstructed without the seeded initialState.`,
      );
    }
    return replayStoredState(startVersion);
  }

  // the base reducer applies auth ops identically in every version segment
  const replayScopes = Object.keys(operations).filter((s) => s !== "document");
  const scopeOps: Record<string, Operation[]> = {};
  for (const s of replayScopes) {
    scopeOps[s] = (operations[s] ?? [])
      .slice()
      .sort((a, b) => a.index - b.index);
  }

  const boundaries: Array<Record<string, number>> = validatedUpgrades.map(
    (upgradeOp) => {
      const upgradeAction = upgradeOp.action as UpgradeDocumentAction;
      const revisionSnapshot = upgradeAction.input.revision;
      const upgradeTimestamp = upgradeOp.timestampUtcMs;

      const boundary: Record<string, number> = {};
      for (const s of replayScopes) {
        const ops = scopeOps[s] ?? [];
        if (revisionSnapshot !== undefined) {
          const rev = revisionSnapshot[s] ?? 0;
          let b = 0;
          for (let j = 0; j < ops.length; j++) {
            if ((ops[j]?.index ?? 0) < rev) {
              b = j + 1;
            }
          }
          boundary[s] = b;
        } else {
          let b = ops.length;
          for (let j = 0; j < ops.length; j++) {
            const opTs = ops[j]?.timestampUtcMs ?? "";
            if (opTs >= upgradeTimestamp) {
              b = j;
              break;
            }
          }
          boundary[s] = b;
        }
      }
      return boundary;
    },
  );

  for (let i = 1; i < boundaries.length; i++) {
    for (const s of replayScopes) {
      const prev = boundaries[i - 1]?.[s] ?? 0;
      const curr = boundaries[i]?.[s] ?? 0;
      if (boundaries[i]) {
        boundaries[i][s] = Math.max(prev, curr);
      }
    }
  }

  const allScopes = new Set([...Object.keys(operations), "global", "local"]);
  const initialOperations: DocumentOperations = {};
  for (const s of allScopes) {
    initialOperations[s] = [];
  }

  const backfilledSeed = backfillAuthState(seedState);
  let document: PHDocument<TState> = {
    header,
    state: backfilledSeed,
    initialState: backfilledSeed,
    operations: initialOperations,
    clipboard: [],
  };

  let currentVersion = startVersion;

  const segmentEndHashPerScope = new Map<string, string>();

  // Base-reducer 3: each scope is derived across the segments.
  const derivers = new Map<string, ReturnType<typeof scopeDeriver>>();
  if (usesRetractionRule(caps)) {
    for (const s of replayScopes) {
      if (!derivesByRule(caps, s)) continue;
      const ops = scopeOps[s] ?? [];
      if (!skipIndexValidation) {
        assertReplayIndices(ops);
      }
      derivers.set(s, scopeDeriver(ops));
    }
  }

  // The loop applies the lifecycle rows itself and hands the reducer the rest,
  // so the reducer can't judge their indices.
  const reducesDocumentRows = spine.some(
    (op) =>
      !isDenied(op) &&
      op.action.type !== "CREATE_DOCUMENT" &&
      op.action.type !== "UPGRADE_DOCUMENT" &&
      op.action.type !== "DELETE_DOCUMENT" &&
      op.action.type !== PURGE_DOCUMENT,
  );
  if (reducesDocumentRows && !skipIndexValidation) {
    assertReplayIndices(spine);
  }

  for (let k = 0; k <= validatedUpgrades.length; k++) {
    const reducer = requireReducer(currentVersion);

    for (const s of replayScopes) {
      const ops = scopeOps[s] ?? [];
      const segStart = k === 0 ? 0 : (boundaries[k - 1]?.[s] ?? 0);
      const segEnd =
        k < validatedUpgrades.length
          ? (boundaries[k]?.[s] ?? ops.length)
          : ops.length;
      const segOps = ops.slice(segStart, segEnd);

      const deriver = derivers.get(s);
      if (deriver) {
        if (segOps.length === 0) continue;
        const stateReducer = requireStateReducer(
          reducer,
          header.documentType,
          currentVersion,
        );
        const reducerFor = () => stateReducer;
        document = updateHeaderRevision(
          appendRows(document, s, segOps),
          s,
          segOps.at(-1)!.timestampUtcMs,
        ) as PHDocument<TState>;
        document = deriver.advance(document, segOps, reducerFor);
        if (!checkHashes) {
          segmentEndHashPerScope.set(s, hashDocumentStateForScope(document, s));
        }
        continue;
      }

      for (const op of segOps) {
        // A denied operation holds its position without contributing state, the
        // same way the reactor's own rebuild treats it. It is still recorded, or
        // the operation after it fails index validation and the timestamp remap
        // below shifts onto the wrong rows.
        if (isDenied(op)) {
          document = updateHeaderRevision(
            appendWithoutApplying(document, op, s),
            s,
            op.timestampUtcMs,
          ) as PHDocument<TState>;
        } else {
          document = reducer(document, op.action, dispatch, {
            ignoreSkipOperations: true,
            checkHashes,
            skipIndexValidation,
            replayOptions: { operation: op },
            protocolVersion: caps.version,
          }) as PHDocument<TState>;
        }
        if (!checkHashes) {
          segmentEndHashPerScope.set(s, hashDocumentStateForScope(document, s));
        }
      }
    }

    const prevUpgradeSpineIdx =
      k === 0 ? -1 : spine.indexOf(validatedUpgrades[k - 1]!);
    const nextUpgradeSpineIdx =
      k < validatedUpgrades.length
        ? spine.indexOf(validatedUpgrades[k]!)
        : spine.length;

    for (let si = prevUpgradeSpineIdx + 1; si < nextUpgradeSpineIdx; si++) {
      const spineOp = spine[si];
      if (!spineOp) continue;
      const spineActionType = spineOp.action.type;
      if (
        spineActionType === "CREATE_DOCUMENT" ||
        spineActionType === "UPGRADE_DOCUMENT"
      ) {
        continue;
      }
      // As above: refused, so it occupies its position and changes nothing.
      if (isDenied(spineOp)) {
        continue;
      }
      if (
        spineActionType === "DELETE_DOCUMENT" ||
        spineActionType === PURGE_DOCUMENT
      ) {
        document = applyDeleteDocumentAction(
          document,
          spineOp.action as Parameters<typeof applyDeleteDocumentAction>[1],
        ) as PHDocument<TState>;
      } else {
        document = reducer(document, spineOp.action, dispatch, {
          ignoreSkipOperations: true,
          checkHashes,
          skipIndexValidation: true,
          replayOptions: { operation: spineOp },
          protocolVersion: caps.version,
        }) as PHDocument<TState>;
      }
    }

    if (k < validatedUpgrades.length) {
      const upgradeOp = validatedUpgrades[k]!;
      const upgradeAction = upgradeOp.action as UpgradeDocumentAction;
      const fromVer = upgradeAction.input.fromVersion;
      const toVer = upgradeAction.input.toVersion;

      const transitions = computeUpgradeTransitions(
        config.upgradeManifest,
        fromVer,
        toVer,
      );

      document = applyUpgradeDocumentAction(
        document,
        upgradeAction,
        transitions,
      ) as PHDocument<TState>;

      currentVersion = toVer;
    }
  }

  const lastSpineOp = spine.at(-1);
  if (
    lastSpineOp !== undefined &&
    (validatedUpgrades.length > 0 || reducesDocumentRows)
  ) {
    document = {
      ...document,
      header: {
        ...document.header,
        revision: {
          ...document.header.revision,
          document: lastSpineOp.index + 1,
        },
      },
    };
  }

  if (!checkHashes) {
    const allReplayedOps = replayScopes.flatMap((s) => scopeOps[s] ?? []);
    for (const scope of Object.keys(document.state)) {
      const capturedHash = segmentEndHashPerScope.get(scope);
      const scopeHash =
        capturedHash !== undefined
          ? capturedHash
          : hashDocumentStateForScope(document, scope);
      for (let i = allReplayedOps.length - 1; i >= 0; i--) {
        const operation = allReplayedOps[i];
        if (!operation || operation.action.scope !== scope) {
          continue;
        }
        if (operation.hash !== scopeHash) {
          throw new HashMismatchError(scope, document, operation);
        } else {
          break;
        }
      }
    }
  }

  const allResultScopes = new Set([
    ...Object.keys(document.operations),
    ...Object.keys(operations),
    "global",
    "local",
  ]);
  allResultScopes.delete("document");
  const resultOperations: DocumentOperations = {};
  for (const s of allResultScopes) {
    const scopeResultOps = document.operations[s] ?? [];
    resultOperations[s] = scopeResultOps.map((op, index) => ({
      ...op,
      timestamp: operations[s]?.[index]?.timestampUtcMs ?? op.timestampUtcMs,
    }));
  }

  const lastModified = header.lastModifiedAtUtcIso
    ? header.lastModifiedAtUtcIso
    : Object.values(resultOperations).reduce((acc, curr) => {
        if (!curr) return acc;
        const last = curr.at(-1);
        if (last && last.timestampUtcMs > acc) {
          return last.timestampUtcMs;
        }
        return acc;
      }, document.header.lastModifiedAtUtcIso);

  return {
    ...document,
    header: {
      ...document.header,
      lastModifiedAtUtcIso: lastModified,
    },
    operations: { ...operations, ...resultOperations },
  } as PHDocument<TState>;
}
