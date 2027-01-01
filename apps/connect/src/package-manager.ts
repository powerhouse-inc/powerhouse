import type { PackageRoute } from "@powerhousedao/connect-core/router";
import {
  holdConnectRoutes,
  registerPackageRoutes,
} from "@powerhousedao/connect-core/router";
import * as common from "@powerhousedao/powerhouse-vetra-packages";
import type {
  IPackagesListener,
  PackageManagerInstallResult,
} from "@powerhousedao/reactor-browser";
import {
  BrowserLocalStorage,
  collectVetraModels,
  type IPackageListerUnsubscribe,
  type IPackageManager,
} from "@powerhousedao/reactor-browser";
import {
  formatDeprecation,
  legacyAuthoringText,
} from "@powerhousedao/shared/clis/deprecations";
import {
  checkSharedDeps,
  CONNECT_LAYER_ORDER,
  formatSharedDepWarnings,
  mergePwaConfig,
  type PHConnectPwa,
  type PwaContribution,
  withInferredCategory,
} from "@powerhousedao/shared/connect";
import {
  type DocumentModelLib,
  type DocumentModelModule,
  PwaConfigSchema,
} from "@powerhousedao/shared/document-model";
import { toCdnUrl } from "@powerhousedao/shared/registry/urls";
import {
  IndexSelectorHistory,
  isLegacyDocumentModelModule,
} from "document-model";
import { getSharedDeps } from "./shared-deps.js";
import {
  resolveFragmentAssetUrls,
  writeMergedPwaFragment,
} from "./utils/pwa-idb.js";
import { refreshPwaManifestLink } from "./utils/pwa-manifest-link.js";

type PackageMeta = {
  name: string;
  importUrl: string | null;
  stylesheetUrl: string | null;
  version?: string;
  /**
   * Full spec the user asked for (e.g. `@scope/pkg@2.0.0-beta.2`). Kept so a
   * reload re-installs exactly the tag/version originally picked rather than
   * sliding to `latest`. Absent for legacy entries and local packages.
   */
  spec?: string;
};

/**
 * Strip any `@tag` / `@version` suffix from a package spec, returning the bare
 * package name. Mirrors `parsePackageSpec` on the UI side.
 */
function parseBareName(spec: string): string {
  const trimmed = spec.trim();
  const at = trimmed.startsWith("@")
    ? trimmed.lastIndexOf("@")
    : trimmed.indexOf("@");
  return at > 0 ? trimmed.slice(0, at) : trimmed;
}

/** Loads the routes a package offers (its `./connect-routes`). */
export type PackageRoutesLoader = () => Promise<{
  connectRoutes: readonly PackageRoute[];
}>;

type PackageWithMeta = PackageMeta & {
  loadedPackage: DocumentModelLib<any>;
  spec?: string;
  loadRoutes?: PackageRoutesLoader;
};

type FetchedPackageJson = {
  version?: string;
  dependencies?: Record<string, unknown>;
  peerDependencies?: Record<string, unknown>;
};

async function fetchPackageJson(
  baseUrl: string,
): Promise<FetchedPackageJson | null> {
  try {
    const res = await fetch(baseUrl);
    if (!res.ok) return null;
    const pkg = (await res.json()) as {
      version?: unknown;
      dependencies?: Record<string, unknown>;
      peerDependencies?: Record<string, unknown>;
    };
    return {
      version: typeof pkg.version === "string" ? pkg.version : undefined,
      dependencies: pkg.dependencies,
      peerDependencies: pkg.peerDependencies,
    };
  } catch {
    return null;
  }
}

async function fetchPackageJsonVersion(
  baseUrl: string,
): Promise<string | undefined> {
  return (await fetchPackageJson(baseUrl))?.version;
}

/**
 * Human-readable warnings for shared-dep mismatches between a package's npm
 * `package.json` (as served by the CDN) and the host's shared-deps version
 * table. Empty when either side is unavailable — a dev / vendor-off host has
 * no table to compare against, and a missing package.json means the check
 * can't run. Used by both the install flow and the package-manager UI.
 */
