#!/bin/bash
set -eu
bash /solution/oracle.sh
sed -i 's/{{steps.review.output.body.decision}}/Approve/' /app/project/expenses/decision.ts
