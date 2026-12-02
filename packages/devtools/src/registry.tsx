import { Bot, LayoutDashboard } from "lucide-react";
import { BUILD_GROUP, BUILD_PANELS } from "./panels/build-panels.js";
import { ProjectProvider, useProject } from "./project/provider.js";
import { AgentsPage } from "./panels/agents/agents-page.js";
import { OverviewPage } from "./panels/overview/overview-page.js";
import type { Registry } from "./shell/registry.js";

function useProjectUnavailable(): string | undefined {
  const project = useProject();
  return project.state === "unavailable" ? project.message : undefined;
}

/** The panels DevTools has, over the project the dev server reads. */
export const REGISTRY: Registry = {
  groups: [{ id: "project", label: "Project" }, BUILD_GROUP],
  panels: [
    {
      id: "overview",
      title: "Overview",
      icon: LayoutDashboard,
      group: "project",
      tabs: [{ id: "overview", title: "Overview", component: OverviewPage }],
    },
    {
      id: "agents",
      title: "Agents",
      icon: Bot,
      group: "project",
      tabs: [{ id: "agents", title: "Agents", component: AgentsPage }],
    },
    ...BUILD_PANELS,
  ],
  Provider: ProjectProvider,
  useUnavailable: useProjectUnavailable,
};
