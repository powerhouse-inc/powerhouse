#!/bin/bash
# Wrong: writes version 2 and its upgrade but skips `ph generate
# document-model --all`. The project's `documentModels` still lists only
# `ReadingList`, now version 2, so a host gets no version 1 to read the
# existing lists with. tsc, the tests and `ph model check` all pass.
set -euo pipefail
cd /app/project
cp -R document-models/reading-list/v1 document-models/reading-list/v2
cp -R /solution/files/. .
grep -q 'export const documentModels = \[codeFirstSource0.ReadingList\] as const;' \
  document-models/document-models.ts
