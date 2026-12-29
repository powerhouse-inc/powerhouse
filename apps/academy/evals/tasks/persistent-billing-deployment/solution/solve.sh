#!/bin/bash
set -euo pipefail
cd /app/project
cp -R /solution/files/. .
npm pkg set 'scripts.billing:package=ph-cli build && npm pack --offline --silent'
