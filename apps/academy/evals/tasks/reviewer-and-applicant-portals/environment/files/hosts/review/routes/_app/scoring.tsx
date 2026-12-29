import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/scoring")({
  staticData: { nav: { label: "Scoring", order: 20 } },
  component: () => <h1>Proposal scoring</h1>,
});
