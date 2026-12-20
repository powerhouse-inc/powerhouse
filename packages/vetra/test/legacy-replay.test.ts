// @vitest-environment node
import {
  hashDocumentStateForScope,
  type DocumentModelModule,
  type PHBaseState,
} from "@powerhousedao/shared/document-model";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as modules from "../document-models/index.js";
import expected from "./fixtures/legacy/expected.json" with { type: "json" };

// Captured with the original model APIs at a676887c4a, before conversion.
// The files include fully unversioned histories, explicit 0 -> 0 seeds,
// and both versions of powerhouse/package. Never regenerate them from new code.
function checkVersion<T extends PHBaseState>(
  key: keyof typeof expected,
  model: DocumentModelModule<T>,
) {
  const { utils } = model;

  describe(key, () => {
    it("replays the original file with its state and operation hashes intact", async () => {
      const bytes = readFileSync(
        new URL(`./fixtures/legacy/${key}.phd`, import.meta.url),
      );
      const doc = await utils.loadFromInput(bytes);
      expect(doc.header.documentType).toBe(model.documentModel.global.id);
      expect(doc.state).toEqual(expected[key].state);
      expect(doc.operations.global.map((op) => op.hash)).toEqual(
        expected[key].hashes,
      );

      // The archive contains hashes too. Apply the original actions again to
      // independently calculate the hash at every step.
      let rebuilt = utils.createDocument();
      for (const [index, operation] of doc.operations.global.entries()) {
        rebuilt = model.reducer(rebuilt, operation.action);
        expect(rebuilt.operations.global.at(-1)?.error).toBeFalsy();
        expect(hashDocumentStateForScope(rebuilt)).toBe(
          expected[key].hashes[index],
        );
      }
    });

    it("creates a valid document at the declared version", () => {
      const doc = utils.createDocument();
      expect(doc.header.documentType).toBe(model.documentModel.global.id);
      expect(doc.state.document.version).toBe(model.version);
      expect(doc.state).toEqual(doc.initialState);
      expect(utils.isStateOfType(doc.state)).toBe(true);
      expect(utils.isDocumentOfType(doc)).toBe(true);
    });

    it("rejects the wrong type, missing header fields and malformed state", () => {
      const doc = utils.createDocument();
      const invalidState = { ...doc.state, global: null };
      expect(utils.isStateOfType(invalidState)).toBe(false);
      expect(() => utils.assertIsStateOfType(invalidState)).toThrow();
      const invalidHeaders = [
        { ...doc.header, documentType: "other/type" },
        ...["id", "name", "createdAtUtcIso", "lastModifiedAtUtcIso"].map(
          (field) => ({ ...doc.header, [field]: undefined }),
        ),
      ];
      for (const invalid of [
        ...invalidHeaders.map((header) => ({ ...doc, header })),
        { ...doc, state: invalidState },
        { ...doc, initialState: invalidState },
      ]) {
        expect(utils.isDocumentOfType(invalid)).toBe(false);
        expect(() => utils.assertIsDocumentOfType(invalid)).toThrow();
      }
    });
  });
}

checkVersion("AppModuleV1", modules.AppModuleV1);
checkVersion("AudienceSheetV1", modules.AudienceSheetV1);
checkVersion("BrandSheetV1", modules.BrandSheetV1);
checkVersion("DocumentEditorV1", modules.DocumentEditorV1);
checkVersion("FeatureV1", modules.FeatureV1);
checkVersion("ProblemSheetV1", modules.ProblemSheetV1);
checkVersion("ProcessorModuleV1", modules.ProcessorModuleV1);
checkVersion("SubgraphModuleV1", modules.SubgraphModuleV1);
checkVersion("VetraPackageV1", modules.VetraPackageV1);
checkVersion("VetraPackageV2", modules.VetraPackageV2);
checkVersion("WorkBreakdownStructureV1", modules.WorkBreakdownStructureV1);
