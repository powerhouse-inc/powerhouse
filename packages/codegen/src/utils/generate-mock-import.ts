import type { SourceFile } from "ts-morph";

const GENERATE_MOCK_NAME = "generateMock";
const GENERATE_MOCK_MODULE_SPECIFIER = "document-model/mock";
/** The modules that the tests codegen wrote imported it from in earlier versions. */
const OLD_MODULE_SPECIFIERS = new Set([
  "document-model",
  "@powerhousedao/codegen",
  "@powerhousedao/common",
  "@powerhousedao/common/utils",
  "@powerhousedao/shared/document-model",
]);

/**
 * Points `generateMock` imports of earlier versions at its subpath. One that also
 * brings in other names keeps them where they are and gets a separate
 * `generateMock` import added.
 */
export function fixGenerateMockImports(sourceFile: SourceFile) {
  for (const importDeclaration of sourceFile.getImportDeclarations()) {
    const namedImports = importDeclaration.getNamedImports();
    const generateMockSpecifier = namedImports.find(
      (namedImport) => namedImport.getName() === GENERATE_MOCK_NAME,
    );
    if (!generateMockSpecifier) continue;
    if (
      !OLD_MODULE_SPECIFIERS.has(importDeclaration.getModuleSpecifierValue())
    ) {
      continue;
    }

    const importsOnlyGenerateMock =
      namedImports.length === 1 &&
      !importDeclaration.getDefaultImport() &&
      !importDeclaration.getNamespaceImport();
    if (importsOnlyGenerateMock) {
      importDeclaration.setModuleSpecifier(GENERATE_MOCK_MODULE_SPECIFIER);
      continue;
    }

    const alias = generateMockSpecifier.getAliasNode()?.getText();
    generateMockSpecifier.remove();
    sourceFile.addImportDeclaration({
      namedImports: [{ name: GENERATE_MOCK_NAME, alias }],
      moduleSpecifier: GENERATE_MOCK_MODULE_SPECIFIER,
    });
  }
}
