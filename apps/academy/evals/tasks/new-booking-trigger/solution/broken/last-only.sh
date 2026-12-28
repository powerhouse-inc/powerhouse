#!/bin/bash
set -eu
bash /solution/oracle.sh
# Suppress only the last booking, losing longer overlaps.
sed -i 's/row.sequence > cursor/row.sequence !== cursor/' /app/project/pieces/scheduling/new-booking.ts
