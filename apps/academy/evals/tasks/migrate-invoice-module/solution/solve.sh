#!/bin/bash
set -euo pipefail
cd /app/project
pnpm exec ph-cli migrate --document-model invoice --subgraph billing
pnpm exec ph-cli generate editor --name "Invoice Editor" --document-type project/invoice
cp -R /solution/files/. .
