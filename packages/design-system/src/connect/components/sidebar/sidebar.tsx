import { Sidebar, SidebarPanel } from "#design-system";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { HTMLAttributes, ReactNode } from "react";
import { useEffect, useState } from "react";
import type { ConnectSidebarFooterProps } from "./sidebar-footer.js";
import { ConnectSidebarFooter } from "./sidebar-footer.js";
import type { ConnectSidebarHeaderProps } from "./sidebar-header.js";
import { ConnectSidebarHeader } from "./sidebar-header.js";
import { SidebarHome } from "./sidebar-home.js";

/**
 * What the sidebar is on a phone. "top": a row above the page, whose title
 * opens the items. "dock": the items in a row under the page. "none": nothing.
 */
export type SidebarPhoneForm = "top" | "dock" | "none";

export interface ConnectSidebarProps
  extends
    HTMLAttributes<HTMLElement>,
    ConnectSidebarHeaderProps,
    ConnectSidebarFooterProps {
  maxWidth?: string;
  minWidth?: string;
  headerContent?: ReactNode;
  loadingUser?: boolean;
  onLogin: (() => void) | undefined;
  onDisconnect: (() => void) | undefined;
  profileUrl?: string;
  /** Opens home, from the logo. */
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  /** Home is what shows. */
  homeCurrent?: boolean;
  phone?: SidebarPhoneForm;
  /** What shows, for the row on a phone. */
  phoneTitle?: string;
  phoneIcon?: ReactNode;
  /** Off, the title is only a title: its items are on the page already. */
  phoneItems?: boolean;
  /** The dock gives its room to what is being read. */
  slim?: boolean;
  onGrow?: () => void;
}

