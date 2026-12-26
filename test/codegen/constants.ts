import { findWorkspaceDir } from "@pnpm/find-workspace-dir";
import { join } from "path";
export const WORKSPACE_DIR = await findWorkspaceDir(process.cwd());
const CODEGEN_TESTS_PACKAGE_DIR = join(WORKSPACE_DIR!, "test", "codegen");

export const TEST_PROJECTS = join(CODEGEN_TESTS_PACKAGE_DIR, "test-projects");
export const TEST_OUTPUT = join(CODEGEN_TESTS_PACKAGE_DIR, "test-output");
export const NEW_PROJECT = join(TEST_PROJECTS, "new-project");

/** `NEW_PROJECT` with a scaffolded Test Doc model, `powerhouse/test-doc`. */
export const WITH_DOCUMENT_MODEL = join(TEST_PROJECTS, "with-document-model");
/** `WITH_DOCUMENT_MODEL` with an editor and an app. */
export const WITH_EDITORS = join(TEST_PROJECTS, "with-editors");
/** `NEW_PROJECT` with a legacy model and a legacy subgraph. */
export const WITH_LEGACY_MODULES = join(TEST_PROJECTS, "with-legacy-modules");
/** Files the removed generator wrote. */
export const LEGACY_FIXTURES = join(
  WORKSPACE_DIR!,
  "packages",
  "codegen",
  "test",
  "fixtures",
);
