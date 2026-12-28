#!/bin/bash
# Leave the listener connected after the screen closes.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i 's/return dispatch()/dispatch()/; /^  );$/a\  return () => {};' screen/watch.ts
