// The settings page: its tabs are the /settings route's children with `staticData.settings`.
import {
  OPENED_FROM_STATE_KEY,
  SETTINGS_PATH,
  subscribePHStore,
  type PHStore,
} from "@powerhousedao/reactor-browser";
import type {
  AnyRoute,
  AnyRouter,
  HistoryState,
  StaticDataRouteOption,
} from "@tanstack/react-router";
import { notFound, redirect, useRouter } from "@tanstack/react-router";
import type { ComponentType } from "react";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useRoutesById } from "./route-tree.js";
import type { ConnectRouterContext } from "./drive-route-loader.js";
import { appTitle } from "./titles.js";

/** The groups of the settings page, in order. */
export const SETTINGS_GROUPS = [
  { id: "you", label: "You" },
  { id: "workspace", label: "Workspace" },
  { id: "developer", label: "Developer" },
] as const;

export type SettingsGroupId = (typeof SETTINGS_GROUPS)[number]["id"];

/** A settings tab, as a child route of /settings declares it in `staticData`. */
export type ConnectSettingsTab = {
  label: string;
  /** Where the tab is listed; `workspace` when absent. */
  group?: SettingsGroupId;
  /** Ascending within the group; Connect's own tabs use multiples of 10. */
  order: number;
  icon?: ComponentType<{ size?: number; className?: string }>;
  /** Marks the tab as destructive, e.g. the danger zone. */
  destructive?: boolean;
  /** Hidden, and redirected away from, when this returns false. */
  enabled?: (context: ConnectRouterContext) => boolean;
};

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    settings?: ConnectSettingsTab;
  }
}

/** The settings layout route's id. */
export const SETTINGS_ROUTE_ID = `/_app${SETTINGS_PATH}`;

// Structural, not the router's match union: route options typed with it are circular.
type SettingsMatch = { routeId: string; staticData: StaticDataRouteOption };

/** A listed tab: its id is its path below /settings. */
export type SettingsTabEntry = ConnectSettingsTab & {
  id: string;
  group: SettingsGroupId;
  routeId: string;
  to: string;
};

const groupRank = ({ group }: SettingsTabEntry) =>
  SETTINGS_GROUPS.findIndex(({ id }) => id === group);

/** The enabled tabs below `settingsRoute`, by group and order. */
export function settingsTabsOf(
  settingsRoute: AnyRoute,
  context: ConnectRouterContext,
): SettingsTabEntry[] {
  const children = (settingsRoute.children ?? []) as AnyRoute[];
  const prefix = `${settingsRoute.fullPath}/`;
  return children
    .flatMap((route) => {
      const tab = (
        route.options as { staticData?: { settings?: ConnectSettingsTab } }
      ).staticData?.settings;
      if (!tab || tab.enabled?.(context) === false) return [];
      const { id: routeId, fullPath } = route as {
        id: string;
        fullPath: string;
      };
      const to = fullPath.replace(/\/$/, "");
      const group = tab.group ?? "workspace";
      return [{ ...tab, group, id: to.slice(prefix.length), routeId, to }];
    })
    .sort(
      (a, b) =>
        groupRank(a) - groupRank(b) ||
        a.order - b.order ||
        a.label.localeCompare(b.label),
    );
}

/** The settings tabs of `router`'s tree; empty without a settings route. */
export function settingsTabs(router: AnyRouter): SettingsTabEntry[] {
  const settingsRoute = router.routesById[SETTINGS_ROUTE_ID] as
    | AnyRoute
    | undefined;
  if (!settingsRoute) return [];
  return settingsTabsOf(
    settingsRoute,
    router.options.context as ConnectRouterContext,
  );
}

/** Calls `onChange` on any change of `store`; nothing for one it cannot watch. */
function watchStore(store: PHStore | undefined, onChange: () => void) {
  if (!store) return () => {};
  try {
    return subscribePHStore(store, onChange);
  } catch {
    // Not a store made by createPHStore (a test's plain object).
    return () => {};
  }
}

/**
 * The enabled settings tabs, in order. A tab's `enabled` may read the
 * router's store (Access Tokens: a switchboard found after boot to issue
 * them), so they are read again when it changes.
 */
export function useSettingsTabs() {
  const router = useRouter();
  const routesById = useRoutesById();
  const store = (
    router.options.context as Partial<ConnectRouterContext> | undefined
  )?.store;
  const subscribe = useCallback(
    (onChange: () => void) => watchStore(store, onChange),
    [store],
  );
  const enabled = () =>
    settingsTabs(router)
      .map((tab) => tab.id)
      .join("\n");
  const shown = useSyncExternalStore(subscribe, enabled, enabled);
  return useMemo(() => settingsTabs(router), [router, routesById, shown]);
}

/** Whether `matches` show a tab that may stay: not bare /settings, not a disabled tab. */
export function showsSettingsTab(
  matches: readonly SettingsMatch[],
  context: ConnectRouterContext,
) {
  const leaf = matches.at(-1);
  if (!leaf || leaf.routeId === SETTINGS_ROUTE_ID) return false;
  return leaf.staticData.settings?.enabled?.(context) !== false;
}

let routerSettingsRoute: AnyRoute | undefined;

/** The router's settings route: core's, or a project's override of it. */
export function setSettingsRoute(route?: AnyRoute) {
  routerSettingsRoute = route;
}

/** Whether the settings page shows its tab list or a tab, not both. */
export const SETTINGS_PHONE_QUERY = "(max-width: 767px)";

export const isSettingsPhone = () =>
  typeof window !== "undefined" &&
  window.matchMedia(SETTINGS_PHONE_QUERY).matches;

/** Sends bare /settings and a disabled tab to the first tab. On a phone bare
 * /settings is the list of tabs, so it stays. */
export function redirectToSettingsTab({
  matches,
  context,
}: {
  matches: readonly SettingsMatch[];
  context: ConnectRouterContext;
}): void {
  if (showsSettingsTab(matches, context)) return;
  if (matches.at(-1)?.routeId === SETTINGS_ROUTE_ID && isSettingsPhone())
    return;
  const first =
    routerSettingsRoute && settingsTabsOf(routerSettingsRoute, context).at(0);
  // oxlint-disable-next-line typescript/only-throw-error -- router control flow
  if (!first) throw notFound();
  // oxlint-disable-next-line typescript/only-throw-error -- router control flow
  throw redirect<AnyRouter>({ to: first.to, replace: true, state: true });
}

/** `Settings · <tab> · <app>`. */
export function settingsTitle(tabLabel: string | undefined, appName?: string) {
  return ["Settings", tabLabel, appTitle(appName)].filter(Boolean).join(" · ");
}

/** Makes closing settings go home, not back to an entry that may be gone,
 * e.g. a deleted drive. */
export function useForgetSettingsOpenedFrom() {
  const router = useRouter();
  return () =>
    router.navigate({
      to: ".",
      search: true,
      replace: true,
      resetScroll: false,
      state: (prev) =>
        ({ ...prev, [OPENED_FROM_STATE_KEY]: undefined }) as HistoryState,
    });
}

/** History state that keeps where the settings page was opened from. */
export function keepOpenedFrom(state: object) {
  const from: unknown = Reflect.get(state, OPENED_FROM_STATE_KEY);
  return { [OPENED_FROM_STATE_KEY]: from } as unknown as HistoryState;
}
