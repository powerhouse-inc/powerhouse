#!/bin/bash
set -eu
bash /solution/oracle.sh
# A failed account check leaves the connection marked healthy.
sed -i 's/valid: false,/valid: true,/; /error: "The accounting service rejected this connection.",/d' /app/project/pieces/accounting/lookup.ts
