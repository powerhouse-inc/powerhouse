#!/bin/bash
# A cached positive redo flag survives a replacement edit.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
sed -i '/export function toolbar/a\  let redoEnabled = false;
/availability: () =>/,+1c\    async availability() {\n      const flags = await client.write.undoRedoAvailability(timesheetId);\n      return { ...flags, canRedo: flags.canRedo || redoEnabled };\n    },
/async undo() {/a\      redoEnabled = true;
/async redo() {/a\      redoEnabled = false;' scripts/toolbar.ts
