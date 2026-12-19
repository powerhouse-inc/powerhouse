#!/bin/bash
# Oracle: scaffold the Reading Room drive app for reading lists, then give
# Connect a local default drive that names it in `app`.
set -euo pipefail
cd /app/project
ph generate app --name "Reading Room" --document-types project/reading-list
node -e '
const fs = require("node:fs");
const config = JSON.parse(fs.readFileSync("powerhouse.config.json", "utf8"));
config.connect.drives.defaultDrives = [
  { local: true, id: "library", name: "Library", app: "reading-room" },
];
fs.writeFileSync("powerhouse.config.json", JSON.stringify(config, null, 2) + "\n");
'
