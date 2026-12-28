#!/bin/bash
set -eu
sed -i 's/\["drives", "workflows", "url"\]/["drives", "automations", "url"]/' /app/project/hosts/dev/host.js
