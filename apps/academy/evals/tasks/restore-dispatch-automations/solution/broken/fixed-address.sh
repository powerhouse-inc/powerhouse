#!/bin/bash
set -eu
bash /solution/oracle.sh
sed -i '/^              drive: {$/,/^              },$/c\              drive: "http://localhost:7478/d/automations",' /app/project/hosts/dev/host.js
