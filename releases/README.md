# releases

The release tool that `.github/workflows/release-branch.yml` runs: `bun run releases/release.ts`
versions the workspace with nx, builds, publishes every public package through nx's
`@nx/js:release-publish` executor (one `pnpm publish` per package, trusted publishing), commits,
tags and pushes. `pnpm run-release` at the repository root runs `patch-nx-publish.ts` first.

## Files

- `release.ts`: the command. `next-version.ts`, `branch-version.ts`: the version to release
  (nightly `-dev.N` on main, `X.Y.Z-next.N` for branch releases). `push-release.ts`: the push with a
  rebase retry. `npm-propagation.ts`: waits for the registry to serve the published versions.
- `patch-nx-publish.ts`: patches nx's publish code on disk at release time, in the root install and
  this one. Four patches: the pnpm registry flag nx 22 misspells for pnpm 12, the `--json` output
  extraction that breaks on braces in packed paths, `--provenance=false` when the workflow's
  `provenance: false` input is given, and the publish retry below.
- `publish-retry.cjs`: wraps each package's `pnpm publish`. A failure to sign the provenance
  (Sigstore), a registry 5xx or 429, or a dropped connection is retried with exponential backoff
  (6 attempts, 5 s doubling to a 60 s cap, ±20 % jitter; `PUBLISH_RETRY_ATTEMPTS` and
  `PUBLISH_RETRY_BASE_MS` override). A refusal (403, 404, a bad manifest) is thrown back at once.
  When the registry reports the version as existing after an attempt that may have reached it,
  the publish counts as done.
- `patches/`: pnpm `patchedDependencies` for this install (`@nx/js`: surface pnpm's error payload
  when it lacks the fields nx prints).

## Tests

```bash
bun install
bun test
```

The workflow runs them before every release. `patch-nx-publish.test.ts` applies the patches to a
copy of the installed nx and parses the result, so an nx upgrade that moves the patched code fails
here first.
