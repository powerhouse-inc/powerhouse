#!/bin/bash
# Oracle: copy v1 to v2, require a year on books and in ADD_BOOK, write the
# upgrade that gives existing books year 0, register version 2 as the latest,
# and regenerate the project's exports.
set -euo pipefail
cd /app/project
cp -R document-models/reading-list/v1 document-models/reading-list/v2
cp -R /solution/files/. .
ph generate document-model --all
