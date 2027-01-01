import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrate } from "../../src/codegen/migrate.js";
import {
  createPackage,
  createUnversionedModel,
  read,
  readJson,
  removePackage,
  tree,
  writeLegacyEditor,
  writeLegacyModel,
  writeLegacySubgraph,
} from "./package.js";

let dir: string;
beforeEach(async () => {
  dir = await createPackage();
});
afterEach(() => removePackage(dir));

describe("ph migrate", () => {
  beforeEach(() => {
    Object.assign(globalThis, { WORKSPACE_PACKAGES: [] });
  });

  it.each([
    { dryRun: false, partialV1: false },
    { dryRun: true, partialV1: false },
    { dryRun: false, partialV1: true },
  ])(
    "refuses an unversioned (5.x) layout before any write, with %o",
    async ({ dryRun, partialV1 }) => {
      await createUnversionedModel(dir, { partialV1 });
      const before = tree(dir);
      const refused = migrate("6.2.3-dev.90", dir, {
        skipInstall: true,
        dryRun,
      });
      await expect(refused).rejects.toThrow("subgraph-module");
      await expect(refused).rejects.toThrow("ph-cli@6.2.4 migrate 6.2.4");
      expect(tree(dir)).toStrictEqual(before);
    },
  );

  it("rebuilds the barrels ph init wrote from 6.0.0-dev.106 to dev.111", async () => {
    const sharedTypes = "@powerhousedao/shared/document-model";
    writeFileSync(
      join(dir, "document-models/document-models.ts"),
      `import type { DocumentModelModule } from "${sharedTypes}";\n\nexport const documentModels: DocumentModelModule[] = [];\n`,
    );
    writeFileSync(
      join(dir, "document-models/upgrade-manifests.ts"),
      `import type { UpgradeManifest } from "${sharedTypes}";\n\nexport const upgradeManifests: UpgradeManifest<readonly number[]>[] = [];\n`,
    );
    await migrate("6.2.3-dev.90", dir, { skipInstall: true });
    expect(read(dir, "document-models/document-models.ts")).not.toContain(
      sharedTypes,
    );
    expect(read(dir, "document-models/upgrade-manifests.ts")).toContain(
      'import type { UpgradeManifest } from "document-model";',
    );
  });

  it("refuses a second export sharing a model statement before migration writes", async () => {
    await writeLegacyModel(dir, "ledger");
    const file = "document-models/index.ts";
    const entry = read(dir, file);
    expect(entry).toContain("Ledger as LedgerV1");
    writeFileSync(
      join(dir, file),
      entry.replace(
        "Ledger as LedgerV1",
        "Ledger as LedgerV1, helper as helperV1",
      ),
    );
    const before = tree(dir);
    await expect(
      migrate("6.2.3-dev.90", dir, { skipInstall: true }),
    ).rejects.toThrow(/helperV1/);
    expect(tree(dir)).toStrictEqual(before);
  });

  it("preserves a helper in place of the generated model export during migration", async () => {
    await writeLegacyModel(dir, "ledger");
    const file = "document-models/index.ts";
    const module = "document-models/ledger/v1/module.ts";
    writeFileSync(
      join(dir, module),
      read(dir, module) + "\nexport const helper = 1;",
    );
    writeFileSync(
      join(dir, file),
      read(dir, file).replace("Ledger as LedgerV1", "helper as helperV1"),
    );
    const before = tree(dir);
    await expect(
      migrate("6.2.3-dev.90", dir, { skipInstall: true }),
    ).rejects.toThrow("helperV1");
    expect(tree(dir)).toStrictEqual(before);
  });

  it("updates versioned lists with the Windows paths emitted through 6.2.2", async () => {
    await writeLegacyModel(dir, "ledger");
    for (const name of ["document-models", "upgrade-manifests"]) {
      const file = "document-models/" + name + ".ts";
      const original = read(dir, file);
      expect(original).toContain("document-models/ledger/");
      writeFileSync(
        join(dir, file),
        original.replaceAll(
          "document-models/ledger/",
          "document-models\\\\ledger\\\\",
        ),
      );
    }
    await migrate("6.2.3-dev.90", dir, { skipInstall: true });
    for (const name of ["document-models", "upgrade-manifests"]) {
      expect(read(dir, "document-models/" + name + ".ts")).toContain(
        "document-models/ledger/",
      );
    }
  });

  it("refuses an authored barrel before any migrate writes", async () => {
    await writeLegacyModel(dir, "subgraph-module");
    writeFileSync(
      join(dir, "document-models/index.ts"),
      `${read(dir, "document-models/index.ts")}export const authored = 1;\n`,
    );
    const authoredImport =
      'import { DocumentModelGlobalStateSchema } from "@powerhousedao/shared/document-model";';
    writeFileSync(
      join(dir, "document-models/document-models.ts"),
      `${authoredImport}\n${read(dir, "document-models/document-models.ts")}`,
    );
    const before = tree(dir);
    const refused = migrate("6.2.3-dev.90", dir, { skipInstall: true });
    await expect(refused).rejects.toThrow("export const authored = 1");
    await expect(refused).rejects.toThrow(authoredImport);
    expect(tree(dir)).toStrictEqual(before);
  });

  it("keeps legacy modules registered, leaves their source as it is, and asks to convert them", async () => {
    await writeLegacyModel(dir, "ledger");
    writeLegacyEditor(dir, "ledger-editor", "acme/ledger");
    writeLegacySubgraph(dir, "stock-ledger");
    const legacySource = () =>
      Object.fromEntries(
        Object.entries(tree(dir)).filter(([path]) =>
          /^(document-models\/ledger|editors\/ledger-editor|subgraphs\/stock-ledger)\//.test(
            path,
          ),
        ),
      );
    const before = legacySource();
    const barrel = read(dir, "document-models/index.ts");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await migrate("6.2.3-dev.90", dir, { skipInstall: true });
      expect(warn.mock.calls.flat().join("\n")).toContain(
        "This project still has legacy document models or subgraphs: document-models/ledger, subgraphs/stock-ledger.",
      );
      expect(warn.mock.calls.flat().join("\n")).toContain(
        "ph migrate --document-models --subgraphs",
      );
    } finally {
      warn.mockRestore();
    }
    expect(legacySource()).toStrictEqual(before);
    expect(read(dir, "document-models/index.ts")).toBe(barrel);
    expect(read(dir, "editors/editors.ts")).toContain("LedgerEditor");
    expect(read(dir, "subgraphs/index.ts")).toContain("StockLedgerSubgraph");
    expect(readJson(dir, "powerhouse.manifest.json")).toMatchObject({
      documentModels: [{ id: "acme/ledger", name: "Ledger" }],
      editors: [{ id: "ledger-editor" }],
      subgraphs: [{ id: "stock-ledger" }],
    });
  });
});
