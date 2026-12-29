#!/bin/bash
# Exercise the actual project and hidden runners in a disposable Reading List
# container supplied by the caller. The filters are normal app configuration.
set -euo pipefail
cd "$(dirname "$0")/.."
image="${1:?Pass a reading-list starting image}"
for variant in starter reference skipped; do
  id=$(docker run --rm --network none --init -d -e CI=true "$image" sleep infinity)
  trap 'docker rm -f "$id" >/dev/null' EXIT
  docker cp tasks/add-operation/tests "$id:/tests"
  docker cp base/grader-kit "$id:/tests/grader-kit"
  docker cp base/test.sh "$id:/tests/test.sh"
  if [ "$variant" != starter ]; then
    docker cp tasks/add-operation/solution "$id:/solution"
    docker exec "$id" bash /solution/solve.sh
  fi
  if [ "$variant" = skipped ]; then
    docker exec "$id" bash -c "echo 'import { it } from \"vitest\"; it.skip(\"missing assertion\", () => {});' > /tests/skip.test.ts"
  fi
  docker exec "$id" sed -i "/test: {/a\\    include: ['document-models/**/*.test.ts'], passWithNoTests: true," vitest.config.ts
  docker exec "$id" bash /tests/test.sh | tee "/dev/stderr" | (
    case "$variant" in
      reference) grep '^reward 1:' ;;
      starter) grep '^reward 0: the hidden grader test failed' ;;
      skipped) grep '^reward 0: invalid grader:' ;;
    esac
  )
  docker rm -f "$id" >/dev/null
  trap - EXIT
done
