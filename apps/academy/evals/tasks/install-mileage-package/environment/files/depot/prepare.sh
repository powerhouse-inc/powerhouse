#!/bin/sh
set -eu
root=$PWD
work=$(mktemp -d)
mkdir "$work/project" "$work/archive"
tar --exclude=./node_modules --exclude=./.git --exclude=./.ph --exclude=./depot -cf - . | tar -C "$work/project" -xf -
ln -s "$root/node_modules" "$work/project/node_modules"
cd "$work/project"
node_modules/.bin/ph-cli generate document-model --name "Mileage Log" --id fleet/mileage-log --extension mileage
rm -r document-models/mileage-log/v1
mkdir document-models/mileage-log/v1
cp "$root/depot/mileage.ts" document-models/mileage-log/v1/index.ts
node -e '
  const fs = require("node:fs");
  const pkg = require("./package.json");
  const manifest = require("./powerhouse.manifest.json");
  manifest.name = pkg.name = "@fleet/mileage";
  pkg.version = "2.3.1";
  fs.writeFileSync("package.json", JSON.stringify(pkg));
  fs.writeFileSync("powerhouse.manifest.json", JSON.stringify(manifest));
'
pnpm_config_verify_deps_before_run=false node_modules/.bin/ph-cli build
cp -R dist package.json "$work/archive/"
cd "$work/archive"
npm pack --offline --silent --pack-destination "$root/depot"
npm pkg set version=2.4.0
npm pack --offline --silent --pack-destination "$root/depot"
cd "$root"
rm -rf "$work"
printf '\nsaveExact: true\npreferOffline: true\nfetchRetries: 0\n' >> pnpm-workspace.yaml
ln -sfn ../.pnpm/node_modules/@powerhousedao/builder-tools node_modules/@powerhousedao/builder-tools
