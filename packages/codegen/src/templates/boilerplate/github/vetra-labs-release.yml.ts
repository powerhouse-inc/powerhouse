/** Where a project's Vetra Labs releases run: the shared workflow, at its
 * newest 1.x release. */
export const VETRA_LABS_RELEASE_WORKFLOW =
  "powerhouse-inc/vetra-labs-workflows/.github/workflows/release.yml@v1";

/** The caller `ph init` writes as .github/workflows/vetra-labs-release.yml.
 * It does nothing until the repository variable VETRA_LABS_URL names an
 * install; `pnpmVersion` is the pnpm the project was made with (its
 * package.json names none). */
export function vetraLabsReleaseWorkflowTemplate(
  options: { pnpmVersion?: string } = {},
): string {
  const pnpm = options.pnpmVersion
    ? `      # The pnpm this project uses (package.json names none: packageManager).\n      pnpm-version: "${options.pnpmVersion}"\n`
    : "";
  return `# Releases a version of this project to a Vetra Labs install: the image Labs
# runs its environments from and, with a desktop host, installers for Windows,
# macOS and Linux. It runs Vetra Labs' shared workflow
# (https://github.com/powerhouse-inc/vetra-labs-workflows), by hand:
# Actions -> Vetra Labs release -> Run workflow, with the version of a tag
# v<version> on main, after \`ph publish\` of that version.
#
# Nothing runs until it is turned on:
#   - the repository variable VETRA_LABS_URL names the install
#     (https://<domain>), and the repository is connected to it in Labs;
#   - for installers: \`ph generate desktop-shell\`, \`updates\` in
#     hosts/desktop/app.json, and the update key in the repository secret
#     TAURI_SIGNING_PRIVATE_KEY.
name: Vetra Labs release

on:
  workflow_dispatch:
    inputs:
      version:
        description: The version to release, e.g. 1.0.0 (its tag v<version> must exist)
        required: true

permissions:
  contents: read
  # GitHub's identity token for the run: how Labs knows which repository calls.
  id-token: write

jobs:
  release:
    uses: ${VETRA_LABS_RELEASE_WORKFLOW}
    with:
      version: \${{ inputs.version }}
      labs-url: \${{ vars.VETRA_LABS_URL }}
${pnpm}    secrets:
      # By name: the shared workflow gets this secret and no other.
      TAURI_SIGNING_PRIVATE_KEY: \${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}
`;
}
