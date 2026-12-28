#!/bin/bash
set -euo pipefail
cd /app/project
pnpm exec ph-cli migrate --document-models
cp -R /solution/files/. .
