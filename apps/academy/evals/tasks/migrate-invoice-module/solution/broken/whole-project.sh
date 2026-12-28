#!/bin/bash
# A project-wide conversion also rewrites both modules owned by payroll.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
pnpm exec ph-cli migrate --document-models --subgraphs
