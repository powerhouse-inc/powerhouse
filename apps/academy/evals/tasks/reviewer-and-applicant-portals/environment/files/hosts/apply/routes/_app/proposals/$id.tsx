import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/proposals/$id")({
  component: Proposal,
});

function Proposal() {
  const { id } = Route.useParams();
  return <h1>Proposal {id}</h1>;
}
