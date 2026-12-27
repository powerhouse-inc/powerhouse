import { Icon } from "@powerhousedao/design-system";
import {
  SETTINGS_PATH,
  useLinkProps,
  usePHNavigation,
} from "@powerhousedao/reactor-browser";
import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Suspense, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { twMerge } from "tailwind-merge";
import type { SettingsTabEntry } from "@powerhousedao/connect-core/router";
import {
  keepOpenedFrom,
  SETTINGS_GROUPS,
  SETTINGS_PHONE_QUERY,
  SETTINGS_ROUTE_ID,
  useSettingsTabs,
} from "@powerhousedao/connect-core/router";

function SettingsTabLink({ tab }: { tab: SettingsTabEntry }) {
  const link = useLinkProps({ settings: tab.id });
  const TabIcon = tab.icon;
  const current = link["aria-current"] === "page";
  return (
    <a
      {...link}
      className={twMerge(
        "flex h-12 shrink-0 items-center gap-x-3 rounded-md px-3 text-left whitespace-nowrap text-foreground md:h-9 md:w-48 md:gap-x-2",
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
      <span className="flex-1">{tab.label}</span>
      <ChevronRight size={16} className="text-muted-foreground md:hidden" />
    </a>
  );
}

/**
 * The settings page: its tabs, in groups, beside the open one. On a phone it
 * is either the list of tabs, at bare /settings, or the open tab.
 */
export function SettingsPage() {
  const { t } = useTranslation();
  const tabs = useSettingsTabs();
  const navigation = usePHNavigation();
  const openRouteId = useRouterState({
    select: (state) => state.matches.at(-1)?.routeId as string | undefined,
  });
  const isList = openRouteId === SETTINGS_ROUTE_ID;
  const openTab = tabs.find((tab) => tab.routeId === openRouteId);

  // A phone turned to a wide screen has room for a tab beside the list.
  const first = tabs.at(0)?.id;
  useEffect(() => {
    if (!isList || !first) return;
    const phone = window.matchMedia(SETTINGS_PHONE_QUERY);
    const openFirst = () => {
      if (!phone.matches)
        navigation.open({ settings: first }, { replace: true });
    };
    phone.addEventListener("change", openFirst);
    return () => phone.removeEventListener("change", openFirst);
  }, [isList, first, navigation]);

  // Back to where settings was opened from, else home.
  const close = () => {
    if (navigation.closeOpened?.()) return;
    navigation.open(undefined, { replace: true });
  };
  return (
    <div className="flex h-full flex-col bg-background">
      <div className="flex items-center gap-2 border-b border-border p-4">
        {!isList && (
          <Link
            to={SETTINGS_PATH as string}
            search
            state={keepOpenedFrom}
            aria-label="All settings"
            className="-ml-1 flex size-6 items-center justify-center text-foreground md:hidden"
          >
            <ChevronLeft size={22} />
          </Link>
        )}
        <h1 className="flex-1 truncate text-xl font-semibold text-foreground">
          <span className={isList ? undefined : "hidden md:inline"}>
            {t("modals.connectSettings.title")}
          </span>
          {!isList && (
            <span className="md:hidden">
              {openTab?.label ?? t("modals.connectSettings.title")}
            </span>
          )}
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
      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Settings"
          className={twMerge(
            "w-full shrink-0 flex-col gap-5 overflow-y-auto p-3 md:flex md:w-auto md:pt-6",
            isList ? "flex" : "hidden",
          )}
        >
          {SETTINGS_GROUPS.map((group) => {
            const listed = tabs.filter((tab) => tab.group === group.id);
            if (listed.length === 0) return null;
            return (
              <div
                key={group.id}
                role="group"
                aria-label={group.label}
                className="flex flex-col gap-1"
              >
                <p
                  aria-hidden
                  className="px-3 pb-1 text-xs font-medium text-muted-foreground"
                >
                  {group.label}
                </p>
                {listed.map((tab) => (
                  <SettingsTabLink key={tab.id} tab={tab} />
                ))}
              </div>
            );
          })}
        </nav>
        <main
          className={twMerge(
            "min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-background p-4 md:flex md:border-l md:border-border md:p-6",
            isList ? "hidden" : "flex",
          )}
        >
          <Suspense name="SettingsTab">
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
