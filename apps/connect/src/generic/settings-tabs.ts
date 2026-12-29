import type {
  ConnectRoutes,
  ConnectSettingsTab,
} from "@powerhousedao/connect-core/router";
import type { AnyRoute, AnyRouter } from "@tanstack/react-router";
import { createRoute, redirect } from "@tanstack/react-router";
import {
  Activity,
  Bot,
  CircleHelp,
  CircleUser,
  Database,
  HardDrive,
  KeyRound,
  Package,
} from "lucide-react";
import {
  accessTokensEnabled,
  aiAssistantEnabled,
  settingsTab,
} from "./settings/tabs.js";

const tab = (settings: ConnectSettingsTab) => ({ staticData: { settings } });

/** The generic plugin's settings tabs by path: each tab's route options, which a
 * project file at that path spreads to replace the tab's view. */
export const genericSettingsTabs = {
  account: tab({
    label: "Account",
    group: "you",
    order: 10,
    icon: CircleUser,
  }),
  "ai-assistant": tab({
    label: "AI Assistant",
    order: 60,
    icon: Bot,
    enabled: aiAssistantEnabled,
  }),
  "package-manager": tab({
    label: "Packages",
    order: 10,
    icon: Package,
  }),
  "access-tokens": tab({
    label: "Access Tokens",
    order: 30,
    icon: KeyRound,
    enabled: accessTokensEnabled,
  }),
  drives: tab({ label: "Drives", order: 5, icon: HardDrive }),
  diagnostics: tab({
    label: "Diagnostics",
    group: "developer",
    order: 70,
    icon: Activity,
  }),
  storage: tab({
    label: "Storage",
    group: "developer",
    order: 80,
    icon: Database,
  }),
  about: tab({
    label: "About",
    group: "developer",
    order: 90,
    icon: CircleHelp,
  }),
};

type GenericSettingsTab = keyof typeof genericSettingsTabs;

const VIEWS: Record<GenericSettingsTab, Parameters<typeof settingsTab>[0]> = {
  account: "Account",
  "ai-assistant": "AiAssistant",
  "package-manager": "ConnectPackageManager",
  "access-tokens": "AccessTokens",
  drives: "Drives",
  diagnostics: "Diagnostics",
  storage: "Storage",
  about: "About",
};

/** Danger Zone became Drives and Storage; links to it still work. */
const DANGER_ZONE = "danger-zone";

/** The generic settings tabs, under the settings route. */
export function settingsTabRoutes({ settingsRoute }: ConnectRoutes) {
  const tabs = Object.entries(genericSettingsTabs).map(([path, options]) =>
    createRoute({
      getParentRoute: () => settingsRoute,
      path,
      ...options,
      component: settingsTab(VIEWS[path as GenericSettingsTab]),
    }),
  ) as AnyRoute[];
  const dangerZone = createRoute({
    getParentRoute: () => settingsRoute,
    path: DANGER_ZONE,
    beforeLoad: () => {
      // oxlint-disable-next-line typescript/only-throw-error -- router control flow
      throw redirect<AnyRouter>({
        to: `${settingsRoute.fullPath}/drives`,
        replace: true,
        state: true,
      });
    },
  }) as unknown as AnyRoute;
  return [...tabs, dangerZone];
}