export function sharedDepMismatchWarnings(
  pkgJson: FetchedPackageJson | null,
  hostVersions: Record<string, string> | null | undefined,
): string[] {
  if (!pkgJson || !hostVersions) return [];
  return formatSharedDepWarnings(checkSharedDeps(pkgJson, hostVersions));
}

// The bundled packages' versions, inlined by bundled-package-versions.ts.
declare const PH_COMMON_PACKAGE_VERSION: string;
declare const PH_WORKFLOW_PACKAGE_VERSION: string;

const LOCAL_PACKAGE_NAME = "Local" as const;

// Package CSS goes in external-packages: above Connect's reset so it can style
// its editors, below Connect's utilities so it can't override them.
export const LAYER_ORDER = CONNECT_LAYER_ORDER;
const LAYER_ORDER_ATTR = "data-ph-layer-order";

// Layer order is set by the first declaration in the document, and a project's
// style.css declares Tailwind's layers first, so this goes first in <head>.

export function declareExternalPackagesLayer(): void {
  if (document.head.querySelector(`style[${LAYER_ORDER_ATTR}]`)) return;
  const order = document.createElement("style");
  order.setAttribute(LAYER_ORDER_ATTR, "");
  order.textContent = LAYER_ORDER;
  document.head.prepend(order);
}

function hasIndexDeclarations(pkg: Partial<DocumentModelLib>) {
  return (
    "indexes" in pkg ||
    "indexRestrictions" in pkg ||
    "indexSelectorPrograms" in pkg ||
    pkg.documentModels?.some((model) => model.indexes !== undefined)
  );
}

