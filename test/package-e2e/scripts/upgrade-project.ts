import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createTestUser,
  REGISTRY_URL,
  writeNpmrc,
} from "@powerhousedao/e2e-utils";

// Upgrades a project that 6.2.3 generated to the workspace packages the way a
// user does it by hand: every "6.2.3" in package.json becomes the new version
// and nothing else changes. The project must then install, type-check and
// pass its tests.
//
// The fixture is `ph init --version 6.2.3 --pnpm` plus a model generated from
// a spec, without its lockfile. Its package.json pins the 6.2 template's
// dependencies (zod 4.3.6 among them), and its generated code hands schemas
// built with that zod to `document-model`.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const FIXTURE = path.join(ROOT, "fixtures/project-6.2.3");
const FIXTURE_VERSION = "6.2.3";

// Its own parent: publish-package.ts clears PROJECT_PARENT while this runs.
const PROJECT_DIR = path.join(
  process.env.PH_UPGRADE_PROJECT_PARENT ?? "/tmp/ph-pkg-e2e-upgrade",
  "project-6.2.3",
);

function run(cmd: string): void {
  console.log(`$ ${cmd}`);
  execSync(cmd, { cwd: PROJECT_DIR, stdio: "inherit" });
}

function publishedVersion(): string {
  return execSync(
    `npm view document-model@dev version --registry ${REGISTRY_URL}`,
    { stdio: ["ignore", "pipe", "inherit"] },
  )
    .toString()
    .trim();
}

async function main(): Promise<void> {
  const version = publishedVersion();
  console.log(
    `\n=== upgrade-project: ${FIXTURE_VERSION} → ${version} by version bump ===\n`,
  );

  fs.rmSync(PROJECT_DIR, { recursive: true, force: true });
  fs.cpSync(FIXTURE, PROJECT_DIR, { recursive: true });

  const packageJsonPath = path.join(PROJECT_DIR, "package.json");
  const packageJson = fs.readFileSync(packageJsonPath, "utf-8");
  const bumped = packageJson.replaceAll(`"${FIXTURE_VERSION}"`, `"${version}"`);
  if (bumped === packageJson) {
    throw new Error(`${packageJsonPath} names no ${FIXTURE_VERSION} package`);
  }
  fs.writeFileSync(packageJsonPath, bumped);

  writeNpmrc(PROJECT_DIR, await createTestUser());

  // CI defaults to a frozen lockfile, and the fixture ships none.
  run("pnpm install --no-frozen-lockfile");
  run("pnpm tsc");
  run("pnpm test");

  console.log(`\n✅ A ${FIXTURE_VERSION} project runs on ${version}\n`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
