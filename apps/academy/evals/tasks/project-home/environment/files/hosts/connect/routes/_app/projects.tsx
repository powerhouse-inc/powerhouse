import { createFileRoute } from "@tanstack/react-router";
import { ProjectOverview } from "../-projects.js";

export const Route = createFileRoute("/_app/projects")({
  component: () => <ProjectOverview />,
});
