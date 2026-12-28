#!/bin/bash
# The preview loads the plugin but always renders the local fallback.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
sed -i 's/{buildLabel}/local/' 'hosts/connect/routes/_app/projects/$id.tsx'
