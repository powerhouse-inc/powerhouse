#!/bin/bash
set -eu
bash /solution/oracle.sh
sed -i 's/ttlSeconds: 300/ttlSeconds: 3600/' /app/project/processors/courier/register.ts
