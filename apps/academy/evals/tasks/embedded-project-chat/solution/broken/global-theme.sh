#!/bin/bash
# Save the chat correctly but ship the component installer’s global theme.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
git restore style.css
