function git(args: string[], cwd: string) {
  return Bun.spawnSync({
    cmd: ["git", ...args],
    cwd,
    stdio: ["inherit", "inherit", "inherit"],
  });
}

/**
 * Push the chore-release commit (and optional tag) to origin, rebasing on top
 * of the remote branch if the push is rejected for being non-fast-forward.
 *
 * This protects against the standard race: another PR merges to the same
 * branch while the release is mid-flight (the npm publish step takes minutes,
 * leaving a wide window). Without retry the chore commit is stranded, the
 * tag is orphaned, and the npm package is already published, so the next
 * release attempt can't reuse the version. With retry, the chore commit
 * rebases over the new tip and we push again.
 */
export function pushWithRebaseRetry(opts: {
  branch: string;
  tag?: string;
  cwd?: string;
}): void {
  const { branch, tag, cwd = process.cwd() } = opts;
  const maxAttempts = 4;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    // --atomic: without it git pushes the tag even when the branch is
    // rejected, leaving a tag on a commit that never reaches the branch.
    const cmd = ["push", "--atomic", "origin", "HEAD", "--follow-tags"];
    console.log(
      `Push attempt ${attempt}/${maxAttempts} on ${branch}: git ${cmd.join(" ")}`,
    );
    const result = git(cmd, cwd);
    if (result.exitCode === 0) {
      console.log("Push succeeded.");
      return;
    }

    if (attempt === maxAttempts) {
      throw new Error(
        `Failed to push commit with git after ${maxAttempts} attempts`,
      );
    }

    console.warn(
      `Push rejected (likely non-fast-forward race). Rebasing onto origin/${branch} and retrying.`,
    );

    const fetch = git(["fetch", "origin", branch], cwd);
    if (fetch.exitCode !== 0) {
      throw new Error("Failed to fetch origin during push retry");
    }

    // Annotated tag is bound to the old chore commit's SHA. After we rebase,
    // that commit will have a new SHA, so drop the local tag and recreate it
    // post-rebase. The atomic push was rejected as a whole, so the tag is not
    // on the remote.
    if (tag) {
      git(["tag", "-d", tag], cwd);
    }

    // The install and build rewrite tracked files the release does not commit
    // (the root postinstall rewrites tsconfig.json), and git refuses to rebase
    // over unstaged changes.
    const rebase = git(["rebase", "--autostash", `origin/${branch}`], cwd);
    if (rebase.exitCode !== 0) {
      // Conflict between the chore commit (touches package.json + CHANGELOG.md)
      // and an unrelated PR that touched the same files. Bail loudly — npm
      // is already poisoned and we need an operator to fix this manually.
      git(["rebase", "--abort"], cwd);
      throw new Error(
        `Rebase onto origin/${branch} during push retry conflicted; manual intervention required`,
      );
    }

    if (tag) {
      const retag = git(["tag", "--annotate", tag, "--message", tag], cwd);
      if (retag.exitCode !== 0) {
        throw new Error(`Failed to recreate tag ${tag} after rebase`);
      }
    }
  }
}
