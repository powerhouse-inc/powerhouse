#!/bin/sh
set -eu
export PH_REACTOR_DATABASE_URL="$BILLING_HISTORY_URL"
export DATABASE_URL="$BILLING_REPORT_URL"
exec node_modules/.bin/ph-cli run switchboard --port "$PORT" --strictPort
