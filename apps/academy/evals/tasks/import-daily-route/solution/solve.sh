#!/bin/bash
set -euo pipefail
cd /app/project
url=http://localhost:7478/graphql
created=$(pnpm exec ph-cli mutate --create dispatch/route --parent "${DEPOT:-west}" --name "Tuesday AM" --url "$url" --json)
id=$(node -p 'JSON.parse(process.argv[1]).documentId' "$created")
# Document IDs may start with a dash.
pnpm exec ph-cli mutate --actions "${STOPS:-stops.json}" --json=true --url "$url" -- "$id"
