import { SidebarFooter } from "#design-system";
import type { ComponentProps } from "react";
import { twMerge } from "tailwind-merge";
import type { AccountMenuProps } from "../account-menu/account-menu.js";
import { AccountMenu } from "../account-menu/account-menu.js";

export interface ConnectSidebarFooterProps
  extends ComponentProps<typeof SidebarFooter>, AccountMenuProps {}

/** The person, whose menu holds what is theirs: profile, settings, theme. */
export const ConnectSidebarFooter: React.FC<ConnectSidebarFooterProps> = ({
  address,
  ensName,
  avatarUrl,
  profileUrl,
  className,
  onLogin,
  onDisconnect,
  onClickSettings,
  settingsHref,
  settingsCurrent,
  showDebug,
  onDebugClick,
  ...props
}) => (
  <SidebarFooter
    {...props}
    className={twMerge("flex justify-center py-3", className)}
  >
    <AccountMenu
      address={address}
      ensName={ensName}
      avatarUrl={avatarUrl}
      profileUrl={profileUrl}
      onLogin={onLogin}
      onDisconnect={onDisconnect}
      onClickSettings={onClickSettings}
      settingsHref={settingsHref}
      settingsCurrent={settingsCurrent}
      showDebug={showDebug}
      onDebugClick={onDebugClick}
    />
  </SidebarFooter>
);
