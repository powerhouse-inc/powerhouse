#!/bin/bash
# Oracle: scaffold the model, then replace the example items module with books.
set -euo pipefail
cd /app/project
ph generate document-model --name "Reading List"
rm document-models/reading-list/v1/modules/items.ts document-models/reading-list/v1/tests/items.test.ts
cp -R /solution/files/. .
