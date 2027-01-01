import { hasModelIndexes, packageManifests } from "../package-manifests.js";
import { getPHStore } from "./ph-store.js";
import {
  appendIndexPackages,
  canonicalIndexJson,
  IndexSelectorHistory,
  assertSameIndexExports,
  readIndexPackage,
  type DocumentModelLib,
  type DocumentModelModule,
  type ModelIndexPackage,
} from "document-model";
import { useSyncExternalStore } from "react";
import type { IDocumentModelRegistry } from "@powerhousedao/reactor";
import type { IPackageManager } from "../types/vetra.js";
import { makePHEventFunctions } from "./make-ph-event-functions.js";

const vetraPackageManagerFunctions = makePHEventFunctions(
  "vetraPackageManager",
);

export const useVetraPackageManager = vetraPackageManagerFunctions.useValue;

const EMPTY_VETRA_PACKAGES: DocumentModelLib[] = [];
const noPackageManagerUnsubscribe = () => {};

/**
 * Returns all of the Vetra packages loaded by the Connect instance.
 *
 * The snapshot and subscription must keep stable identity while no package
 * manager is registered: `useSyncExternalStore` loops when the snapshot
 * changes on every read, which a fresh `[]` does.
 */
export const useVetraPackages = () => {
  const packageManager = useVetraPackageManager();
  const getPackages = () => packageManager?.packages ?? EMPTY_VETRA_PACKAGES;

  return useSyncExternalStore(
    (cb) =>
      packageManager
        ? packageManager.subscribe(cb)
        : noPackageManagerUnsubscribe,
    getPackages,
    getPackages,
  );
};

/** Adds the Vetra package manager event handler */
export const addVetraPackageManagerEventHandler =
  vetraPackageManagerFunctions.addEventHandler;

/**
 * Non-react access to the Vetra package manager: calls `callback` once a
 * manager is available - immediately when already set, otherwise when
 * `setVetraPackageManager` publishes one. Returns an unsubscribe. The worker
 * wiring uses this to forward package updates from plain boot code.
 */
export function onVetraPackageManager(
  callback: (packageManager: IPackageManager) => void,
): () => void {
  let delivered: IPackageManager | undefined;
  const deliver = () => {
    const packageManager = vetraPackageManagerFunctions.getSnapshot();
    if (!packageManager || packageManager === delivered) return;
    delivered = packageManager;
    callback(packageManager);
  };
  const unsubscribe = vetraPackageManagerFunctions.subscribeToValue(deliver);
  deliver();
  return unsubscribe;
}

function packageName(pkg: Partial<DocumentModelLib>) {
  return pkg.manifest?.name ?? "";
}

/** Resolve and validate all package exports before changing the active registry. */
export function collectVetraModels(
  packages: readonly Partial<DocumentModelLib>[],
  previousByName?: ReadonlyMap<string, Partial<DocumentModelLib>>,
) {
  const models = new Map<string, DocumentModelModule>();
  const indexes: ModelIndexPackage[] = [];
  const manifests = new Map<
    string,
    NonNullable<DocumentModelLib["upgradeManifests"]>[number]
  >();
  for (const pkg of packages) {
    const name = packageName(pkg);
    const source = readIndexPackage(name, pkg);
    if (source) indexes.push(source);
    const previous = previousByName?.get(name);
    const managed =
      !!source ||
      hasModelIndexes(pkg.documentModels ?? []) ||
      previous?.indexes !== undefined ||
      previous?.indexRestrictions !== undefined ||
      previous?.indexSelectorPrograms !== undefined ||
      hasModelIndexes(previous?.documentModels ?? []);
    for (const manifest of packageManifests(pkg.upgradeManifests, managed)) {
      if (!manifests.has(manifest.documentType))
        manifests.set(manifest.documentType, manifest);
    }
    for (const module of pkg.documentModels ?? []) {
      const key = modelKey(module);
      const existing = models.get(key);
      if (existing) assertSameIndexExports(existing, module);
      else models.set(key, module);
    }
  }
  return {
    models: [...models.values()],
    indexes: appendIndexPackages([], indexes),
    upgradeManifests: [...manifests.values()],
  };
}

function modelKey(module: DocumentModelModule): string {
  return `${module.documentModel.global.id}@${module.version ?? 1}`;
}

type VetraSnapshot = ReturnType<typeof collectVetraModels>;

const installed = new WeakMap<IDocumentModelRegistry, VetraSnapshot>();
const emptySnapshot = collectVetraModels([]);
let stopListening: (() => void) | undefined;

function sameEntries(before: readonly unknown[], after: readonly unknown[]) {
  return (
    before.length === after.length &&
    before.every((item, i) => item === after[i])
  );
}

/**
 * A running host already has a registry. When starting a host, defer registry
 * updates until bindRegistry receives the snapshot the new host built from.
 * A remote-only host can leave the manager unbound.
 */
