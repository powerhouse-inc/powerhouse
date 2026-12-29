#!/bin/bash
set -euo pipefail
cd /app/project
cp -R /solution/files/. .
npm pkg set 'scripts.field:build=ph-cli run connect build && ph-cli build'
