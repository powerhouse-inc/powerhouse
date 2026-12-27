import {
  ConnectSidebar,
  ConnectTooltipProvider,
  SidebarAddDriveItem,
  SidebarItem,
  useConnectBranding,
} from "@powerhousedao/design-system/connect";

import {
  isPlainClick,
  logout,
  makeDriveSlug,
  preloadDrive,
  setSelectedDrive,
  showPHModal,
  useAppModuleById,
  useIsAddDriveEnabled,
  useLinkProps,
  useSelectedDriveSafe,
  getDriveName,
} from "@powerhousedao/reactor-browser";
import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";
import type { AnyRouter } from "@tanstack/react-router";
import { useRouter, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { usePerson } from "../hooks/use-person.js";
import { useOpenRenownLogin } from "../hooks/use-renown-login.js";
import type { NavRouteEntry } from "@powerhousedao/connect-core/router";
import {
  SETTINGS_ROUTE_ID,
  useNavRoutes,
} from "@powerhousedao/connect-core/router";
import { DriveIcon } from "@powerhousedao/connect/components/shared";
import { ErrorBoundary } from "@powerhousedao/connect/components/shared";
import { useVisibleDrives } from "../pages/use-drive-auth-gate.js";
import { DriveLauncher } from "../launcher/drive-launcher.js";
import { useAppDriveBadge } from "../drive-badge.js";
import { usePhoneDock } from "./phone-dock.js";
import { useSlimDock } from "./use-slim-dock.js";

function DriveSidebarItem(props: {
  drive: DocumentDriveDocument;
  active: boolean;
}) {
  const { drive, active } = props;
  const link = useLinkProps({ driveSlug: makeDriveSlug(drive) }, () =>
    setSelectedDrive(drive),
  );
  const app = useAppModuleById(drive.header.meta?.preferredEditor);
  const { badge, probe } = useAppDriveBadge(drive, app);
  return (
    <>
      {probe}
      <SidebarItem
        title={getDriveName(drive)}
        href={link.href}
        aria-current={link["aria-current"]}
        onClick={link.onClick}
        onPreload={() => preloadDrive(drive)}
        active={active}
        icon={<DriveIcon drive={drive} />}
        badge={badge}
      />
    </>
  );
}

/** The drives the user may open, and the add-drive item when enabled. */
export function SidebarDriveItems() {
  const drives = useVisibleDrives();
  const isAddDriveEnabled = useIsAddDriveEnabled();
  const [selectedDrive] = useSelectedDriveSafe();
  return (
    <>
      <DriveLauncher drives={drives ?? []} contained>
        {(drive) => (
          <DriveSidebarItem
            drive={drive}
            active={selectedDrive?.header.id === drive.header.id}
          />
        )}
      </DriveLauncher>
      {isAddDriveEnabled && (
        <SidebarAddDriveItem
          onClick={() => showPHModal({ type: "addDrive" })}
        />
      )}
    </>
  );
}

function NavSidebarItem({ item }: { item: NavRouteEntry }) {
  // Nav routes can come from a project's tree, unknown to Connect's types.
  const router = useRouter() as unknown as AnyRouter;
  // A boolean select: loading state changes don't re-render the item.
  const current = useRouterState({
    select: () => !!router.matchRoute({ to: item.to }, { fuzzy: true }),
  });
  const Icon = item.icon;
  return (
    <SidebarItem
      title={item.label}
      href={router.buildLocation({ to: item.to }).publicHref}
      aria-current={current ? "page" : undefined}
      onClick={(event) => {
        if (!isPlainClick(event)) return;
        event.preventDefault();
        void router.navigate({ to: item.to });
      }}
      onPreload={() => {
        router.preloadRoute({ to: item.to }).catch(() => undefined);
      }}
      icon={Icon ? <Icon size={24} /> : undefined}
    />
  );
}

/** Links to the routes that declare `staticData.nav`, in order. */
export function SidebarNavItems() {
  const items = useNavRoutes();
  return (
    <>
      {items.map((item) => (
        <NavSidebarItem key={item.routeId} item={item} />
      ))}
    </>
  );
}

export type SidebarProps = {
  /** Items after the drives and nav routes, e.g. a custom layout's links. */
  extraItems?: ReactNode;
  /** Header and footer only, no items. */
  collapsed?: boolean;
};

/** What shows, as the row on a phone names it. */
function useShownPage() {
  const [drive] = useSelectedDriveSafe();
  const { appName } = useConnectBranding();
  const router = useRouter() as unknown as AnyRouter;
  const navRoutes = useNavRoutes();
  // The nav route's id or a flag, not the matches: those change as pages load.
  const shown = useRouterState({
    select: ({ matches }) => {
      if (matches.some(({ routeId }) => routeId === SETTINGS_ROUTE_ID))
        return "settings";
      return navRoutes.find(
        ({ to }) => !!router.matchRoute({ to }, { fuzzy: true }),
      )?.routeId;
    },
  });
  const isSettings = shown === "settings";
  const nav = navRoutes.find(({ routeId }) => routeId === shown);
  return {
    drive,
    isSettings,
    isHome: !drive && !isSettings && !nav,
    title: drive ? getDriveName(drive) : (nav?.label ?? appName ?? "Connect"),
    hasPages: navRoutes.length > 0,
  };
}

/** Connect's sidebar: home, drives, nav routes, and the person's menu. On a
 * phone it is a row above the page, or a dock under it for who chose that. */
export function Sidebar({ extraItems, collapsed }: SidebarProps = {}) {
  const { drive, isSettings, isHome, title, hasPages } = useShownPage();
  const wantsDock = usePhoneDock();
  // Home shows the drives itself, and needs the row for the person's menu.
  // Settings have a row of their own.
  const phone = isSettings
    ? "none"
    : wantsDock && !isHome && !collapsed
      ? "dock"
      : "top";
  const [slim, grow] = useSlimDock(phone === "dock", drive?.header.id);
  const openLogin = useOpenRenownLogin();
  const connectDebug =
    typeof localStorage !== "undefined" &&
    localStorage.getItem("CONNECT_DEBUG") === "true";

  const person = usePerson();
  const settingsLink = useLinkProps({ settings: true });

  return (
    <ConnectTooltipProvider>
      <ConnectSidebar
        id="sidebar"
        data-collapsed={collapsed ? "" : undefined}
        onClick={() => setSelectedDrive(undefined)}
        homeCurrent={isHome}
        phone={phone}
        phoneTitle={title}
        phoneIcon={drive && <DriveIcon drive={drive} />}
        phoneItems={!collapsed && (!isHome || hasPages || !!extraItems)}
        slim={slim}
        onGrow={grow}
        onClickSettings={settingsLink.onClick}
        settingsHref={settingsLink.href}
        settingsCurrent={settingsLink["aria-current"]}
        address={person?.address}
        onLogin={openLogin}
        onDisconnect={() => {
          void logout();
        }}
        ensName={person?.name}
        avatarUrl={person?.avatarUrl}
        profileUrl={person?.profileUrl ?? ""}
        showDebug={connectDebug}
        onDebugClick={() => showPHModal({ type: "debugSettings" })}
      >
        {!collapsed && (
          <ErrorBoundary
            variant="text"
            fallbackMessage="There was an error loading drives"
            loggerContext={["Connect", "Sidebar"]}
          >
            <SidebarDriveItems />
            <SidebarNavItems />
            {extraItems}
          </ErrorBoundary>
        )}
      </ConnectSidebar>
    </ConnectTooltipProvider>
  );
}
