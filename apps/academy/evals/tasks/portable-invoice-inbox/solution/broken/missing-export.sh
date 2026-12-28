#!/bin/bash
# The pages work locally but the route bundle is excluded from the release archive.
set -euo pipefail
cd /app/project
bash /solution/oracle.sh
node --input-type=module <<'JS'
import fs from "node:fs";
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
pkg.files.push("!/dist/browser/connect-routes.js");
fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2));
JS
