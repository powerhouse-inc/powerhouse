#!/bin/bash
set -euo pipefail
cd /app/project
cp -R /solution/files/. .
node --input-type=module <<'NODE'
import { readFileSync, writeFileSync } from "node:fs";

const path = "powerhouse.config.json";
const config = JSON.parse(readFileSync(path, "utf8"));
config.reactor.keyframes ??= {};
config.reactor.keyframes.types ??= {};
config.reactor.keyframes.types["project/route-sheet"] = { interval: 50, keep: 2 };
writeFileSync(path, JSON.stringify(config, null, 2) + "\n");
NODE
