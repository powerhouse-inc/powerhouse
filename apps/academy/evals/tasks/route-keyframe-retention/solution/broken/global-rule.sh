#!/bin/bash
# Apply the route sheet policy to every document type.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
node --input-type=module <<'NODE'
import { readFileSync, writeFileSync } from "node:fs";
const path = "powerhouse.config.json";
const config = JSON.parse(readFileSync(path, "utf8"));
config.reactor.keyframes = { default: { interval: 50, keep: 2 } };
writeFileSync(path, JSON.stringify(config, null, 2) + "\n");
NODE
