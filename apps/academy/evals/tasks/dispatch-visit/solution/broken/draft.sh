#!/bin/bash
set -eu
bash /solution/oracle.sh
# The preview works, but dispatch cannot fire a draft.
sed -i '/actions.publishWorkflow/d; /actions.setWorkflowStatus/d' /app/project/dispatch/workflow.ts
