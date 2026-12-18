#!/bin/bash
# Oracle: replace the scaffold's body with a list of the books and a form that
# dispatches ADD_BOOK, each in its own component under components/.
set -euo pipefail
cd /app/project
cp -R /solution/files/. .
