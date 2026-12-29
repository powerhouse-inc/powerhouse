#!/bin/bash
# Wrong: the route and sidebar exist but the page renders nothing.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
cat >hosts/connect/routes/_app/reading-lists.tsx <<'TSX'
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/reading-lists")({
  staticData: { nav: { label: "Reading Lists", order: 10 } },
  component: () => null,
});
TSX