export function setVetraPackageManager(
  packageManager: IPackageManager,
  { deferRegistry = false }: { deferRegistry?: boolean } = {},
) {
  let snapshot = emptySnapshot;
  let registry: IDocumentModelRegistry | undefined;
  let stopRefusals: (() => void) | undefined;
  let stopApprovals: (() => void) | undefined;

  function bind(target: IDocumentModelRegistry) {
    if (registry === target) return;
    stopRefusals?.();
    stopApprovals?.();
    registry = target;
    stopRefusals = target.selectorRefusals?.subscribe((digest) =>
      packageManager.onIndexSelectorRefusal?.(digest),
    );
    stopApprovals = target.selectorApprovals?.subscribe((digest) =>
      packageManager.onIndexSelectorApproval?.(digest),
    );
  }
  let unboundIndexes = false;
  let revisions = new IndexSelectorHistory();
  let previousByName = new Map<string, DocumentModelLib>();

  function install(
    target: IDocumentModelRegistry,
    next: VetraSnapshot,
    initial = emptySnapshot,
  ) {
    const previous = installed.get(target) ?? initial;
    if (previous !== next) replaceVetraModels(target, previous, next);
    installed.set(target, next);
  }

  function update(packages: DocumentModelLib[]) {
    const next = collectVetraModels(packages, previousByName);
    const staged = revisions.withPackages(next.indexes, {
      refused: registry?.selectorRefusals,
      approved: registry?.selectorApprovals,
    });
    if (registry) install(registry, next);
    else if (!deferRegistry) {
      const published =
        getPHStore()?.reactorClientModule?.reactorModule?.documentModelRegistry;
      if (!published) {
        unboundIndexes ||=
          next.indexes.length > 0 || hasModelIndexes(next.models);
      } else if (unboundIndexes) {
        // A late version lookup can notify without changing any exports.
        if (
          sameEntries(snapshot.models, next.models) &&
          sameEntries(snapshot.upgradeManifests, next.upgradeManifests) &&
          canonicalIndexJson(snapshot.indexes) ===
            canonicalIndexJson(next.indexes)
        )
          return;
        // Managed exports may have changed or disappeared while booting.
        // Only the builder knows which snapshot owns the registry's plans.
        throw new Error(
          "The host published a registry without binding its managed indexes. Call bindRegistry with the boot snapshot or rebuild Connect with the matching reactor-browser package.",
        );
      } else {
        install(published, next, snapshot);
        bind(published);
      }
    }
    revisions = staged;
    snapshot = next;
    previousByName = new Map(packages.map((pkg) => [packageName(pkg), pkg]));
  }

  update(packageManager.packages);
  stopListening?.();
  const lifetime = new AbortController();
  const unsubscribe = packageManager.subscribe(({ packages }) =>
    update(packages),
  );
  function dispose() {
    if (lifetime.signal.aborted) return;
    unsubscribe();
    stopRefusals?.();
    stopApprovals?.();
    registry = undefined;
    lifetime.abort();
    if (stopListening === dispose) stopListening = undefined;
  }
  stopListening = dispose;
  vetraPackageManagerFunctions.setValue(packageManager);

  return {
    get snapshot() {
      return snapshot;
    },
    bindRegistry(target: IDocumentModelRegistry, initial: VetraSnapshot) {
      lifetime.signal.throwIfAborted();
      // Reconcile edits made while the builder was opening the store before
      // handing subsequent edits to this registry, even before UI publication.
      install(target, snapshot, initial);
      bind(target);
    },
    signal: lifetime.signal,
    dispose,
  };
}

function replaceVetraModels(
  registry: IDocumentModelRegistry,
  previous: VetraSnapshot,
  next: VetraSnapshot,
) {
  const prior = new Set(previous.models);
  const incoming = new Map(
    next.models.map((model) => [modelKey(model), model]),
  );
  const current = registry.getAllModules();
  const replaced = new Set<string>();
  const remaining = new Map<string, DocumentModelModule>();
  for (const model of current) {
    const key = modelKey(model);
    const updated = incoming.get(key);
    if (updated && !prior.has(model) && updated !== model)
      assertSameIndexExports(model, updated);
    if (model !== updated && (prior.has(model) || updated))
      replaced.add(model.documentModel.global.id);
    if (!prior.has(model) && !updated) remaining.set(key, model);
    if (model === updated) incoming.delete(key);
  }

  if (next.indexes.length || previous.indexes.length) {
    if (!registry.replaceIndexPackages)
      throw new Error("This registry cannot install package indexes.");
    registry.replaceIndexPackages(previous.indexes, next.indexes);
  }

  // Unregistration is type-scoped. Preserve every other owner and all
  // unchanged versions in a family that has to be registered again.
  if (replaced.size) {
    registry.unregisterModules(...replaced);
    for (const model of [...remaining.values(), ...next.models]) {
      if (replaced.has(model.documentModel.global.id))
        incoming.set(modelKey(model), model);
    }
  }
  if (incoming.size) {
    for (const result of registry.registerModules(...incoming.values()))
      if (result.status === "error") throw result.error;
  }

  const before = new Map(
    previous.upgradeManifests.map((manifest) => [
      manifest.documentType,
      manifest,
    ]),
  );
  const updated = next.upgradeManifests.filter(
    (manifest) => before.get(manifest.documentType) !== manifest,
  );
  const kept = new Set(
    next.upgradeManifests.map((manifest) => manifest.documentType),
  );
  const removed = [...before.keys()].filter((type) => !kept.has(type));
  if (removed.length || updated.length)
    registry.unregisterUpgradeManifests(
      ...removed,
      ...updated.map((manifest) => manifest.documentType),
    );
  if (updated.length)
    for (const result of registry.registerUpgradeManifests(...updated))
      if (result.status === "error") throw result.error;
}
