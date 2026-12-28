#!/bin/bash
set -eu
bash /solution/oracle.sh
# Each retry appends another arrival to the same work order.
sed -i '/dedupe:/d' /app/project/processors/courier/register.ts
