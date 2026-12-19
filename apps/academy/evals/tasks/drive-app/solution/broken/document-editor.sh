#!/bin/bash
# Wrong: scaffolds Reading Room with `ph generate editor`, as an editor for
# reading lists, not as a drive app. The default drive names it, but Connect
# opens a drive only in an editor module for the drive document type.
set -euo pipefail
cd /app/project
ph generate editor --name "Reading Room" --document-type project/reading-list
node -e '
const fs = require("node:fs");
const config = JSON.parse(fs.readFileSync("powerhouse.config.json", "utf8"));
config.connect.drives.defaultDrives = [
  { local: true, id: "library", name: "Library", app: "reading-room" },
];
fs.writeFileSync("powerhouse.config.json", JSON.stringify(config, null, 2) + "\n");
'
