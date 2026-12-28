#!/bin/bash
set -eu
cd /app/project
pnpm exec ph-cli generate piece billing --id @ledger/piece-billing --auth none --skip-install
cp /solution/files/*.ts pieces/billing/
