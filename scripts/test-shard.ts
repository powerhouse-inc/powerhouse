// Split a script's package list (`test:ci`, or TEST_SHARD_SCRIPT) into balanced shards; run one.
// Usage: tsx scripts/test-shard.ts <shard> <total> | --print <total> | --selectors <shard> <total>

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = process.env.TEST_SHARD_SCRIPT || "test:ci";

// Balance hints only: a stale or missing entry costs balance, never coverage.
const WEIGHTS = JSON.parse(
  readFileSync(
    join(root, process.env.TEST_SHARD_WEIGHTS || "scripts/test-weights.json"),
    "utf8",
  ),
) as Record<string, number>;
const DEFAULT_WEIGHT = 5;

// Packages a suite needs BUILT that are not in its dependency closure (so a
// filtered shard would not build them). codegen's typed-hosts test runs
// `tsc -p hosts` against the runner/plugin packages' dists; they depend on
// codegen, so they cannot be its devDependencies. Keep in sync with
// LINKED_PACKAGES in packages/codegen/src/file-builders/boilerplate/generated-hosts.test.ts
// (ph-cli's closure brings switchboard, desktop, host-core and shared).
const EXTRA_BUILD_DEPS: Record<string, string[]> = {
  "@powerhousedao/codegen": [
    "@powerhousedao/ph-cli",
    "@powerhousedao/clint",
    "@powerhousedao/connect",
  ],
  // The vendor tests build with Connect's vite; the route tests read Connect's
  // dist and typecheck test/versioned-documents' routes with its installed deps.
  "@powerhousedao/builder-tools": [
    "@powerhousedao/connect",
    "@powerhousedao/versioned-documents",
  ],
  // The controller e2e spawns real switchboards through ph-cli's dist, and
  // serves Connect's dist.
  "@powerhousedao/reactor-monitor-app": [
    "@powerhousedao/ph-cli",
    "@powerhousedao/connect",
  ],
  // The cli-runner tests run a Cli through ph-run's dist with clint-common's
  // chat-session build; clint-common depends on clint.
  "@powerhousedao/clint": [
    "@powerhousedao/ph-run",
    "@powerhousedao/clint-common",
  ],
  // mcp-signed hands `ph mcp` packages/vetra by path as a config package: the
  // plain-Node child loads it from its dist, and ph-cli does not depend on it.
  "@powerhousedao/ph-cli": ["@powerhousedao/vetra"],
};

// Read from the script so a package added there lands in a shard automatically.
function packages(): string[] {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    scripts: Record<string, string>;
  };
  const names = [
    ...(pkg.scripts[SCRIPT] ?? "").matchAll(/--filter=(\S+)/g),
  ].map((m) => m[1]);
  if (names.length === 0) throw new Error(`no --filter entries in ${SCRIPT}`);
  return names;
}

// Longest-processing-time first: heaviest suite into the lightest shard.
function split(names: string[], total: number) {
  const shards = Array.from({ length: total }, () => ({
    weight: 0,
    names: [] as string[],
  }));
  const ordered = [...names].sort(
    (a, b) => (WEIGHTS[b] ?? DEFAULT_WEIGHT) - (WEIGHTS[a] ?? DEFAULT_WEIGHT),
  );
  for (const name of ordered) {
    const target = shards.reduce((a, b) => (b.weight < a.weight ? b : a));
    target.names.push(name);
    target.weight += WEIGHTS[name] ?? DEFAULT_WEIGHT;
  }
  return shards;
}

const args = process.argv.slice(2);
// `--selectors`: print the shard's pnpm selectors (each package plus its deps) for a filtered install.
const selectorsOnly = args[0] === "--selectors";
if (selectorsOnly) args.shift();
const [first, second] = args;
const total = Number(second);
if (!Number.isInteger(total) || total < 1) {
  console.error(
    "usage: test-shard.ts <shard> <total> | --print <total> | --selectors <shard> <total>",
  );
  process.exit(2);
}

const shards = split(packages(), total);

if (first === "--print") {
  for (const [i, s] of shards.entries()) {
    console.log(
      `shard ${i + 1}/${total}  ~${s.weight.toFixed(1)}s  ${s.names.length} pkgs`,
    );
    for (const n of s.names) console.log(`    ${n}`);
  }
  process.exit(0);
}

const index = Number(first);
if (!Number.isInteger(index) || index < 1 || index > total) {
  console.error(`shard must be between 1 and ${total}`);
  process.exit(2);
}

const mine = shards[index - 1];
if (selectorsOnly) {
  const selected = [
    ...new Set(mine.names.flatMap((n) => [n, ...(EXTRA_BUILD_DEPS[n] ?? [])])),
  ];
  console.log(selected.map((n) => `${n}...`).join(" "));
  process.exit(0);
}
console.log(`shard ${index}/${total}: ${mine.names.join(" ")}`);

// spawnSync, not execFileSync: a failing suite should surface vitest's own
// output and exit code, not a Node stack trace from this script.
const result = spawnSync(
  "pnpm",
  [
    ...mine.names.map((n) => `--filter=${n}`),
    "--no-sort",
    "--workspace-concurrency=1",
    "--no-bail",
    "run",
    "test",
  ],
  {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, CI: "true" },
    // pnpm is a .cmd shim on Windows, which Node only spawns through a shell.
    shell: process.platform === "win32",
  },
);
if (result.error) throw result.error;
process.exit(result.status ?? 1);
