import { Content, List, Root, Trigger } from "@radix-ui/react-tabs";
import type { RegistryPackageList } from "@powerhousedao/shared/registry";
import { useEffect, useState } from "react";
import { twMerge } from "tailwind-merge";
import { AvailablePackagesPanel } from "./available-packages-panel.js";
import { InstalledPackagesPanel } from "./installed-packages-panel.js";
import { getPackageUpdate } from "./package-manager-list.js";
import { PackageSearchInput } from "./package-search-input.js";

const TAB_CLASS =
  "rounded-md px-3 py-1 text-muted-foreground transition-colors data-[state=active]:bg-accent data-[state=active]:text-foreground";

export type PackageManagerProps = {
  /** status: local-install | registry-install */
  installedPackages: RegistryPackageList;
  /** status: available | dismissed (dismissed grouped at the bottom) */
  availablePackages: RegistryPackageList;
  /** true while the first page / a new search is loading. */
  isAvailableLoading?: boolean;
  /** true while an additional page is being appended (infinite scroll). */
  isLoadingMoreAvailable?: boolean;
  /** more Available pages exist on the server. */
  hasMoreAvailable?: boolean;
  /** request the next Available page (infinite scroll). */
  onLoadMoreAvailable?: () => void;
  /**
   * Registry Available fetch failed. Presence-only — never pass raw API
   * messages; the panel renders friendly copy via `PackageRegistryError`.
   */
  availableError?: boolean;
  /** retry the Available fetch after an error. */
  onAvailableRetry?: () => void;
  /**
   * When provided, Available search is delegated to the server (the panel
   * skips client-side filtering). Called with the query on every keystroke.
   */
  onAvailableSearchChange?: (query: string) => void;
  mutable: boolean;
  /**
   * Install handler. The argument is the full spec the user chose — either
   * the bare package name, or `name@tag` / `name@version` when they typed
   * a suffix in the search input or picked one via the version picker.
   */
  onInstall: (packageSpec: string) => Promise<void>;
  onUninstall: (packageName: string) => void;
  /**
   * Fired on every activation of the Available tab (including an initial
   * `initialTab="available"` mount). The caller dedupes — this is what
   * makes the registry fetch lazy.
   */
  onAvailableTabOpen?: () => void;
  /**
   * Fired on every activation of the Installed tab (including the default
   * `initialTab="installed"` mount). The caller dedupes — this is what
   * makes the installed-rows version-metadata fetch lazy.
   */
  onInstalledTabOpen?: () => void;
  /** default "installed"; used by stories/tests */
  initialTab?: "installed" | "available";
  disabled?: boolean;
  className?: string;
};

export const PackageManager: React.FC<PackageManagerProps> = (props) => {
  const {
    installedPackages,
    availablePackages,
    isAvailableLoading,
    isLoadingMoreAvailable,
    hasMoreAvailable,
    onLoadMoreAvailable,
    availableError,
    onAvailableRetry,
    onAvailableSearchChange,
    onInstall,
    onUninstall,
    onAvailableTabOpen,
    onInstalledTabOpen,
    initialTab = "installed",
    mutable,
    disabled,
    className,
  } = props;

  // Search queries live here, not in the panels: Radix unmounts inactive tab
  // content, and lifting the Available query also readies it for the future
  // registry search endpoint.
  const [installedQuery, setInstalledQuery] = useState("");
  const [availableQuery, setAvailableQuery] = useState("");

  // Tab switches are event-driven via onValueChange; this effect only covers
  // the case where the Available tab is the initial one (stories/tests), which
  // Radix never reports.
  useEffect(() => {
    if (initialTab === "available") onAvailableTabOpen?.();
    else onInstalledTabOpen?.();
    // Fire once on mount — re-running on callback identity changes would
    // defeat the "on activation" semantics.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [tab, setTab] = useState<"installed" | "available">(initialTab);
  const [isUpdatingAll, setIsUpdatingAll] = useState(false);
  const installedNames = installedPackages.map((p) => p.name);
  const updates = installedPackages.flatMap(
    (pkg) => getPackageUpdate(pkg)?.spec ?? [],
  );

  async function updateAll() {
    setIsUpdatingAll(true);
    for (const spec of updates) {
      // One that fails does not stop the others; onInstall reports it.
      await onInstall(spec).catch(console.error);
    }
    setIsUpdatingAll(false);
  }

  return (
    <Root
      value={tab}
      onValueChange={(value) => {
        setTab(value as typeof tab);
        if (value === "available") onAvailableTabOpen?.();
        else onInstalledTabOpen?.();
      }}
      className={twMerge(
        // Out to the page's right and bottom edges, for the scrollbar.
        "-mr-4 -mb-4 flex min-h-0 flex-1 flex-col text-foreground md:-mr-6 md:-mb-6",
        className,
      )}
    >
      <h2 className="mb-4 hidden shrink-0 text-lg font-semibold md:block">
        Packages
      </h2>
      <div className="mb-5 flex shrink-0 flex-wrap items-center gap-3 pr-4 md:pr-6">
        <List className="flex gap-1 rounded-lg border border-border p-1 text-sm font-medium">
          <Trigger className={TAB_CLASS} value="installed">
            Installed ({installedPackages.length})
          </Trigger>
          <Trigger className={TAB_CLASS} value="available">
            Available
          </Trigger>
        </List>
        {tab === "installed" ? (
          <PackageSearchInput
            key="installed"
            className="min-w-52 flex-1"
            value={installedQuery}
            onChange={setInstalledQuery}
            placeholder="Search installed packages"
            disabled={disabled}
          />
        ) : (
          <PackageSearchInput
            key="available"
            className="min-w-52 flex-1"
            value={availableQuery}
            onChange={(q) => {
              // Local state keeps the input responsive; the parent (when
              // server search is wired) debounces and refetches.
              setAvailableQuery(q);
              onAvailableSearchChange?.(q);
            }}
            placeholder="Search available packages"
            disabled={disabled}
          />
        )}
        {tab === "installed" && (updates.length > 1 || isUpdatingAll) && (
          <button
            type="button"
            disabled={isUpdatingAll}
            onClick={() => void updateAll()}
            className="rounded-md border border-border px-3 py-1.5 text-sm font-medium transition-colors hover:hover-effect disabled:disabled-effect"
          >
            {isUpdatingAll ? "Updating…" : `Update all (${updates.length})`}
          </button>
        )}
      </div>
      <Content value="installed" className="min-h-0 flex-1">
        <InstalledPackagesPanel
          packages={installedPackages}
          query={installedQuery}
          onInstall={onInstall}
          onUninstall={onUninstall}
        />
      </Content>
      <Content value="available" className="min-h-0 flex-1">
        <AvailablePackagesPanel
          packages={availablePackages}
          installedNames={installedNames}
          query={availableQuery}
          serverSearch={onAvailableSearchChange !== undefined}
          isLoading={isAvailableLoading}
          isLoadingMore={isLoadingMoreAvailable}
          hasMore={hasMoreAvailable}
          onLoadMore={onLoadMoreAvailable}
          error={availableError}
          onRetry={onAvailableRetry}
          mutable={mutable}
          onInstall={onInstall}
          onUninstall={onUninstall}
          disabled={disabled}
        />
      </Content>
    </Root>
  );
};
