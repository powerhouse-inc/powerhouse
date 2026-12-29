import {
  createProject,
  generateApp,
  generateEditor,
  modelGeneration,
} from "@powerhousedao/codegen";
import { buildTsMorphProject } from "@powerhousedao/codegen/utils";
import {
  NEW_PROJECT,
  TEST_PROJECTS,
  WITH_DOCUMENT_MODEL,
  WITH_EDITORS,
  WITH_LEGACY_MODULES,
} from "./constants.js";
import {
  cpForce,
  mkdirRecursive,
  rmForce,
  runTsc,
  writeLegacyModules,
} from "./utils.js";

export async function generateTestProjects() {
  await rmForce(TEST_PROJECTS);
  await mkdirRecursive(TEST_PROJECTS);

  process.chdir(TEST_PROJECTS);
  await createProject({
    name: "new-project",
    packageManager: "pnpm",
    // Own repo, as `ph init` makes, so the monorepo's .gitignore (which lists
    // test-projects) does not hide the project from oxfmt.
    skipGitInit: false,
    skipInstall: true,
  });
  await runTsc(NEW_PROJECT);

  await cpForce(NEW_PROJECT, WITH_DOCUMENT_MODEL);
  const modelProject = buildTsMorphProject(WITH_DOCUMENT_MODEL);
  await modelGeneration.scaffoldDocumentModel(
    {
      name: "Test Doc",
      documentType: "powerhouse/test-doc",
      author: { name: "Powerhouse", website: null },
    },
    modelProject,
  );
  await modelProject.save();
  await runTsc(WITH_DOCUMENT_MODEL);

  await cpForce(NEW_PROJECT, WITH_LEGACY_MODULES);
  await writeLegacyModules(WITH_LEGACY_MODULES);
  await runTsc(WITH_LEGACY_MODULES);

  await cpForce(WITH_DOCUMENT_MODEL, WITH_EDITORS);

  process.chdir(WITH_EDITORS);
  const project = buildTsMorphProject(WITH_EDITORS);
  await generateEditor(
    {
      editorId: "existing-document-editor",
      editorName: "ExistingDocumentEditor",
      documentTypes: ["powerhouse/test-doc"],
      editorDirName: undefined,
    },
    project,
  );
  await generateApp(
    {
      appId: "existing-app",
      appName: "ExistingApp",
      allowedDocumentTypes: ["powerhouse/test-doc"],
      appDirName: undefined,
      isDragAndDropEnabled: true,
    },
    project,
  );

  await project.save();
  await runTsc(WITH_EDITORS);
}
