#!/bin/bash
set -eu
bash /solution/oracle.sh
# Source tests still import the action, but the package no longer offers it.
sed -i 's/actions: \[billTime\]/actions: []/' /app/project/pieces/billing/index.ts
