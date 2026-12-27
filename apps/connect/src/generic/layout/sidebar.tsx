import {
  ConnectSidebar,
  ConnectTooltipProvider,
  SidebarAddDriveItem,
  SidebarItem,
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
  useRenown,
  useRenownProfile,
  useSelectedDriveSafe,
  useUser,
  getDriveName,
} from "@powerhousedao/reactor-browser";
import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";
import type { AnyRouter } from "@tanstack/react-router";
import { useRouter, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useOpenRenownLogin } from "../hooks/use-renown-login.js";
import type { NavRouteEntry } from "@powerhousedao/connect-core/router";
import { useNavRoutes } from "@powerhousedao/connect-core/router";
import { DriveIcon } from "@powerhousedao/connect/components/shared";
import { ErrorBoundary } from "@powerhousedao/connect/components/shared";
import { useVisibleDrives } from "../pages/use-drive-auth-gate.js";
import { useAppDriveBadge } from "../drive-badge.js";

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
      {drives?.map((drive) => (
        <DriveSidebarItem
          key={drive.header.id}
          drive={drive}
          active={selectedDrive?.header.id === drive.header.id}
        />
      ))}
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

/** Connect's sidebar: drives, nav routes, settings and the user. */
export function Sidebar({ extraItems, collapsed }: SidebarProps = {}) {
  const user = useUser();
  const openLogin = useOpenRenownLogin();
  const connectDebug =
    typeof localStorage !== "undefined" &&
    localStorage.getItem("CONNECT_DEBUG") === "true";

  // A stored sign-in can predate what Renown sends now, so ask when it does.
  const loaded = useRenownProfile(
    user?.profile?.avatarUrl ? undefined : user?.address,
  );
  const profile = user?.profile?.avatarUrl ? user.profile : loaded;
  const userName =
    profile?.name ||
    user?.ens?.name ||
    profile?.username ||
    user?.profile?.username ||
    undefined;
  const avatarUrl =
    profile?.avatarUrl ||
    profile?.userImage ||
    user?.profile?.userImage ||
    user?.ens?.avatarUrl ||
    undefined;

  const settingsLink = useLinkProps({ settings: true });

  // Renown has no page for an address without a profile.
  const renownUrl = useRenown()?.baseUrl.replace(/\/+$/, "");
  const profileUrl =
    renownUrl && user?.address && profile
      ? `${renownUrl}/profile/${user.address}`
      : "";

  return (
    <ConnectTooltipProvider>
      <ConnectSidebar
        id="sidebar"
        data-collapsed={collapsed ? "" : undefined}
        onClick={() => setSelectedDrive(undefined)}
        onClickSettings={settingsLink.onClick}
        settingsHref={settingsLink.href}
        settingsCurrent={settingsLink["aria-current"]}
        address={user?.address}
        onLogin={openLogin}
        onDisconnect={() => {
          void logout();
        }}
        ensName={userName}
        avatarUrl={avatarUrl}
        profileUrl={profileUrl}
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
