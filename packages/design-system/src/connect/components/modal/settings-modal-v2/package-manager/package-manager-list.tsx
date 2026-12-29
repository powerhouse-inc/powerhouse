import { Icon } from "#design-system";
import type {
  RegistryPackage,
  RegistryPackageList,
} from "@powerhousedao/shared/registry";
import {
  getUpdateTarget,
  parseInstallSpec,
} from "@powerhousedao/shared/registry/updates";
import type { ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { twMerge } from "tailwind-merge";
import { ConnectDropdownMenu } from "../../../dropdown-menu/dropdown-menu.js";
import { ConnectConfirmationModal } from "../../confirmation-modal.js";
import { buildPackageSpec } from "./parse-package-spec.js";
import type { VersionSelection } from "./version-picker.js";
import {
  VersionPicker,
  resolveDefaultVersionSelection,
  resolveInstalledVersionSelection,
} from "./version-picker.js";

/** The update of the stream a package is on (its tag, else `latest`), and the
 * spec that installs it. Undefined when up to date or not from the registry. */
export function getPackageUpdate(
  pkg: RegistryPackage,
): { version: string; spec: string } | undefined {
  if (pkg.status !== "registry-install") return undefined;
  const version = getUpdateTarget(
    { version: pkg.version, spec: pkg.spec },
    { distTags: pkg.distTags, latestVersion: pkg.latestVersion },
  );
  if (!version) return undefined;
  // A tag install follows its tag; a bare or pinned one moves to the version.
  const parsed = parseInstallSpec(pkg.spec);
  return {
    version,
    spec: buildPackageSpec(
      pkg.name,
      parsed.kind === "tag" ? parsed.value : version,
    ),
  };
}

const hasText = (value: string | null | undefined): value is string =>
  typeof value === "string" && value.trim() !== "";

const PackageDetail: React.FC<{ label: string; children: ReactNode }> = ({
  label,
  children,
}) => (
  <>
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="min-w-0 wrap-anywhere text-foreground">{children}</dd>
  </>
);

export const PackageManagerListItem = (props: {
  registryPackage: RegistryPackage;
  onInstall: (packageSpec: string) => Promise<void>;
  onUninstall: (packageName: string) => void;
  /**
   * Tag/version typed in the search query (`pkg@dev`) — preselects the
   * matching entry in the version picker.
   */
  preferredTag?: string;
  className?: string;
}) => {
  const { registryPackage, onInstall, onUninstall, preferredTag, className } =
    props;
  const [isDropdownMenuOpen, setIsDropdownMenuOpen] = useState(false);
  const [isConfirmingUninstall, setIsConfirmingUninstall] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const detailsId = useId();

  const isInstalled = registryPackage.status === "registry-install";
  const hasVersionMetadata =
    (registryPackage.distTags &&
      Object.keys(registryPackage.distTags).length > 0) ||
    (registryPackage.versions?.length ?? 0) > 0;
  // Available/dismissed rows have always been pickable; installed rows
  // become pickable once their registry metadata (versions/dist-tags) has
  // been lazy-loaded for the row.
  const canPickVersion =
    registryPackage.status === "available" ||
    registryPackage.status === "dismissed" ||
    (isInstalled && hasVersionMetadata);

  const [selected, setSelected] = useState<VersionSelection>(() =>
    isInstalled && hasVersionMetadata
      ? resolveInstalledVersionSelection({
          spec: registryPackage.spec,
          distTags: registryPackage.distTags,
          versions: registryPackage.versions,
          version: registryPackage.version,
        })
      : resolveDefaultVersionSelection({
          distTags: registryPackage.distTags,
          versions: registryPackage.versions,
          version: registryPackage.version,
          preferredTag,
        }),
  );

  // Re-sync when the typed tag changes (e.g. user edits the search query).
  // Typing `pkg@dev` pre-selects the `dev` chip on matching rows.
  useEffect(() => {
    if (!preferredTag) return;
    if (registryPackage.distTags && preferredTag in registryPackage.distTags) {
      // eslint-disable-next-line react-hooks-extra/set-state-in-effect
      setSelected({ kind: "tag", value: preferredTag });
    } else if (registryPackage.versions?.includes(preferredTag)) {
      setSelected({ kind: "version", value: preferredTag });
    }
  }, [preferredTag, registryPackage.distTags, registryPackage.versions]);

  // Installed rows: re-preselect when their metadata first arrives (lazy
  // load) or the installed version/spec changes (after an update). None of
  // these deps change when the user moves the picker, so a deliberate
  // selection is never clobbered.
  useEffect(() => {
    if (!isInstalled || !hasVersionMetadata) return;
    // eslint-disable-next-line react-hooks-extra/set-state-in-effect
    setSelected(
      resolveInstalledVersionSelection({
        spec: registryPackage.spec,
        distTags: registryPackage.distTags,
        versions: registryPackage.versions,
        version: registryPackage.version,
      }),
    );
  }, [
    isInstalled,
    hasVersionMetadata,
    registryPackage.spec,
    registryPackage.version,
    registryPackage.distTags,
    registryPackage.versions,
  ]);

  const update = getPackageUpdate(registryPackage);

  // Version the picker currently points at, resolved through dist-tags
  // when a tag is selected.
  const resolvedSelected =
    selected.kind === "tag"
      ? registryPackage.distTags?.[selected.value]
      : selected.value;
  const selectionChanged =
    isInstalled &&
    registryPackage.version !== undefined &&
    resolvedSelected !== undefined &&
    resolvedSelected !== registryPackage.version;

  // One visible action: install, switch to the picked version, or update.
  const isAvailable =
    registryPackage.status === "available" ||
    registryPackage.status === "dismissed";
  const picks = canPickVersion && hasVersionMetadata;
  const action = isAvailable
    ? {
        label: "Install",
        busyLabel: "Installing…",
        spec: picks
          ? buildPackageSpec(registryPackage.name, selected.value)
          : registryPackage.name,
      }
    : selectionChanged && resolvedSelected !== update?.version
      ? {
          label: `Switch to ${resolvedSelected}`,
          busyLabel: "Switching…",
          spec: buildPackageSpec(registryPackage.name, selected.value),
        }
      : update
        ? {
            label: `Update to ${update.version}`,
            busyLabel: "Updating…",
            spec: update.spec,
          }
        : undefined;

  function runAction() {
    if (!action) return;
    setIsBusy(true);
    onInstall(action.spec)
      .catch(console.error)
      .finally(() => setIsBusy(false));
  }

  const { description, category, publisher } = registryPackage.manifest ?? {};
  const warnings = registryPackage.sharedDepWarnings ?? [];
  const hasDetails =
    warnings.length > 0 ||
    [description, category, publisher?.name, publisher?.url].some(hasText);

  return (
    <li
      className={twMerge(
        "border-b border-border text-sm/5 last:border-b-0",
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={detailsId}
          disabled={!hasDetails}
          onClick={() => setIsOpen((open) => !open)}
          className="flex min-w-0 flex-1 basis-60 items-center gap-2 text-left"
        >
          <Icon
            name="ChevronDown"
            size={14}
            className={twMerge(
              "shrink-0 text-muted-foreground transition-transform",
              !isOpen && "-rotate-90",
              !hasDetails && "invisible",
            )}
          />
          <span className="min-w-0 flex-1 lg:flex lg:items-baseline lg:gap-4">
            <span className="block truncate font-semibold text-foreground lg:w-72 lg:shrink-0">
              {registryPackage.name}
            </span>
            {hasText(description) && (
              <span className="block truncate text-muted-foreground">
                {description}
              </span>
            )}
          </span>
        </button>
        <div className="flex w-full items-center gap-2 pl-6 sm:w-auto sm:pl-0">
          {warnings.length > 0 && (
            <button
              type="button"
              aria-label={`${registryPackage.name}: ${mismatchLabel(warnings.length)}`}
              onClick={() => setIsOpen(true)}
              className="inline-flex items-center gap-1 rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-warning"
            >
              <Icon name="Exclamation" size={10} />
              {mismatchLabel(warnings.length)}
            </button>
          )}
          <div className="sm:w-32">
            {picks ? (
              <VersionPicker
                distTags={registryPackage.distTags}
                versions={registryPackage.versions}
                selected={selected}
                onChange={setSelected}
                installedVersion={registryPackage.version ?? undefined}
              />
            ) : (
              registryPackage.version && (
                <span className="text-muted-foreground">
                  {registryPackage.version}
                </span>
              )
            )}
          </div>
          <div className="ml-auto flex justify-end sm:w-44">
            {action && (
              <button
                type="button"
                aria-label={`${action.label}: ${registryPackage.name}`}
                disabled={isBusy}
                onClick={runAction}
                className="max-w-full truncate rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground transition-colors hover:hover-effect disabled:disabled-effect"
              >
                {isBusy ? action.busyLabel : action.label}
              </button>
            )}
          </div>
          <div className="flex w-6 justify-end">
            {isInstalled && (
              <ConnectDropdownMenu
                items={[
                  {
                    id: "uninstall",
                    label: "Uninstall",
                    icon: <Icon name="Trash" />,
                    className: "text-destructive",
                  },
                ]}
                onItemClick={() => setIsConfirmingUninstall(true)}
                onOpenChange={setIsDropdownMenuOpen}
                open={isDropdownMenuOpen}
              >
                <button
                  type="button"
                  aria-label={`More actions: ${registryPackage.name}`}
                  className="group"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsDropdownMenuOpen(true);
                  }}
                >
                  <Icon
                    className="text-foreground group-hover:hover-effect"
                    name="VerticalDots"
                  />
                </button>
              </ConnectDropdownMenu>
            )}
          </div>
        </div>
      </div>
      {isOpen && (
        <dl
          id={detailsId}
          className="grid max-w-3xl grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 pb-4 pl-6"
        >
          {hasText(description) && (
            <PackageDetail label="Description">{description}</PackageDetail>
          )}
          {hasText(category) && (
            <PackageDetail label="Category">{category}</PackageDetail>
          )}
          {hasText(publisher?.name) && (
            <PackageDetail label="Publisher">{publisher.name}</PackageDetail>
          )}
          {hasText(publisher?.url) && (
            <PackageDetail label="Website">
              <a
                className="underline"
                href={publisher.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {publisher.url}
              </a>
            </PackageDetail>
          )}
          {warnings.length > 0 && (
            <PackageDetail label="Mismatches">
              <ul>
                {warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </PackageDetail>
          )}
        </dl>
      )}
      <ConnectConfirmationModal
        open={isConfirmingUninstall}
        onOpenChange={setIsConfirmingUninstall}
        header="Uninstall package?"
        body={`Documents of ${registryPackage.name} stay, but cannot be opened here until it is installed again.`}
        cancelLabel="Cancel"
        continueLabel="Uninstall"
        onCancel={() => setIsConfirmingUninstall(false)}
        onContinue={() => {
          setIsConfirmingUninstall(false);
          onUninstall(registryPackage.name);
        }}
      />
    </li>
  );
};

const mismatchLabel = (count: number) =>
  count === 1 ? "1 mismatch" : `${count} mismatches`;

/**
 * Scroll region shared by both Package Manager tab panels. Fills the space
 * the panel gives it and scrolls its overflow. This works because the tab
 * panel sits inside the settings content card, which has a bounded height
 * (`m-6 ... h-full flex-1 overflow-hidden`); the flex chain down to here is
 * unbroken (`min-h-0` + `flex-1`/`h-full` at every level), so no
 * viewport-measuring hack is needed.
 */
export const PackagePanelScrollArea: React.FC<{
  children: ReactNode;
  className?: string;
  /**
   * Called when the bottom sentinel scrolls into view (infinite scroll). Only
   * observed while a handler is provided — pass `undefined` to stop paging.
   */
  onReachEnd?: () => void;
}> = ({ children, className, onReachEnd }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  // Keep the latest handler without re-creating the observer each render
  // (the handler identity changes as loading/hasMore state updates).
  const onReachEndRef = useRef(onReachEnd);
  useEffect(() => {
    onReachEndRef.current = onReachEnd;
  });
  const hasHandler = onReachEnd !== undefined;

  useEffect(() => {
    if (!hasHandler) return;
    const root = scrollRef.current;
    const sentinel = sentinelRef.current;
    if (!root || !sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onReachEndRef.current?.();
      },
      { root, rootMargin: "200px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasHandler]);

  return (
    <div
      ref={scrollRef}
      // Reaches the page's right and bottom edges, so the scrollbar sits there;
      // the content keeps the page's inset.
      className={twMerge("min-h-0 flex-1 overflow-y-auto", className)}
    >
      <div className="pr-4 pb-4 md:pr-6 md:pb-6">{children}</div>
      {hasHandler && (
        <div ref={sentinelRef} aria-hidden className="h-px w-full" />
      )}
    </div>
  );
};

export const PackageSubSection: React.FC<{
  title: string;
  count: number;
  children: ReactNode;
}> = ({ title, count, children }) => {
  return (
    <div>
      <h4 className="mb-2 flex items-baseline gap-2 text-sm font-semibold text-foreground">
        <span>{title}</span>
        <span className="font-normal text-muted-foreground">{count}</span>
      </h4>
      {children}
    </div>
  );
};

export const PackageList: React.FC<{
  packages: RegistryPackageList;
  onInstall: (packageSpec: string) => Promise<void>;
  onUninstall: (packageName: string) => void;
  preferredTag?: string;
}> = ({ packages, onInstall, onUninstall, preferredTag }) => {
  return (
    <ul className="flex flex-col items-stretch border-t border-border">
      {packages.map((pkg) => (
        <PackageManagerListItem
          key={pkg.name}
          registryPackage={pkg}
          onInstall={onInstall}
          onUninstall={onUninstall}
          preferredTag={preferredTag}
        />
      ))}
    </ul>
  );
};
