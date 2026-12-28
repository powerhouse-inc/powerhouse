import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/projects/$id")({
  component: Project,
});

function Project() {
  const { id } = Route.useParams();
  const { other } = Route.useSearch();
  return (
    <section>
      <h1>Project {id}</h1>
      {other && (
        <Link to="/milestones/$id" params={{ id: other }}>
          Linked milestone
        </Link>
      )}
    </section>
  );
}
