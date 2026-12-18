#!/bin/bash
# Oracle: add UPDATE_BOOK to the books module, with a test. It sets a field
# only when the input's value is neither null nor undefined.
set -euo pipefail
cd /app/project
cp -R /solution/files/. .
