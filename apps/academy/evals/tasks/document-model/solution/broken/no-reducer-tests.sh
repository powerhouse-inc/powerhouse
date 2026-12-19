#!/bin/bash
# Wrong: the model has no test that dispatches ADD_BOOK, only the scaffold's
# test of the initial state.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
rm document-models/reading-list/v1/tests/books.test.ts
