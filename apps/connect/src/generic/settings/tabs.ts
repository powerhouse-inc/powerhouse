import { getRuntimeConfig } from "@powerhousedao/connect-core/runtime-config";
import type { ConnectRouterContext } from "@powerhousedao/connect-core/router";
import { lazyRouteComponent } from "@tanstack/react-router";
import type * as SettingsModule from "./index.js";

/** Whether the AI assistant is configured. Not connect.config, which a project
 * route importing the tabs would evaluate before the config loads. */
export const aiAssistantEnabled = () =>
  getRuntimeConfig().connect.ai?.assistantEnabled ?? false;

/** Whether a switchboard this Connect is configured for issues access tokens
 * (found after boot, so the tabs are read again when it is). */
export const accessTokensEnabled = ({ store }: ConnectRouterContext) =>
  (store.accessTokens?.hosts.length ?? 0) > 0;

// Loaded with the settings page, not with the app; the router preloads it on intent.
const settings = () => import("./index.js");

/** Connect's settings page around the shown tab. */
export const SettingsPage = lazyRouteComponent(settings, "SettingsPage");

/** One of Connect's settings tabs. */
export function settingsTab(
  name: Exclude<keyof typeof SettingsModule, "SettingsPage">,
) {
  return lazyRouteComponent(settings, name);
}
