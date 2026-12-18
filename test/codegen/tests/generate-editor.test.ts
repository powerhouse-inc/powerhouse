import { generateEditor } from "@powerhousedao/codegen";
import { buildTsMorphProject } from "@powerhousedao/codegen/utils";
import { directoryExists, fileExists } from "@powerhousedao/shared/clis";
import { describe, expect, it } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  TEST_OUTPUT,
  WITH_DOCUMENT_MODELS_SPEC_1,
  WITH_EDITORS,
} from "../constants.js";
import { cpForce, mkdirRecursive, rmForce, runTsc } from "../utils.js";

const parentOutDir = join(TEST_OUTPUT, "generate-editor");
await rmForce(parentOutDir);
await mkdirRecursive(parentOutDir);
type GenerateEditorOptions = Parameters<typeof generateEditor>[0];

describe("generateEditor", () => {
  const editorName = "TestDocEditor";
  const documentTypes = ["powerhouse/test-doc"];
  const editorId = "test-document-model-editor";

  const options: GenerateEditorOptions = {
    editorName,
    editorId,
    documentTypes,
    editorDirName: undefined,
  };
  it("should generate a Document Model editor", async () => {
    const outDir = join(parentOutDir, "generate-editor");
    await cpForce(WITH_DOCUMENT_MODELS_SPEC_1, outDir);
    const project = buildTsMorphProject(outDir);
    await generateEditor(
      {
        ...options,
      },
      project,
    );
    await project.save();
    const editorsDir = join(outDir, "editors");
    const editorsFilePath = join(editorsDir, "editors.ts");
    expect(await fileExists(editorsFilePath)).toBe(true);
    const editorsContent = await readFile(editorsFilePath, "utf-8");
    expect(editorsContent).toContain(
      `import { TestDocEditor } from "./test-doc-editor/module.js";`,
    );
    expect(editorsContent).toContain(`export const editors: EditorModule[]`);
    expect(editorsContent).toContain(`TestDocEditor`);

    const editorDir = join(editorsDir, "test-doc-editor");
    expect(await directoryExists(editorDir)).toBe(true);

    const editorPath = join(editorDir, "editor.tsx");
    expect(await fileExists(editorPath)).toBe(true);
    const editorContent = await readFile(editorPath, "utf-8");
    expect(editorContent).toContain(`DocumentStateViewer`);
    expect(editorContent).toContain(`export default function Editor({`);
    expect(editorContent).toContain(
      `}: EditorProps<TestDocDocument, TestDocAction>)`,
    );
    expect(editorContent).not.toContain(`useSelectedTestDocDocument`);
    expect(editorContent).toContain(`<DocumentToolbar document={document} />`);
    expect(editorContent).toContain(
      `dispatch(actions.setName(name), (errors) => setError(errors[0]?.message));`,
    );

    const modulePath = join(editorDir, "module.ts");
    expect(await fileExists(modulePath)).toBe(true);
    const moduleContent = await readFile(modulePath, "utf-8");
    expect(moduleContent).toContain(
      `export const TestDocEditor: EditorModule<TestDocDocument, TestDocAction>`,
    );
    expect(moduleContent).toContain(`documentTypes: ["powerhouse/test-doc`);
    expect(moduleContent).toContain(`id: "test-document-model-editor"`);
    expect(moduleContent).toContain(`name: "TestDocEditor"`);

    await runTsc(outDir);
  });

  it("should append new exports to existing editors.ts file", async () => {
    const outDir = join(parentOutDir, "append-to-existing-editors");
    await cpForce(WITH_EDITORS, outDir);
    const project = buildTsMorphProject(outDir);
    await generateEditor(
      {
        ...options,
      },
      project,
    );
    await project.save();
    const editorsDir = join(outDir, "editors");
    const editorsFilePath = join(editorsDir, "editors.ts");
    const editorsContent = await readFile(editorsFilePath, "utf-8");
    expect(editorsContent).toContain(`export const editors: EditorModule[]`);
    expect(editorsContent).toContain(`ExistingDocumentEditor`);
    expect(editorsContent).toContain(`ExistingApp`);
    expect(editorsContent).toContain(`TestDocEditor`);
    await runTsc(outDir);
  });

  it("keeps an editor typed with plain EditorProps compiling", async () => {
    const outDir = join(parentOutDir, "plain-editor-props");
    await cpForce(WITH_DOCUMENT_MODELS_SPEC_1, outDir);
    const editorDir = join(outDir, "editors", "test-doc-editor");
    await mkdir(editorDir, { recursive: true });
    await writeFile(
      join(editorDir, "editor.tsx"),
      `import type { EditorProps } from "document-model";

export default function Editor(props: Partial<EditorProps> & { documentId?: string }) {
  return <p>{props.document?.header.name}</p>;
}
`,
    );
    const project = buildTsMorphProject(outDir);
    await generateEditor(options, project);
    await project.save();

    const moduleContent = await readFile(join(editorDir, "module.ts"), "utf-8");
    expect(moduleContent).toContain(
      `export const TestDocEditor: EditorModule<TestDocDocument, TestDocAction>`,
    );
    expect(await readFile(join(editorDir, "editor.tsx"), "utf-8")).toContain(
      "props: Partial<EditorProps>",
    );
    await runTsc(outDir);
  });
});
