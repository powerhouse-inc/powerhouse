#!/bin/bash
set -euo pipefail
cd /app/project
cp -R /solution/files/. .
node --input-type=module <<'JS'
import fs from "node:fs";
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
pkg.scripts["preview:connect"] = "vite";
fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
JS
cat >> README.md <<'MD'

## Preview a build

Run `PREVIEW_LABEL=qa-17 pnpm run preview:connect`, then open a project bookmark.
Restart the command with the new label when switching builds.
MD
