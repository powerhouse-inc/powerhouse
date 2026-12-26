import type { InProcessReactorModule } from "@powerhousedao/reactor";
import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import { afterAll, expect, it } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { TEST_OUTPUT, WITH_LEGACY_MODULES } from "../constants.js";
import { buildSignedReactor } from "../signed-reactor.js";
import { cpForce, mkdirRecursive, rmForce } from "../utils.js";

const outDir = join(TEST_OUTPUT, "legacy-model-reactor");
let reactorModule: InProcessReactorModule | undefined;

afterAll(async () => {
  reactorModule?.reactor.kill();
  await reactorModule?.database.destroy();
});

it("a reactor runs a legacy model that ph generate used to write", async () => {
  await rmForce(outDir);
  await mkdirRecursive(outDir);
  await cpForce(WITH_LEGACY_MODULES, outDir);
  const version = join(outDir, "document-models/ledger/v1");
  await writeFile(
    join(version, "src/reducers/entries.ts"),
    `import type { LedgerEntriesOperations } from "document-models/ledger/v1";

export const ledgerEntriesOperations: LedgerEntriesOperations = {
  addEntryOperation(state, action) {
    state.entries.push(action.input);
  },
  setTitleOperation(state, action) {
    state.title = action.input.title ?? null;
  },
};
`,
  );
  const { Ledger } = (await import(join(version, "module.ts"))) as {
    Ledger: DocumentModelModule;
  };

  const signed = await buildSignedReactor([Ledger]);
  reactorModule = signed.reactorModule;
  const { header } = await signed.client.create(Ledger.utils.createDocument());
  await signed.client.execute(header.id, "main", [
    Ledger.actions.setTitle({ title: "Cash" }),
    Ledger.actions.addEntry({ id: "e1", amount: 3 }),
  ]);

  const { state } = await signed.client.get(header.id);
  expect(state).toMatchObject({
    global: { title: "Cash", entries: [{ id: "e1", amount: 3 }] },
  });
});
