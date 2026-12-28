#!/bin/bash
set -eu
bash /solution/oracle.sh
# Whole-cent results cannot distinguish the two rounding errors.
sed -i 's/8009, 133/8040, 134/; s/8010, 134/8100, 135/' /app/project/pieces/billing/billing.test.ts
