#!/bin/bash
set -eu
sed -i 's/slug: "automations", name: "Automations"/slug: "workflows", name: "Workflows"/' /app/project/hosts/switchboard/host.js
