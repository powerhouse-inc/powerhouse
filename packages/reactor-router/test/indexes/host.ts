import type {
  ConsistencyToken,
  IndexCatalogEntry,
  IndexPartitionInput,
  IndexReadAccess,
} from "@powerhousedao/reactor";
import { supportsModelIndexes } from "@powerhousedao/reactor";
import {
  defaultIndexLimits,
  indexId,
  indexReadSignature,
  IndexQueryError,
  matchesIndexQuery,
  normalizeIndexQuery,
  type IndexHandle,
} from "document-model";
import {
  RoutingReactorClient,
  type IndexDelegation,
  type RoutedIndexCaller,
  type RoutedIndexChange,
  type RoutedIndexOwner,
  type RoutingIndexOptions,
} from "../../src/index.js";
import { FakeBackend } from "../stubs.js";
import { byLabel, owners } from "./plans.js";

export function entryOf(handle: IndexHandle): IndexCatalogEntry {
  const { kind } = handle;
  const complete = Boolean(
    handle.requiresComplete ||
    handle.requiresStrict ||
    handle.mode === "group" ||
    handle.kind !== "ordered",
  );
  return {
    id: indexId(handle),
    signature: indexReadSignature(handle),
    externalProcessing: [],
    limits: defaultIndexLimits,
    defaults: {
      branch: "main",
      limit: 25,
      consistency: complete ? "complete" : "eventual",
      failOnProjectionError: complete,
    },
    modes: {
      consistency: complete ? ["complete"] : ["eventual", "complete"],
      snapshot: true,
      subscribe: true,
      kinds: [kind],
      isolatedSelectors: true,
    },
  };
}

export function label(
  documentId: string,
  key = documentId,
  amount = 0,
): IndexPartitionInput {
  return {
    documentId,
    dependency: byLabel.dependencies[0],
    hit: { documentId, branch: "main", key: [key], value: { amount } },
  };
}

type Observer = (change?: RoutedIndexChange) => void;
type RetentionObserver = (
  change: Exclude<RoutedIndexChange, { kind: "unavailable" }>,
) => void;

export class TestIndexHost {
  readonly backend: FakeBackend;
  readonly listeners = new Set<() => void>();
  readonly retention = new Set<RetentionObserver>();
  readonly requests: IndexDelegation[] = [];
  readonly denied = new Set<string>();
  readonly tokens: string[][] = [];
  readonly checks: string[][] = [];
  entry: IndexCatalogEntry;
  inputs: IndexPartitionInput[] = [];
  retainedBytes: number | undefined = 0;
  internalBytes?: number;
  retainedDocuments?: readonly string[];
  retainedAuthority?: readonly string[];
  watchRetention = true;
  generation = "G1";
  admitted = true;
  session = true;
  available = true;
  current = true;
  container: "allow" | "deny" | "unknown" = "allow";
  approval: string | false = false;
  beforeRead?: (signal: AbortSignal) => Promise<void>;
  validate?: (
    mode: "live" | "snapshot",
    proofs: readonly ConsistencyToken[],
  ) => boolean;
  constructor(
    readonly name: string,
    readonly handle: IndexHandle,
  ) {
    this.entry = entryOf(handle);
    this.backend = new FakeBackend(name);
    this.backend.health = "up";
  }

  notify() {
    for (const notify of this.listeners) notify();
  }
}