export class BrowserPackageManager implements IPackageManager {
  registryUrl: string | null;
  #storage: BrowserLocalStorage<PackageMeta>;
  #packages: Map<string, DocumentModelLib<any>> = new Map();
  #subscribers = new Set<IPackagesListener>();
  #packagesMemo: DocumentModelLib<any>[] = [];
  #stylesheets: Map<string, HTMLStyleElement> = new Map();
  /** Takes each package's offered routes out of the router. */
  #routes: Map<string, () => void> = new Map();
  #localPackage: PackageWithMeta | undefined;
  #revisions = new IndexSelectorHistory();
  #refusedSelectors = new Set<string>();
  #approvedSelectors = new Set<string>();
  #pendingRepair?: {
    blockedBy: readonly string[];
    proposed: ReadonlySet<string>;
    project: PackageWithMeta;
  };

  #cdnUrl: string | null;
  #localPackageNames: Set<string> = new Set([LOCAL_PACKAGE_NAME]);
  #legacyAuthoringWarned = false;
  #pwaSyncTimer: ReturnType<typeof setTimeout> | undefined;
  /** Serialized last-mirrored PWA fragment; lets a sync skip the IndexedDB
   * write + manifest re-attach when nothing PWA-relevant changed. */
  #lastSyncedFragmentJson: string | undefined;

  constructor(namespace: string, registryUrl: string | null) {
    this.#storage = new BrowserLocalStorage<PackageMeta>(
      namespace + ":PH_PACKAGES",
    );
    this.registryUrl = registryUrl;
    this.#cdnUrl = registryUrl !== null ? toCdnUrl(registryUrl) : null;
  }

  async init(
    localPackage?: DocumentModelLib<any>,
    localPackageVersion?: string,
    workflowsEnabled?: boolean,
    genericChrome = true,
    /** The deployment's packages (`packages` of the runtime config), installed
     * right after init: a stored package of the same name is left to them. */
    configuredPackages: readonly string[] = [],
  ) {
    const configured = new Set(configuredPackages.map(parseBareName));
    // Common's editors (drive explorer, document model editor) are the generic
    // chrome's; without it, core gets only common's document models.
    this.addLocalPackage(
      common.manifest.name,
      genericChrome ? common : { ...common, editors: [] },
      PH_COMMON_PACKAGE_VERSION,
    );
    // The workflow package is not CDN-loadable; lazy-load it (code-split
    // chunk) only behind its flag. Only the package root: `./pieces` and
    // `./reactor` are node-only.
    if (workflowsEnabled) {
      const workflow = await import("@powerhousedao/workflow");
      this.addLocalPackage(
        workflow.manifest.name,
        workflow,
        PH_WORKFLOW_PACKAGE_VERSION,
      );
    }
    if (localPackage) {
      this.updateLocalPackage(localPackage, localPackageVersion);
    }
    for (const packageName of this.#storage.keys()) {
      // The deployment's version replaces it right after init anyway; the
      // stored one (an earlier visit's) would only be fetched to be replaced,
      // or refused when it predates this Connect.
      if (configured.has(packageName)) continue;
      // Re-hydrate with the originally-requested spec so a tag/version pick
      // sticks across reloads. Fall back to the bare key for legacy entries
      // (pre-spec) and for entries that never had a tag.
      const existingMeta = this.#storage.get(packageName);
      const specForReload = existingMeta?.spec ?? packageName;
      console.debug(
        `[Connect][PackageManager] Rehydrating "${packageName}" via spec "${specForReload}"`,
      );
      const result = await this.addPackage(specForReload);
      // Previously-installed package that no longer resolves (version
      // withdrawn from npm, registry moved, etc.) would otherwise
      // 404-toast on every boot forever. Drop it from persistent storage
      // so the failure is one-shot instead of sticky.
      if (result.type === "error") {
        this.#storage.delete(packageName);
      }
    }
  }

  addLocalPackage(
    name: string,
    loadedPackage: DocumentModelLib<any>,
    version?: string,
    loadRoutes?: PackageRoutesLoader,
  ) {
    this.#registerPackage({
      name,
      importUrl: null,
      stylesheetUrl: null,
      loadedPackage,
      version,
      loadRoutes,
    });
  }

  onIndexSelectorApproval(artifactDigest: string) {
    if (this.#approvedSelectors.has(artifactDigest)) return;
    this.#approvedSelectors.add(artifactDigest);
    if (this.#pendingRepair?.proposed.has(artifactDigest))
      this.#retryRepair(this.#pendingRepair.project);
  }

  onIndexSelectorRefusal(artifactDigest: string) {
    if (this.#refusedSelectors.has(artifactDigest)) return;
    this.#refusedSelectors.add(artifactDigest);
    if (this.#pendingRepair?.proposed.has(artifactDigest))
      this.#pendingRepair = undefined;
    for (const pkg of this.#packages.values()) {
      const rejected = pkg.indexSelectorPrograms?.find(
        (program) => program.artifactDigest === artifactDigest,
      );
      if (!rejected) continue;
      const [model, version, name] = rejected.id;
      console.error(
        `[Connect] The store refused ${model}@${version}.${name} at revision ${rejected.revision}. Restore the approved selector or use a higher revision.`,
      );
      break;
    }
    if (!this.#pendingRepair?.blockedBy.includes(artifactDigest)) return;
    this.#retryRepair(this.#pendingRepair.project);
  }

  #retryRepair(project: PackageWithMeta) {
    try {
      this.updateLocalPackage(project.loadedPackage, project.version);
    } catch (error) {
      // Other selector decisions may still be in transit.
      if (!this.#pendingRepair)
        console.error(
          "[Connect] Could not apply the latest local package.",
          error,
        );
    }
  }

  updateLocalPackage(pkg: DocumentModelLib<any>, version?: string) {
    console.debug("Updating local package:", pkg);
    const project: PackageWithMeta = {
      name: LOCAL_PACKAGE_NAME,
      stylesheetUrl: null,
      importUrl: null,
      loadedPackage: pkg,
      version,
    };
    this.#registerPackage(project);
    this.#warnLegacyAuthoring(pkg);
    if (version) return;
    fetchPackageJsonVersion("/package.json")
      .then((fetchedVersion) => {
        if (this.#localPackage !== project || !fetchedVersion) return;
        project.version = fetchedVersion;
        this.#notifyPackagesChanged();
      })
      .catch(() => {});
  }

  /** Once per page load, in a development build: the project's legacy document models. */
  #warnLegacyAuthoring(pkg: DocumentModelLib<any>) {
    if (import.meta.env.PROD || this.#legacyAuthoringWarned) return;
    try {
      const text = legacyAuthoringText({
        documentModels: pkg.documentModels
          .filter(isLegacyDocumentModelModule)
          .map((module) => module.documentModel.global.id),
        subgraphs: [],
      });
      if (text === undefined) return;
      this.#legacyAuthoringWarned = true;
      console.warn(formatDeprecation(text, null));
    } catch {
      // A package the warning cannot read registers as it did without it.
    }
  }

  get packages() {
    return this.#packagesMemo;
  }

  get localPackage(): DocumentModelLib<any> | undefined {
    return this.#localPackage?.loadedPackage;
  }

  get cdnUrl(): string | null {
    return this.#cdnUrl;
  }

  getPackageSource(packageName: string) {
    // check vs packages registered as local (Common, bundled packages...)
    if (this.#localPackageNames.has(packageName)) {
      return "common";
    }
    // check if the package has the same name as the local project
    if (packageName === this.localPackage?.manifest.name) return "project";
    const packageMeta = this.#storage.get(packageName);
    // if meta does not exist the package is not installed
    if (!packageMeta) return null;
    // if imported from node_modules then the package is installed locally
    if (packageMeta.importUrl === `/node_modules/${packageName}`)
      return "local-install";
    // all other import urls point to a registry
    return "registry-install";
  }

  /**
   * Return the registry-installed packages keyed by their storage name (which
   * is the registry spec, e.g. "@powerhousedao/clint-common"), with the
   * installed version when known. Excludes bundled (common) packages, the
   * local project package, and packages resolved out of `/node_modules/`.
   */
  getRegistryPackages(): { name: string; version: string | undefined }[] {
    const out: { name: string; version: string | undefined }[] = [];
    for (const [name, meta] of this.#storage) {
      if (this.#localPackageNames.has(name)) continue;
      if (name === LOCAL_PACKAGE_NAME) continue;
      if (meta.importUrl === `/node_modules/${name}`) continue;
      out.push({ name, version: meta.version });
    }
    return out;
  }

  getPackageVersion(packageName: string): string | undefined {
    if (packageName === this.localPackage?.manifest.name) {
      return this.#localPackage?.version;
    }
    return this.#storage.get(packageName)?.version;
  }

  /**
   * The spec the user requested when this package was installed (e.g.
   * `name@dev` or `name@6.2.1`). Undefined for bare-name installs, legacy
   * entries, and local packages — the Package Manager treats that as the
   * `latest` stream when picking update targets.
   */
  getPackageSpec(packageName: string): string | undefined {
    return this.#storage.get(packageName)?.spec;
  }

  async addPackage(packageSpec: string): Promise<PackageManagerInstallResult> {
    // `packageSpec` may include a `@tag` / `@version` suffix (e.g. user picked
    // a specific version in the package manager UI, or re-hydrated on reload
    // from the persisted spec). We always register/look up by the bare name so
    // status tracking, version lookups, and uninstall all go through a single
    // canonical key. The spec itself is kept on the meta so reloads re-fetch
    // the same tag.
    const bareName = parseBareName(packageSpec);
    const hasTagOrVersion = bareName !== packageSpec;
    console.debug(
      `[Connect][PackageManager] addPackage spec="${packageSpec}" bareName="${bareName}"`,
    );

    const existingPackage = this.#packages.get(bareName);
    if (existingPackage) {
      const requestedVersion = hasTagOrVersion
        ? packageSpec.slice(bareName.length + 1)
        : undefined;
      const currentVersion = this.#storage.get(bareName)?.version;
      const isLocal = this.#localPackageNames.has(bareName);
      const sameVersion =
        !requestedVersion ||
        !currentVersion ||
        requestedVersion === currentVersion;
      if (isLocal || sameVersion) {
        console.debug(
          `[Connect][PackageManager] "${bareName}" already loaded; skipping re-fetch`,
        );
        return {
          type: "success",
          package: existingPackage,
        };
      }
      console.debug(
        `[Connect][PackageManager] "${bareName}" version bump ${currentVersion} → ${requestedVersion}; refetching`,
      );
    }
    try {
      const packageWithMeta = await this.#loadPackage(packageSpec);
      // `#loadPackage*` set `name` to whatever spec it built the URL from.
      // Canonicalize to the bare name for the map/storage keys, and stash the
      // original spec separately so reloads re-use it.
      packageWithMeta.name = bareName;
      if (hasTagOrVersion) {
        packageWithMeta.spec = packageSpec;
      }
      this.#registerPackage(packageWithMeta);

      return {
        type: "success",
        package: packageWithMeta.loadedPackage,
      };
    } catch (error) {
      const normalized =
        error instanceof Error ? error : new Error(String(error));
      console.error(
        `[Connect][PackageManager] Failed to install package "${packageSpec}": ${normalized.message}`,
        normalized,
      );
      return {
        type: "error",
        error: normalized,
      };
    }
  }

  async addPackages(packageNames: string[]) {
    const results: PackageManagerInstallResult[] = [];
    for (const packageName of packageNames) {
      const result = await this.addPackage(packageName);
      results.push(result);
    }
    return results;
  }

  removePackage(name: string) {
    this.#syncRoutes(name, undefined);
    this.#packages.delete(name);
    if (name === LOCAL_PACKAGE_NAME) {
      this.#pendingRepair = undefined;
      this.#localPackage = undefined;
    }
    this.#storage.delete(name);
    this.#unmountStylesheet(name);
    this.#notifyPackagesChanged();
  }

  subscribe(handler: IPackagesListener): IPackageListerUnsubscribe {
    this.#subscribers.add(handler);
    return () => {
      this.#subscribers.delete(handler);
    };
  }

  load(documentType: string): Promise<DocumentModelModule<any>> {
    const documentModelModule = Array.from(
      this.#packages.values().flatMap((p) => p.documentModels),
    ).find((m) => m.documentModel.global.id === documentType);

    if (documentModelModule) return Promise.resolve(documentModelModule);
    return Promise.reject(new Error("Model not available"));
  }

  async #loadPackageFromNodeModules(name: string): Promise<PackageWithMeta> {
    // Installed under its bare name; the spec may carry a version or tag.
    const dir = `/node_modules/${parseBareName(name)}`;
    const importUrl = `${dir}/browser/index.js`;
    const stylesheetUrl = `${dir}/style.css`;

    const packageWithMeta = await this.#importPackage({
      name,
      importUrl,
      stylesheetUrl,
    });
    packageWithMeta.version = await fetchPackageJsonVersion(
      `${dir}/package.json`,
    );

    return packageWithMeta;
  }

  async #loadPackageFromRegistry(name: string): Promise<PackageWithMeta> {
    const importUrl = `${this.#cdnUrl}/${name}/browser/index.js`;
    const stylesheetUrl = `${this.#cdnUrl}/${name}/style.css`;
    const packageWithMeta = await this.#importPackage({
      name,
      importUrl,
      stylesheetUrl,
    });
    const pkgJson = await fetchPackageJson(
      `${this.#cdnUrl}/${name}/package.json`,
    );
    packageWithMeta.version = pkgJson?.version;

    // Non-blocking warning: a package that pins a shared dep at a version
    // the host's vendor was built without still installs, but the host's
    // copy is what runs — surface the mismatch before it surprises the
    // user at runtime.
    const warnings = sharedDepMismatchWarnings(
      pkgJson,
      (await getSharedDeps())?.versions,
    );
    if (warnings.length > 0) {
      console.error(
        `[package-manager] shared-deps mismatch for ${name}:\n` +
          warnings.join("\n"),
      );
    }

    return packageWithMeta;
  }

  async #importPackage(packageMeta: PackageMeta): Promise<PackageWithMeta> {
    const { name, importUrl, stylesheetUrl } = packageMeta;
    if (!importUrl) {
      throw new Error(`Import url not defined for package "${name}".`);
    }

    const loadedPackage = (await import(
      /* @vite-ignore */ importUrl
    )) as DocumentModelLib<any>;
    // Beside the package's entry: browser/connect-routes.js.
    const routesUrl = importUrl.replace(/index\.js$/, "connect-routes.js");

    return {
      name,
      loadedPackage,
      importUrl,
      stylesheetUrl,
      loadRoutes: () => import(/* @vite-ignore */ routesUrl),
    };
  }

  async #loadPackage(packageName: string): Promise<PackageWithMeta> {
    if (this.#localPackageNames.has(packageName)) {
      throw new Error(
        `Package "${packageName}" is a local package and cannot be loaded dynamically.`,
      );
    }

    // only attemp to load from node_modules in dev mode
    if (!import.meta.env.PROD) {
      try {
        const packageWithMeta =
          await this.#loadPackageFromNodeModules(packageName);
        return packageWithMeta;
      } catch (error) {
        // Expected for a package installed only in Connect, not the project.
        console.debug(
          `"${packageName}" isn't in node_modules; loading it from the registry.`,
          error,
        );
      }
    }

    if (!this.registryUrl) {
      throw new Error("Registry url not defined.");
    }

    return await this.#loadPackageFromRegistry(packageName);
  }

  /** Replaces `name`'s offered routes with `pkg`'s; the project's own package
   * is left out, as its host build already has its routes. */
  #syncRoutes(
    name: string,
    pkg: DocumentModelLib<any> | undefined,
    loadRoutes?: PackageRoutesLoader,
  ) {
    this.#routes.get(name)?.();
    this.#routes.delete(name);
    const offers = pkg?.manifest.connectRoutes && loadRoutes;
    if (!offers || name === LOCAL_PACKAGE_NAME) return;
    // A replacement before the routes load cancels them.
    let cancelled = false;
    this.#routes.set(name, () => {
      cancelled = true;
    });
    // Unknown paths wait for these routes before showing not found.
    const release = holdConnectRoutes();
    loadRoutes()
      .then(({ connectRoutes }) => {
        if (!cancelled) {
          this.#routes.set(name, registerPackageRoutes(connectRoutes));
        }
      })
      .catch((error: unknown) => {
        console.error(
          `[package-manager] ${name}'s routes failed to load:`,
          error,
        );
      })
      .finally(release);
  }

  #registerPackage(packageWithMeta: PackageWithMeta) {
    const { name, loadedPackage, importUrl, stylesheetUrl, version, spec } =
      packageWithMeta;

    // Validate the whole proposed catalog before replacing the usable package,
    // its stylesheet, local name, routes or persisted selection.
    if (name === LOCAL_PACKAGE_NAME) this.#pendingRepair = undefined;
    const proposed = new Map(this.#packages);
    proposed.set(name, loadedPackage);
    const packages = [...proposed.values()];
    const previous = this.#packages.get(name);
    let staged = this.#revisions;
    if (
      packages.some(hasIndexDeclarations) ||
      (previous && hasIndexDeclarations(previous))
    ) {
      const snapshot = collectVetraModels(
        packages,
        previous && new Map([[loadedPackage.manifest.name, previous]]),
      );
      staged = this.#revisions.withPackages(snapshot.indexes, {
        refused: this.#refusedSelectors,
        approved: this.#approvedSelectors,
        onConflict: (blockedBy) => {
          if (name !== LOCAL_PACKAGE_NAME) return;
          // Keep only the last save. An unchanged selector can still be
          // isolated while a sibling is being repaired.
          const proposed = new Set<string>();
          for (const {
            artifactDigest,
          } of loadedPackage.indexSelectorPrograms ?? []) {
            if (
              previous?.indexSelectorPrograms?.some(
                (old) => old.artifactDigest === artifactDigest,
              )
            )
              continue;
            if (this.#refusedSelectors.has(artifactDigest)) return;
            proposed.add(artifactDigest);
          }
          if (proposed.size)
            this.#pendingRepair = {
              blockedBy,
              proposed,
              project: packageWithMeta,
            };
        },
      });
    }

    if (importUrl === null) this.#localPackageNames.add(name);
    if (name === LOCAL_PACKAGE_NAME) this.#localPackage = packageWithMeta;
    if (this.#packages.has(name)) this.#unmountStylesheet(name);
    if (stylesheetUrl !== null) {
      this.#mountStylesheet(name, stylesheetUrl);
    }
    this.#syncRoutes(name, loadedPackage, packageWithMeta.loadRoutes);
    this.#revisions = staged;
    this.#packages.set(name, loadedPackage);
    this.#storage.set(name, {
      name,
      importUrl,
      stylesheetUrl,
      version,
      ...(spec ? { spec } : {}),
    });
    console.debug(
      `[Connect][PackageManager] Registered "${name}" (version=${version ?? "?"}, spec=${spec ?? "—"})`,
    );

    this.#notifyPackagesChanged();
  }

  #mountStylesheet(name: string, href: string) {
    const existing = this.#stylesheets.get(name);
    if (existing) return existing;

    declareExternalPackagesLayer();
    const style = document.createElement("style");
    style.textContent = `@import url("${href}") layer(external-packages);`;
    document.head.appendChild(style);

    this.#stylesheets.set(name, style);
  }

  #unmountStylesheet(name: string): void {
    const style = this.#stylesheets.get(name);
    if (!style) return;

    style.remove();
    this.#stylesheets.delete(name);
  }

  #notifyPackagesChanged() {
    this.#packagesMemo = Array.from(this.#packages.values());
    const packages = this.packages;
    this.#subscribers.forEach((handler) => {
      handler({ packages });
    });
    this.#schedulePwaSync();
  }

  /**
   * Debounced mirror of every loaded package's PWA fragment into IndexedDB, so
   * the service worker can serve a web-app manifest that reflects packages
   * installed AT RUNTIME (a SW can't read localStorage, where the package list
   * lives). Debounced because `init()` rehydrates many packages in a burst;
   * coalescing collapses that into a single write.
   */
  #schedulePwaSync() {
    if (typeof indexedDB === "undefined") return;
    clearTimeout(this.#pwaSyncTimer);
    this.#pwaSyncTimer = setTimeout(() => {
      void this.#syncPwaFragments();
    }, 50);
  }

  async #syncPwaFragments() {
    const contributions: PwaContribution[] = [];
    for (const [name, loadedPackage] of this.#packages) {
      const manifest = loadedPackage.manifest;
      let config: PHConnectPwa = {};
      if (manifest.pwa) {
        // Third-party package code must not inject arbitrary manifest fields the
        // SW will serve — validate strictly and skip (with a warning) on failure.
        const parsed = PwaConfigSchema.safeParse(manifest.pwa);
        if (parsed.success) {
          // A package's assets live at its base (CDN for registry installs);
          // make relative icon srcs absolute so the served manifest resolves.
          const importUrl = this.#storage.get(name)?.importUrl ?? null;
          const baseUrl = importUrl
            ? importUrl.replace(/browser\/index\.js$/, "")
            : null;
          config = resolveFragmentAssetUrls(parsed.data, baseUrl);
        } else {
          console.warn(
            `[Connect][PWA] "${name}" ships an invalid pwa fragment; skipped.`,
            parsed.error,
          );
        }
      }
      // `categories` is derived from the manifest's `category` field (not
      // authored under `pwa`); it unions into the SW-served manifest so a
      // runtime-installed package's category shows up like a build-time one.
      config = withInferredCategory(config, manifest.category);
      if (Object.keys(config).length === 0) continue;
      contributions.push({ source: name, config });
    }
    // Fold in load order (base-first ordering is preserved so a package cannot
    // hijack the built-in .phd/.phdm handler at merge time either).
    const merged = mergePwaConfig(contributions);
    // Most package operations don't touch PWA config; skip the write + manifest
    // re-attach (which forces a redundant manifest re-fetch) when unchanged.
    const mergedJson = JSON.stringify(merged);
    if (mergedJson === this.#lastSyncedFragmentJson) return;
    try {
      await writeMergedPwaFragment(merged);
    } catch (error) {
      // Leave #lastSyncedFragmentJson unset so a later sync retries the write.
      console.debug(
        "[Connect][PWA] fragment mirror to IndexedDB failed:",
        error,
      );
      return;
    }
    this.#lastSyncedFragmentJson = mergedJson;
    // The SW serves the manifest fresh from IndexedDB, but the browser only
    // parsed <link rel="manifest"> at page load — re-attach it so it
    // re-consumes the now-updated manifest without a manual reload. (Kept out
    // of the write's try/catch so a DOM error isn't mislabeled as an IDB
    // failure; refreshPwaManifestLink is itself non-throwing.)
    refreshPwaManifestLink();
  }
}
