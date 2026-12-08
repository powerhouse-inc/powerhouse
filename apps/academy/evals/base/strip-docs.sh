#!/bin/sh
# The no-docs condition: removes every copy of the Powerhouse docs and every
# pointer to them from the image. For that condition, run.ts builds a derived
# `-no-docs` image that runs it.
set -eu
cd /app/project

# pnpm's store keeps each page's content under its sha512 in files/, outside
# any docs directory. test.sh checks the store paths listed here.
store=$(pnpm store path)
find / -xdev -type f -path '*/ph-cli/dist/docs/*' -exec sha512sum {} + \
  | cut -d' ' -f1 | sort -u | while read -r hash; do
    content="$store/files/$(echo "$hash" | cut -c1-2)/$(echo "$hash" | cut -c3-)"
    rm -f "$content" "$content-exec"
    echo "$content"
  done > /opt/ph-evals/store-docs
# With the pages' files missing, pnpm fetches ph-cli again on the next install,
# such as the one `ph generate processor` runs, and the pages come back.
pnpm config set verify-store-integrity false --location=global
# pnpm's store holds a second copy of ph-cli, so search the whole filesystem.
find / -xdev -type d -path '*/ph-cli/dist/docs' -prune -exec rm -rf {} +
rm -rf .claude/skills .agents/skills
if [ -f AGENTS.md ]; then
  sed -i '/<!-- powerhouse:begin/,/<!-- powerhouse:end -->/d' AGENTS.md
fi
# The README's "## Docs" section, up to the next heading.
if [ -f README.md ]; then
  awk '/^## /{skip = ($0 == "## Docs")} !skip' README.md > README.md.tmp && mv README.md.tmp README.md
fi
# An agent can read removed files back from git history (`git show HEAD:...`)
# or see the removed lines in `git diff`, so the project starts over from one
# commit of what remains.
if [ -d .git ]; then
  rm -rf .git
  git init -q
  git add -A
  git commit -qm "Initial commit"
fi
echo no-docs > /opt/ph-evals/condition
