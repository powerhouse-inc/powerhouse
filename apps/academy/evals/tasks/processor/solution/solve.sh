#!/bin/bash
# Oracle: scaffold a relational processor for reading lists, then replace its
# example table with book_counts.
set -euo pipefail
cd /app/project
ph generate processor --name "Book Counts" --type relationalDb --document-types project/reading-list
rm processors/book-counts/processor.test.ts
cp -R /solution/files/. .
