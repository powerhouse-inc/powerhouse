import { createFileRoute } from "@tanstack/react-router";
import { coreRouteOptions, coreView } from "@powerhousedao/connect-core/router";

/** The tab's options: its entry in the settings page. */
export const options = coreRouteOptions({
  staticData: {
    settings: { label: "Appearance", order: 30, group: "you" as const },
  },
});

// The theme.
export const Route = createFileRoute("/_app/settings/appearance")({
  ...options,
  // Core routes stay in the main chunk when a project build splits its routes.
  codeSplitGroupings: [],
  component: coreView("AppearanceTab"),
});
