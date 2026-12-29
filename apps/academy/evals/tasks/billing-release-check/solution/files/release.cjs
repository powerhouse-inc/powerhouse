const fs = require("node:fs");
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
pkg.exports["./document-models/*"] = {
  types: "./dist/types/document-models/*/index.d.ts",
  browser: "./dist/browser/document-models/*/index.js",
  node: "./dist/node/document-models/*/index.mjs",
};
pkg.scripts["release:check"] = "ph-cli build --release";
pkg.scripts.prepack = "ph-cli model check --prepack";
fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