function owner(host: TestIndexHost): RoutedIndexOwner {
  return {
    tenant: "billing",
    providerApproval: () => host.approval,
    authorizeTransfer(request) {
      host.requests.push(request);
      if (!host.available) throw new Error("private origin and raw key");
      if (!host.session) return false;
      const access: IndexReadAccess = {
        binding: request.binding,
        subject: request.subject,
        admit: () => host.admitted,
        audience: () => true,
        authorize: (id) => !host.denied.has(id),
      };
      return access;
    },
    bind(request, access, signal) {
      return {
        async inspectIndexes() {
          const admitted = await access.admit(
            host.handle,
            indexId(host.handle),
          );
          return {
            kind: "powerhouse.index-catalog",
            formatVersion: 1,
            entries: admitted ? [host.entry] : [],
          };
        },
        open(handle, options) {
          const query = normalizeIndexQuery(handle, options);
          if (host.container === "unknown")
            throw new IndexQueryError("INDEX_UNAVAILABLE");
          if (host.container === "deny")
            throw new IndexQueryError("INDEX_DENIED");
          return Promise.resolve({
            tenant: request.tenant,
            generation: host.generation,
            watchRetention: host.watchRetention
              ? (notify) => {
                  host.retention.add(notify);
                  return () => host.retention.delete(notify);
                }
              : undefined,
            watch(notify) {
              host.listeners.add(notify);
              return () => host.listeners.delete(notify);
            },
            async read(proofs, owns) {
              host.tokens.push(proofs.map((token) => token.indexBarrier!));
              await host.beforeRead?.(signal);
              const inputs: IndexPartitionInput[] = [];
              for (const input of host.inputs) {
                if (
                  !(await access.authorize(
                    input.documentId,
                    query.branch,
                    input.dependency,
                    () => Promise.resolve([]),
                  ))
                )
                  continue;
                if (!owns(input.documentId, input.dependency)) continue;
                if (input.hit && !matchesIndexQuery(handle, input.hit, query))
                  continue;
                inputs.push(input);
              }
              return {
                inputs,
                retainedBytes: host.retainedBytes,
                internalBytes: host.internalBytes,
                retainedDocuments: host.retainedDocuments,
                retainedAuthority: host.retainedAuthority,
                revalidate(mode, proofs) {
                  host.checks.push(proofs.map((token) => token.indexBarrier!));
                  return Promise.resolve(
                    host.validate?.(mode, proofs) ?? host.current,
                  );
                },
              };
            },
          });
        },
      };
    },
  };
}

export function route(
  handle: IndexHandle = byLabel,
  overrides: Partial<RoutingIndexOptions> = {},
) {
  const east = new TestIndexHost("east", handle);
  const west = new TestIndexHost("west", handle);
  const listeners = new Set<Observer>();
  const hidden = new Set<string>();
  const state = {
    epoch: 1,
    admitted: true,
    active: true,
    subject: { address: "0x123" } as RoutedIndexCaller["subject"],
    expiresAt: Date.now() + 120_000,
    binding: "session-a",
    available: true,
    owners,
  };
  const placements = new Map<string, string | undefined>();
  const options: RoutingIndexOptions = {
    host: "reporter",
    route: "typed",
    tenant: "billing",
    plans: [{ handle, publication: "public-v1", owners }],
    barriers: {
      classify(proof, request) {
        return Promise.resolve(
          new Map(
            request.owners.map((owner) => [
              owner,
              { status: "required" as const, proofs: [proof] },
            ]),
          ),
        );
      },
    },
    owners: { east: owner(east), west: owner(west) },
    caller: () =>
      state.active
        ? {
            subject: state.subject,
            binding: state.binding,
            tenant: "billing",
            expiresAt: state.expiresAt,
            authorize: (id) => !hidden.has(id),
            admit: () => state.admitted,
            audience: () => true,
          }
        : undefined,
    placement: {
      capture() {
        if (!state.available) throw new Error("private placement details");
        const epoch = state.epoch;
        return {
          tenant: "billing",
          epoch: String(epoch),
          owners: state.owners,
          current: () => state.epoch === epoch,
          ownerOf: (id) =>
            placements.has(id)
              ? placements.get(id)
              : id.startsWith("w")
                ? "west"
                : "east",
        };
      },
    },
    watch(notify) {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    ...overrides,
  };
  const backends = [east.backend.config(), west.backend.config()];
  const router = new RoutingReactorClient(backends, { indexes: options });
  if (!supportsModelIndexes(router.read))
    throw new Error("No managed read surface.");
  return {
    east,
    west,
    state,
    hidden,
    placements,
    router,
    read: router.read,
    options,
    backends,
    listeners,
    notify: (change?: RoutedIndexChange) => {
      for (const listener of listeners) listener(change);
    },
  };
}

export function proof(indexBarrier: string): ConsistencyToken {
  return { version: 1, createdAtUtcIso: "", coordinates: [], indexBarrier };
}

export function source(
  handle: IndexHandle,
  documentId: string,
  columns: Record<string, unknown>,
  alias = handle.dependencies[0].alias,
  itemId?: string,
): IndexPartitionInput {
  return {
    documentId,
    dependency: handle.dependencies.find((dep) => dep.alias === alias)!,
    contribution: {
      documentId,
      branch: "main",
      columns,
      ...(itemId !== undefined && { itemId }),
    },
  };
}
