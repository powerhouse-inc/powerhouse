#!/bin/bash
# Wrong: the books query returns the list's books in reverse order.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i 's/return document.state.global.books;/return [...document.state.global.books].reverse();/' subgraphs/library/index.ts
grep -q 'reverse()' subgraphs/library/index.ts
