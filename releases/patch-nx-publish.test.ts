import { afterEach, describe, expect, test } from "bun:test";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  NX_EXTRACT_JSON_FILES,
  NX_PACKAGE_MANAGER_FILES,
  NX_RELEASE_PUBLISH_FILES,
  RETRY_MARKER,
  RETRY_MODULE,
  patchAll,
  patchNxPublishProvenanceFlag,
  patchNxPublishRegistryFlag,
  patchNxPublishRetry,
} from "./patch-nx-publish";

// The repository root; this folder's own nx install stands in for both installs.
const REPO = resolve(import.meta.dir, "..");
const SOURCE_FILES = [
  ...NX_PACKAGE_MANAGER_FILES,
  ...NX_EXTRACT_JSON_FILES,
  ...NX_RELEASE_PUBLISH_FILES,
].filter((f) => f.startsWith("releases/"));

let roots: string[] = [];

// A scratch repository holding copies of the real nx files, and the retry module.
function scratchRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "nx-patch-"));
  roots.push(root);
  for (const file of SOURCE_FILES) {
    const from = join(REPO, file);
    if (!existsSync(from))
      throw new Error(`missing ${from}; run bun install in releases`);
    mkdirSync(dirname(join(root, file)), { recursive: true });
    cpSync(from, join(root, file));
  }
  mkdirSync(join(root, "releases"), { recursive: true });
  cpSync(join(REPO, RETRY_MODULE), join(root, RETRY_MODULE));
  return root;
}

function nodeCheck(file: string): string {
  const result = Bun.spawnSync({
    cmd: ["node", "--check", file],
    stdio: ["ignore", "pipe", "pipe"],
  });
  return result.exitCode === 0 ? "" : result.stderr.toString();
}

function quiet<T>(fn: () => T): T {
  const log = console.log;
  console.log = () => {};
  try {
    return fn();
  } finally {
    console.log = log;
  }
}

afterEach(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  roots = [];
});

describe("patch-nx-publish", () => {
  test("every patch applies to the installed nx and the result parses", () => {
    const root = scratchRepo();
    quiet(() => patchAll(root));

    for (const file of SOURCE_FILES) {
      expect(nodeCheck(join(root, file))).toBe("");
    }

    const pm = readFileSync(join(root, NX_PACKAGE_MANAGER_FILES[1]!), "utf8");
    const publishLine = pm.split("\n").find((l) => l.includes("pnpm publish"))!;
    expect(publishLine).toContain("config.${registryConfigKey}");
    expect(publishLine).toContain(
      "${process.env.PNPM_CONFIG_PROVENANCE === 'false' ? ' --provenance=false' : ''}",
    );

    const executor = readFileSync(
      join(root, NX_RELEASE_PUBLISH_FILES[1]!),
      "utf8",
    );
    expect(executor).toContain(RETRY_MARKER);
    expect(executor).toContain(
      "{ name: packageJson.name, log: console.error }",
    );
    expect(executor).toContain("err.publishedByEarlierAttempt");
    // The hook requires the module by absolute path, from this repository.
    const required = /require\(("[^"]+publish-retry\.cjs")\)/.exec(executor);
    expect(required).not.toBeNull();
    expect(JSON.parse(required![1]!)).toBe(resolve(root, RETRY_MODULE));
  });

  test("the retry hook awaits inside the executor's async function", () => {
    const root = scratchRepo();
    quiet(() => patchNxPublishRetry(root));
    const executor = readFileSync(
      join(root, NX_RELEASE_PUBLISH_FILES[1]!),
      "utf8",
    );
    const hook = executor.indexOf("const output = await require(");
    const fn = executor.lastIndexOf("async function runExecutor", hook);
    expect(hook).toBeGreaterThan(0);
    expect(fn).toBeGreaterThan(0);
    // No other function declaration opens between runExecutor and the hook.
    expect(/\n(async )?function \w+/.test(executor.slice(fn + 1, hook))).toBe(
      false,
    );
  });

  test("patching twice changes nothing more", () => {
    const root = scratchRepo();
    quiet(() => patchAll(root));
    const once = SOURCE_FILES.map((f) => readFileSync(join(root, f), "utf8"));
    const counts = quiet(() => [
      patchNxPublishRegistryFlag(root),
      patchNxPublishProvenanceFlag(root),
      patchNxPublishRetry(root),
    ]);
    expect(counts).toEqual([0, 0, 0]);
    const twice = SOURCE_FILES.map((f) => readFileSync(join(root, f), "utf8"));
    expect(twice).toEqual(once);
  });

  test("a moved publish call fails the patch instead of releasing without retry", () => {
    const root = scratchRepo();
    const file = join(root, NX_RELEASE_PUBLISH_FILES[1]!);
    // The publish call's own line; `windowsHide: true` also occurs in earlier calls.
    const source = readFileSync(file, "utf8").replace(
      "execSync)(publishCommandSegments.join(' '), {",
      "execSync)(publishCommandSegments.join(' '), { shell: true,",
    );
    expect(source).toContain("{ shell: true,");
    writeFileSync(file, source);
    expect(() => quiet(() => patchNxPublishRetry(root))).toThrow(
      "nx moved the publish call or its catch block",
    );
  });

  test("a missing retry module fails the patch", () => {
    const root = scratchRepo();
    rmSync(join(root, RETRY_MODULE));
    expect(() => quiet(() => patchNxPublishRetry(root))).toThrow(
      "publish retry module missing",
    );
  });
});
