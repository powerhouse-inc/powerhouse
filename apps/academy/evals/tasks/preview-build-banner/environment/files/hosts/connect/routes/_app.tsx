import { ContentOutlet } from "@powerhousedao/connect-core/router";
import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/_app")({
  component: ProjectShell,
});

function ProjectShell() {
  return (
    <div className="flex">
      <nav aria-label="Projects" className="project-rail">
        <Link to="/">Home</Link>
        <Link to="/settings/appearance">Settings</Link>
      </nav>
      <main>
        <ContentOutlet />
      </main>
    </div>
  );
}
