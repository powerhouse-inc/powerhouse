import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

// Patches nx's publish code on disk at release time, in both installs (the
// workspace root's, which runs the executor, and this folder's). Patched on
// disk rather than through patchedDependencies: that entry makes pnpm
// re-resolve the graph and flips unrelated peer dependencies.
//
// Every function takes the repository root and returns how many files it
// changed. `bun run releases/patch-nx-publish.ts` applies them all; the tests
// apply them to a copy.

// nx <= 22 emits `pnpm publish --"@scope:registry=<url>"`, which pnpm 12
// rejects; pnpm 11+ spells it `--config.@scope:registry`, as nx 23 does.
export const NX_PACKAGE_MANAGER_FILES = [
  "node_modules/nx/dist/src/utils/package-manager.js",
  "releases/node_modules/nx/dist/src/utils/package-manager.js",
];

const OLD_FLAG = `--"\${allowRegistryConfigKey ? registryConfigKey : 'registry'}=\${registry}"`;

const NEW_FLAG =
  `--"\${allowRegistryConfigKey ? ((0, semver_1.gte)(getPackageManagerVersion('pnpm', root), '11.0.0') ` +
  `? \`config.\${registryConfigKey}\` : registryConfigKey) : 'registry'}=\${registry}"`;

function replaceInFiles(
  root: string,
  files: string[],
  what: string,
  replace: (source: string, file: string) => string | null,
): number {
  let patched = 0;
  for (const file of files) {
    const path = join(root, file);
    if (!existsSync(path)) continue;

    const source = readFileSync(path, "utf8");
    const next = replace(source, path);
    if (next === null) {
      console.log(`No ${what} to patch in ${file}`);
      continue;
    }

    writeFileSync(path, next);
    console.log(`Patched ${what} in ${file}`);
    patched++;
  }
  return patched;
}

export function patchNxPublishRegistryFlag(root = process.cwd()): number {
  return replaceInFiles(
    root,
    NX_PACKAGE_MANAGER_FILES,
    "pnpm publish registry flag",
    (s) => (s.includes(OLD_FLAG) ? s.replace(OLD_FLAG, NEW_FLAG) : null),
  );
}

// nx's regex for `pnpm publish --json` output breaks on packed paths with braces
// (`{-$nodeSlug}.tsx`); scan string-aware from line-start `{` first.
export const NX_EXTRACT_JSON_FILES = [
  "node_modules/@nx/js/src/executors/release-publish/extract-npm-publish-json-data.js",
  "releases/node_modules/@nx/js/src/executors/release-publish/extract-npm-publish-json-data.js",
];

const OLD_MATCH = "const jsonMatches = str.match(jsonRegex);";

const NEW_MATCH =
  "const jsonMatches = [...findJsonObjects(str), ...(str.match(jsonRegex) || [])];";

const FIND_JSON_OBJECTS = `
function findJsonObjects(str) {
    const objects = [];
    let depth = 0, start = -1, inString = false, escaped = false;
    for (let i = 0; i < str.length; i++) {
        const c = str[i];
        if (inString) {
            if (escaped) escaped = false;
            else if (c === '\\\\') escaped = true;
            else if (c === '"') inString = false;
        } else if (c === '"') {
            inString = depth > 0;
        } else if (c === '{') {
            if (depth > 0) depth++;
            else if (i === 0 || str[i - 1] === '\\n') { depth = 1; start = i; }
        } else if (c === '}' && depth > 0 && --depth === 0) {
            objects.push(str.slice(start, i + 1));
        }
    }
    return objects;
}
`;

export function patchNxPublishJsonExtraction(root = process.cwd()): number {
  return replaceInFiles(
    root,
    NX_EXTRACT_JSON_FILES,
    "publish JSON extraction",
    (s) =>
      s.includes(OLD_MATCH)
        ? s.replace(OLD_MATCH, NEW_MATCH) + FIND_JSON_OBJECTS
        : null,
  );
}