export const ConnectSidebar: React.FC<ConnectSidebarProps> = ({
  onClick,
  homeCurrent,
  address,
  ensName,
  avatarUrl,
  headerContent,
  onClickSettings,
  settingsHref,
  settingsCurrent,
  maxWidth = "304px",
  minWidth = "64px",
  onLogin,
  onDisconnect,
  profileUrl,
  showDebug,
  onDebugClick,
  loadingUser: _loadingUser,
  phone = "top",
  phoneTitle,
  phoneIcon,
  phoneItems = true,
  slim = false,
  onGrow,
  children,
  ...props
}) => {
  const [open, setOpen] = useState(false);
  const isOpen = open && phone === "top";
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen]);

  const title = (
    <>
      {phoneIcon && (
        <span className="flex shrink-0 [&_img]:size-7 [&_svg]:size-7">
          {phoneIcon}
        </span>
      )}
      {/* Drawn, not written: beside a page it would be hidden text, which a
          search for the drive's name finds. */}
      <span
        aria-hidden
        data-label={phoneTitle}
        className="truncate text-lg font-bold tracking-tight before:content-[attr(data-label)]"
      />
    </>
  );

  return (
    // AppLayout puts it above or under the page on a phone, however it's wrapped.
    <Sidebar
      {...props}
      data-connect-sidebar=""
      data-phone={phone}
      data-open={isOpen ? "" : undefined}
      data-slim={slim ? "" : undefined}
      maxWidth={maxWidth}
      minWidth={minWidth}
      className={
        "group/connect relative items-stretch border-r border-sidebar-border max-sm:border-r-0 max-sm:data-[phone=dock]:border-t max-sm:data-[phone=none]:hidden max-sm:data-[phone=top]:z-30 max-sm:data-[phone=top]:items-center max-sm:data-[phone=top]:border-b max-sm:data-[phone=top]:pt-[env(safe-area-inset-top)] max-sm:data-[phone=top]:pb-0 " +
        (props.className ?? "")
      }
    >
      <div className="flex shrink-0 flex-col items-center pt-2 max-sm:pt-0 max-sm:group-data-slim/connect:hidden!">
        <SidebarHome
          onClick={
            onClick &&
            ((event) => {
              setOpen(false);
              onClick(event);
            })
          }
          current={homeCurrent}
          className="max-sm:size-14"
        />
        <span
          aria-hidden
          className="my-1.5 h-px w-8 bg-sidebar-border max-sm:hidden"
        />
      </div>

      {phone === "top" && (
        <div className="flex h-14 min-w-0 flex-1 items-center sm:hidden">
          {phoneTitle && phoneItems ? (
            <button
              type="button"
              aria-expanded={isOpen}
              aria-label={`${phoneTitle}, switch`}
              className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setOpen(!isOpen)}
            >
              {title}
              <ChevronDown
                size={18}
                className="shrink-0 text-muted-foreground transition-transform duration-200 group-data-open/connect:rotate-180 motion-reduce:transition-none"
              />
            </button>
          ) : (
            <h1
              aria-label={phoneTitle}
              className="flex min-w-0 items-center gap-2"
            >
              {title}
            </h1>
          )}
        </div>
      )}

      {isOpen && (
        <button
          type="button"
          aria-label="Close"
          tabIndex={-1}
          // Fixed, or the page behind could scroll to its end. Without a `top` it
          // starts where it stands, which the margin moves below the row.
          className="fixed inset-x-0 mt-[calc(3.5rem+1px)] h-dvh touch-none self-start bg-black/50 transition-opacity duration-200 motion-reduce:transition-none sm:hidden starting:opacity-0"
          onClick={() => setOpen(false)}
        />
      )}
      <SidebarPanel
        // An item opens something, which is what to see next.
        onClick={() => setOpen(false)}
        className="motion-reduce:transition-none max-sm:group-data-open/connect:block! max-sm:group-data-slim/connect:hidden! max-sm:group-data-[phone=dock]/connect:flex max-sm:group-data-[phone=dock]/connect:overflow-x-auto max-sm:group-data-[phone=dock]/connect:overflow-y-hidden max-sm:group-data-[phone=top]/connect:absolute max-sm:group-data-[phone=top]/connect:inset-x-0 max-sm:group-data-[phone=top]/connect:top-full max-sm:group-data-[phone=top]/connect:hidden max-sm:group-data-[phone=top]/connect:max-h-[70dvh] max-sm:group-data-[phone=top]/connect:overscroll-contain max-sm:group-data-[phone=top]/connect:rounded-b-3xl max-sm:group-data-[phone=top]/connect:bg-sidebar max-sm:group-data-[phone=top]/connect:p-3 max-sm:group-data-[phone=top]/connect:shadow-2xl max-sm:group-data-[phone=top]/connect:transition-[opacity,translate] max-sm:group-data-[phone=top]/connect:duration-200 max-sm:starting:group-data-[phone=top]/connect:-translate-y-3 max-sm:starting:group-data-[phone=top]/connect:opacity-0"
      >
        <ConnectSidebarHeader className="max-sm:hidden">
          {headerContent}
        </ConnectSidebarHeader>
        <nav
          aria-label="Drives and pages"
          className="flex flex-col items-stretch gap-1 px-2 pb-2 max-sm:group-data-[phone=dock]/connect:flex-row max-sm:group-data-[phone=dock]/connect:items-center max-sm:group-data-[phone=dock]/connect:py-1 max-sm:group-data-[phone=top]/connect:grid max-sm:group-data-[phone=top]/connect:grid-cols-4 max-sm:group-data-[phone=top]/connect:px-0 max-sm:group-data-[phone=top]/connect:pb-0"
        >
          {children}
        </nav>
      </SidebarPanel>
      {phone === "dock" && slim && (
        <button
          type="button"
          aria-label="Show drives"
          className="flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground sm:hidden"
          onClick={onGrow}
        >
          <span className="truncate">{phoneTitle}</span>
          <ChevronUp size={14} />
        </button>
      )}
      <ConnectSidebarFooter
        className="max-sm:py-0 max-sm:pr-3 max-sm:pl-2 max-sm:group-data-[phone=dock]/connect:hidden"
        address={address}
        ensName={ensName}
        avatarUrl={avatarUrl}
        onClickSettings={onClickSettings}
        settingsHref={settingsHref}
        settingsCurrent={settingsCurrent}
        onLogin={onLogin}
        onDisconnect={onDisconnect}
        profileUrl={profileUrl}
        showDebug={showDebug}
        onDebugClick={onDebugClick}
      />
    </Sidebar>
  );
};
