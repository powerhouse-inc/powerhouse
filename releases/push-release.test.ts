import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pushWithRebaseRetry } from "./push-release";

const TAG = "v1.0.1-dev.1";

function git(cwd: string, ...args: string[]): string {
  const result = Bun.spawnSync({
    cmd: ["git", ...args],
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")}: ${result.stderr.toString()}`);
  }
  return result.stdout.toString().trim();
}

function commitFile(
  cwd: string,
  file: string,
  content: string,
  message: string,
) {
  writeFileSync(join(cwd, file), content);
  git(cwd, "add", file);
  git(cwd, "commit", "--quiet", "--message", message);
}

function cloneAs(root: string, remote: string, name: string): string {
  const dir = join(root, name);
  git(root, "clone", "--quiet", remote, dir);
  git(dir, "config", "user.email", `${name}@example.com`);
  git(dir, "config", "user.name", name);
  git(dir, "config", "commit.gpgsign", "false");
  git(dir, "config", "tag.gpgsign", "false");
  return dir;
}

/**
 * A remote with one commit, a release runner that has bumped and tagged
 * package.json with tsconfig.json left modified (as the root postinstall
 * leaves it), and a second clone that can merge to main in the meantime.
 */
function setup() {
  const root = mkdtempSync(join(tmpdir(), "push-release-"));
  const remote = join(root, "remote.git");
  git(root, "init", "--quiet", "--bare", "--initial-branch=main", remote);

  const seed = cloneAs(root, remote, "seed");
  git(seed, "checkout", "--quiet", "-b", "main");
  writeFileSync(join(seed, "tsconfig.json"), '{ "types": ["node"] }\n');
  git(seed, "add", "tsconfig.json");
  commitFile(seed, "package.json", '{ "version": "1.0.0" }\n', "init");
  git(seed, "push", "--quiet", "origin", "main");

  const runner = cloneAs(root, remote, "runner");
  const other = cloneAs(root, remote, "other");

  writeFileSync(join(runner, "tsconfig.json"), '{ "types": [\n  "node"\n] }\n');
  commitFile(
    runner,
    "package.json",
    '{ "version": "1.0.1-dev.1" }\n',
    "release",
  );
  git(runner, "tag", "--annotate", TAG, "--message", TAG);

  return { root, remote, runner, other };
}

const remoteHas = (remote: string, ref: string) =>
  git(remote, "for-each-ref", "--format=%(objectname)", ref) !== "";

let roots: string[] = [];
afterEach(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  roots = [];
});

describe("pushWithRebaseRetry", () => {
  test("rebases over a concurrent merge despite unrelated local changes", () => {
    const { root, remote, runner, other } = setup();
    roots.push(root);
    commitFile(other, "README.md", "merged meanwhile\n", "feat: other");
    git(other, "push", "--quiet", "origin", "main");

    pushWithRebaseRetry({ branch: "main", tag: TAG, cwd: runner });

    const main = git(remote, "rev-parse", "main");
    expect(git(remote, "log", "--format=%s", "main")).toBe(
      "release\nfeat: other\ninit",
    );
    expect(git(remote, "rev-parse", `${TAG}^{commit}`)).toBe(main);
    expect(git(runner, "status", "--porcelain")).toBe("M tsconfig.json");
  });

  test("leaves no tag on the remote when the branch push cannot land", () => {
    const { root, remote, runner, other } = setup();
    roots.push(root);
    commitFile(other, "package.json", '{ "version": "1.0.0-hotfix" }\n', "fix");
    git(other, "push", "--quiet", "origin", "main");

    expect(() =>
      pushWithRebaseRetry({ branch: "main", tag: TAG, cwd: runner }),
    ).toThrow(/manual intervention required/);

    expect(remoteHas(remote, `refs/tags/${TAG}`)).toBe(false);
    expect(git(remote, "log", "--format=%s", "main")).toBe("fix\ninit");
  });
});
