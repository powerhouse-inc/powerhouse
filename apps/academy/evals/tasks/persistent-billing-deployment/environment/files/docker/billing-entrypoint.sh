#!/bin/sh
set -eu
exec node_modules/.bin/ph-cli run switchboard --port "$PORT" --strictPort
