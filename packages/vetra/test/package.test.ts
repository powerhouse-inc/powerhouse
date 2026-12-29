import { describe, expect, it } from "vitest";
import { folderForDocumentType } from "../drive-layout/index.js";
import {
  documentModels,
  editors,
  manifest,
  upgradeManifests,
} from "../index.js";

describe("the Vetra package loaded by Studio and Labs", () => {
  it("registers each version once and includes its upgrade path", () => {
    const types = new Set(
      documentModels.map(({ documentModel }) => documentModel.global.id),
    );
    expect(new Set(manifest.documentModels?.map((model) => model.id))).toEqual(
      types,
    );
    expect(upgradeManifests).toHaveLength(types.size);
    for (const { documentType, supportedVersions } of upgradeManifests) {
      const versions = documentModels
        .filter((model) => model.documentModel.global.id === documentType)
        .map((model) => model.version);
      expect(versions.sort((a, b) => a - b)).toEqual(supportedVersions);
      expect(folderForDocumentType(documentType)).toBeDefined();
    }
  });

  it("offers Explorer as the only drive app and a single editor for each editable type", () => {
    const drive = "powerhouse/document-drive";
    const apps = editors.filter((editor) =>
      editor.documentTypes.includes(drive),
    );
    expect(apps.map((app) => app.config.id)).toEqual(["vetra-explorer"]);
    expect(manifest.apps?.map((app) => app.id)).toEqual(["vetra-explorer"]);

    // Releases are shown on Explorer's Build pages.
    const editable =
      manifest.documentModels?.filter(
        (model) => model.id !== "vetra-labs/releases",
      ) ?? [];
    expect(manifest.editors).toHaveLength(editable.length);
    expect(editors).toHaveLength(editable.length + 1);
    for (const { id } of editable) {
      const registered = editors.filter((editor) =>
        editor.documentTypes.includes(id),
      );
      expect(registered).toHaveLength(1);
      expect(manifest.editors).toContainEqual(
        expect.objectContaining({
          id: registered[0].config.id,
          documentTypes: [id],
        }),
      );
    }
  });
});
