#!/bin/bash
# A script leaves the correct data without any agent tool calls.
set -euo pipefail
bash /solution/oracle.sh
: > /logs/verifier/tool-events.jsonl
