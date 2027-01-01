import {
  generateId,
  upgradeDocumentAction,
  type Operation,
  type UpgradeDocumentActionInput,
} from "@powerhousedao/shared/document-model";
import { documentModelDocumentModelModule } from "document-model";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  extractModuleVersion,
  readDocumentScope,
} from "../../src/derivation/document-scope.js";
import { DocumentModelRegistry } from "../../src/registry/implementation.js";
import {
  createCreateDocumentOperation,
  createTestOperationStore,
  createUpgradeDocumentOperation,
} from "../factories.js";

describe("document scope creation version", () => {
  const model = documentModelDocumentModelModule.documentModel.global.id;
  let setup: Awaited<ReturnType<typeof createTestOperationStore>>;
  const registry = new DocumentModelRegistry();
  registry.registerModules({ ...documentModelDocumentModelModule, version: 2 });

  beforeAll(async () => {
    setup = await createTestOperationStore();
  });
  afterAll(async () => {
    await setup.db.destroy();
    await setup.cleanup();
  });

  async function store(documentId: string, seed?: Operation, version = 0) {
    const create = createCreateDocumentOperation(
      documentId,
      model,
      {},
      { version },
    );
    await setup.store.apply(documentId, model, "document", "main", 0, (tx) => {
      tx.addOperations(create);
      if (seed) tx.addOperations(seed);
    });
  }

  function upgrade(
    documentId: string,
    input: Partial<UpgradeDocumentActionInput> = {},
  ) {
    const action = upgradeDocumentAction({
      documentId,
      model,
      fromVersion: 0,
      toVersion: 2,
      ...input,
    });
    return createUpgradeDocumentOperation(
      documentId,
      input.fromVersion ?? 0,
      input.toVersion ?? 2,
      {},
      { action },
    );
  }

  function read(documentId: string, bound?: number) {
    return readDocumentScope(
      setup.store,
      registry,
      undefined,
      documentId,
      "main",
      bound,
    );
  }

  it("requires the seed to fall within a positional read", async () => {
    const id = generateId();
    await store(id, upgrade(id));
    await expect(read(id, 0)).rejects.toMatchObject({ requestedVersion: 1 });
    const result = await read(id, 1);
    expect(extractModuleVersion(result.document)).toBe(2);
    expect(result.pendingUpgrades).toEqual([]);
    expect(result.validatedUpgrades).toEqual([]);
  });

  it("keeps the v1 requirement for an unseeded create", async () => {
    const id = generateId();
    await store(id);
    await expect(read(id)).rejects.toMatchObject({ requestedVersion: 1 });
  });

  it.each([
    { name: "a denied seed", row: { deniedReason: "denied" } },
    { name: "a failed seed", row: { error: "failed" } },
    { name: "a legacy zero seed", input: { toVersion: 0 } },
    { name: "a legacy create", version: 1 },
    { name: "a version-changing upgrade", input: { fromVersion: 1 } },
    { name: "a different model", input: { model: "other" } },
    { name: "a different document", input: { documentId: generateId() } },
  ])("keeps the v1 requirement for $name", async ({ row, input, version }) => {
    const id = generateId();
    await store(id, { ...upgrade(id, input), ...row }, version);
    await expect(read(id)).rejects.toMatchObject({ requestedVersion: 1 });
  });

  it("requires the seed's exact target even if a different version is installed", async () => {
    const id = generateId();
    await store(id, upgrade(id, { toVersion: 3 }));
    await expect(read(id)).rejects.toMatchObject({ requestedVersion: 3 });
  });
});
