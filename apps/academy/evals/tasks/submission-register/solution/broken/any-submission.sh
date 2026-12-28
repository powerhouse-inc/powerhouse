#!/bin/bash
set -eu
bash /solution/oracle.sh
# A submitted agenda also starts a proposal run.
sed -i 's@documentType: "grants/proposal", @@' /app/project/grants/workflow.ts
