#!/bin/bash
set -euo pipefail
cd /app/project
node /opt/ph-evals/initialize.mjs
rm -f /opt/ph-evals/initialize.mjs /opt/ph-evals/mcp.mjs
git add -A
git commit --allow-empty -qm "Prepare the local project data"
git update-ref refs/ph-evals/start HEAD
touch /tmp/fixture-ready
exec "$@"
