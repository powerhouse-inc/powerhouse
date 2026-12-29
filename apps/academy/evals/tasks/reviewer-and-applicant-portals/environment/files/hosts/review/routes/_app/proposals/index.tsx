import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/proposals/")({
  staticData: { nav: { label: "Review queue", order: 10 } },
  component: Proposals,
});

function Proposals() {
  return (
    <section>
      <h1>Review queue</h1>
      <Link to="/proposals/$id" params={{ id: "pond-12" }}>
        Restore the pond
      </Link>
    </section>
  );
}
