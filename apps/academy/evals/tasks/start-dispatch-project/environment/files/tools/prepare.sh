#!/bin/sh
set -eu
target=$(mktemp -d)
cp -R editors document-models package.json powerhouse.* tsconfig.json .oxfmtrc.json "$target/"
ln -s "$PWD/node_modules" "$target/node_modules"
(cd "$target" && node_modules/.bin/ph-cli generate document-model --name "Work Order" --id depot/work-order --extension phd)
cp -R "$target/document-models/work-order/index.ts" "$target/document-models/work-order/upgrades" supply/work-order/
rm -rf "$target"
ln -sfn ../.pnpm/node_modules/@powerhousedao/codegen node_modules/@powerhousedao/codegen
sed -i '/"exclude": \[/a\    "depot-dispatch", "supply",' tsconfig.json
printf '\n/depot-dispatch/node_modules\n' >> .gitignore
printf '\npackages:\n  - "."\n' >> pnpm-workspace.yaml
mkdir -p node_modules/@renown
ln -sfn ../.pnpm/node_modules/@renown/sdk node_modules/@renown/sdk
