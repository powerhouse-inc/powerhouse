#!/bin/bash
# Oracle: declare EmptyTitle in errors.ts in place of the scaffold's example
# errors, list it in ADD_BOOK, throw it before the reducer changes the state,
# and test it.
set -euo pipefail
cd /app/project
cp -R /solution/files/. .
