#!/bin/bash
set -euo pipefail
cd /app/project
node tools/create-project.mjs depot-dispatch
cd depot-dispatch
cp -R ../supply/work-order document-models/
node_modules/.bin/ph-cli generate document-model --all
cp /solution/files/README.md .
