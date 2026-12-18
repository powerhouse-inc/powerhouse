#!/bin/bash
# Wrong: puts the route file in hosts/connect/routes/, outside `_app/`, as a
# full page. It renders without Connect's layout, so the sidebar, and the nav
# item the route declares, never show.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
routes=hosts/connect/routes
mv "$routes/_app/reading-lists.tsx" "$routes/reading-lists.tsx"
rmdir "$routes/_app"
sed -i 's|createFileRoute("/_app/reading-lists")|createFileRoute("/reading-lists")|' "$routes/reading-lists.tsx"
grep -q 'createFileRoute("/reading-lists")' "$routes/reading-lists.tsx"
