#!/bin/bash
# Grades a trial: writes 1 or 0 to /logs/verifier/reward.txt and says why.
set -uo pipefail
mkdir -p /logs/verifier
reward() {
  echo "$1" > /logs/verifier/reward.txt
  echo "reward $1: $2"
  exit 0
}

# In the no-docs condition no page may remain, or the trial measured nothing.
if [ "$(cat /opt/ph-evals/condition 2>/dev/null)" = no-docs ]; then
  left=$(find / -xdev -path '*/ph-cli/dist/docs/*' 2>/dev/null | head -5)
  if [ -n "$left" ]; then
    reward 0 "no-docs condition, but docs pages are in the container: $left"
  fi
  if [ ! -s /opt/ph-evals/store-docs ]; then
    reward 0 "no-docs condition, but the image recorded no docs in pnpm's store, so the strip step matched nothing"
  fi
  while read -r content; do
    if [ -e "$content" ] || [ -e "$content-exec" ]; then
      reward 0 "no-docs condition, but a docs page is in pnpm's store: $content"
    fi
  done < /opt/ph-evals/store-docs
  if git -C /app/project log --all --format= --name-only 2>/dev/null | grep -qE '(^|/)\.(claude|agents)/skills/'; then
    reward 0 "no-docs condition, but the project's git history holds skills"
  fi
fi

cd /app/project || reward 0 "/app/project is missing"
pnpm run tsc || reward 0 "pnpm run tsc failed"
pnpm test || reward 0 "the project's tests failed"

# The hidden tests run inside the project, with its Vitest and dependencies.
# Helper files beside them, such as a Vitest config, come along.
rm -rf eval-grader && mkdir eval-grader && cp /tests/*.ts eval-grader/
pnpm exec vitest run eval-grader || reward 0 "the hidden grader test failed"
reward 1 "tsc, the project's tests and the hidden grader test passed"