// pnpm attaches provenance on its own under trusted publishing and reads no
// environment variable for it; only `--provenance=false` on the command turns
// it off (pnpm >= 12.11.0; 12.10.1 ignored the flag too, pnpm#16721). The
// workflow's `provenance: false` input sets PNPM_CONFIG_PROVENANCE to "false",
// which this patch turns into the flag on nx's pnpm publish line.
const OLD_PNPM_TAIL = "--tag=${tag} --no-git-checks`";
const NEW_PNPM_TAIL =
  "--tag=${tag} --no-git-checks${process.env.PNPM_CONFIG_PROVENANCE === 'false' ? ' --provenance=false' : ''}`";

export function patchNxPublishProvenanceFlag(root = process.cwd()): number {
  return replaceInFiles(
    root,
    NX_PACKAGE_MANAGER_FILES,
    "pnpm publish provenance flag",
    (s) =>
      s.includes(OLD_PNPM_TAIL)
        ? s.replace(OLD_PNPM_TAIL, NEW_PNPM_TAIL)
        : null,
  );
}

// One `pnpm publish` per package, no retry: Sigstore's log answering 500 once
// fails the whole release (four times on 2026-12-11). The executor's execSync
// call is wrapped in publish-retry.cjs's publishWithRetry, which retries
// signing, registry 5xx/429 and connection failures with backoff and throws
// refusals straight back. When the registry turns out to have the version
// after an attempt that may have reached it, the publish counts as done.
export const NX_RELEASE_PUBLISH_FILES = [
  "node_modules/@nx/js/src/executors/release-publish/release-publish.impl.js",
  "releases/node_modules/@nx/js/src/executors/release-publish/release-publish.impl.js",
];

export const RETRY_MODULE = "releases/publish-retry.cjs";

const OLD_EXEC = `        const output = (0, child_process_1.execSync)(publishCommandSegments.join(' '), {
            maxBuffer: LARGE_BUFFER,
            env: processEnv(true),
            cwd: context.root,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });
`;

function newExec(modulePath: string): string {
  return `        const output = await require(${JSON.stringify(modulePath)}).publishWithRetry(() => (0, child_process_1.execSync)(publishCommandSegments.join(' '), {
            maxBuffer: LARGE_BUFFER,
            env: processEnv(true),
            cwd: context.root,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        }), { name: packageJson.name, log: console.error });
`;
}

const OLD_CATCH = `    catch (err) {
        try {
            // bun publish does not support outputting JSON, so we cannot perform any further processing
`;

const NEW_CATCH = `    catch (err) {
        if (err && err.publishedByEarlierAttempt) {
            console.log(err.message);
            console.log(\`Published to \${registry} with tag "\${tag}"\`);
            return {
                success: true,
            };
        }
        try {
            // bun publish does not support outputting JSON, so we cannot perform any further processing
`;

export const RETRY_MARKER = ".publishWithRetry(";

export function patchNxPublishRetry(root = process.cwd()): number {
  const modulePath = resolve(root, RETRY_MODULE);
  if (!existsSync(modulePath)) {
    throw new Error(`publish retry module missing: ${modulePath}`);
  }
  return replaceInFiles(
    root,
    NX_RELEASE_PUBLISH_FILES,
    "publish retry",
    (s, file) => {
      if (s.includes(RETRY_MARKER)) return null;
      if (!s.includes(OLD_EXEC) || !s.includes(OLD_CATCH)) {
        // Unlike the other patches, a release without this one fails on the
        // next Sigstore hiccup; a moved anchor must be noticed, not logged.
        throw new Error(
          `publish retry cannot be patched into ${file}: nx moved the publish call or its catch block`,
        );
      }
      return s
        .replace(OLD_EXEC, newExec(modulePath))
        .replace(OLD_CATCH, NEW_CATCH);
    },
  );
}

export function patchAll(root = process.cwd()): void {
  if (patchNxPublishRegistryFlag(root) === 0) {
    console.log(
      "nx publish flag left unchanged: already fixed upstream, or nx moved the code.",
    );
  }
  if (patchNxPublishJsonExtraction(root) === 0) {
    console.log(
      "nx publish JSON extraction left unchanged: already fixed upstream, or nx moved the code.",
    );
  }
  if (patchNxPublishProvenanceFlag(root) === 0) {
    console.log(
      "nx publish provenance flag left unchanged: nx moved the code; a release with provenance: false would still sign.",
    );
  }
  if (patchNxPublishRetry(root) === 0) {
    console.log("nx publish retry left unchanged: already patched.");
  }
}

if (import.meta.main) {
  patchAll();
}
