import { Icon } from "@powerhousedao/design-system";
import { useLinkProps, usePHNavigation } from "@powerhousedao/reactor-browser";
import { Outlet } from "@tanstack/react-router";
import { Suspense, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { twMerge } from "tailwind-merge";
import type { SettingsTabEntry } from "@powerhousedao/connect-core/router";
import {
  SETTINGS_GROUPS,
  useSettingsTabs,
} from "@powerhousedao/connect-core/router";

function SettingsTabLink({ tab }: { tab: SettingsTabEntry }) {
  const link = useLinkProps({ settings: tab.id });
  const TabIcon = tab.icon;
  const current = link["aria-current"] === "page";
  const ref = useRef<HTMLSpanElement>(null);
  // On a phone the open tab can lie outside the row.
  useEffect(() => {
    if (current)
      ref.current?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [current]);
  return (
    <a
      {...link}
      className={twMerge(
        "flex h-9 shrink-0 items-center gap-x-2 rounded-md px-3 text-left whitespace-nowrap text-foreground md:w-48 md:pr-0",
        current ? "cursor-default bg-accent" : "hover:bg-accent",
        tab.destructive && "text-destructive",
      )}
    >
      {TabIcon && (
        <TabIcon
          size={16}
          className={tab.destructive ? "text-destructive" : undefined}
        />
      )}
      <span ref={ref}>{tab.label}</span>
    </a>
  );
}

/** The settings page: its tabs as links beside the open one. */
export function SettingsPage() {
  const { t } = useTranslation();
  const tabs = useSettingsTabs();
  const navigation = usePHNavigation();
  // Back to where settings was opened from, else home.
  const close = () => {
    if (navigation.closeOpened?.()) return;
    navigation.open(undefined, { replace: true });
  };
  return (
    <div className="flex h-full flex-col bg-background">
      <div className="flex items-center justify-between border-b border-border p-4">
        <h1 className="text-xl font-semibold text-foreground">
          {t("modals.connectSettings.title")}
        </h1>
        <button
          type="button"
          aria-label="Close"
          className="flex size-6 cursor-pointer items-center justify-center rounded-md text-foreground outline-none"
          onClick={close}
        >
          <Icon name="XmarkLight" size={24} />
        </button>
      </div>
      {/* On a phone the tabs are a row to scroll above the open one. */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <nav
          aria-label="Settings"
          className="flex shrink-0 flex-col gap-2 p-3 pb-0 md:pt-6 md:pb-3"
        >
          <div className="flex gap-1 overflow-x-auto [scrollbar-width:none] md:flex-col md:gap-5">
            {SETTINGS_GROUPS.map((group) => {
              const listed = tabs.filter((tab) => tab.group === group.id);
              if (listed.length === 0) return null;
              return (
                <div
                  key={group.id}
                  role="group"
                  aria-label={group.label}
                  className="flex gap-1 md:flex-col"
                >
                  <p
                    aria-hidden
                    className="hidden px-3 pb-1 text-xs font-medium text-muted-foreground md:block"
                  >
                    {group.label}
                  </p>
                  {listed.map((tab) => (
                    <SettingsTabLink key={tab.id} tab={tab} />
                  ))}
                </div>
              );
            })}
          </div>
        </nav>
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-background p-4 md:border-l md:border-border md:p-6">
          <Suspense name="SettingsTab">
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
