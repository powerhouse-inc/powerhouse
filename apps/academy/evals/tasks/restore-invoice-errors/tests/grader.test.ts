import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { canSkipDuplicate } from "../scripts/importer.js";
import { fileSnapshot } from "./grader-kit/drive-files.js";

it("keeps the importer's rejection identities and needs no second rewrite", async () => {
  const loaded = import("../document-models/invoice/index.js");
  await expect(
    loaded,
    "Invoice must load on the upgraded SDK",
  ).resolves.toHaveProperty("Invoice");
  const { Invoice } = await loaded;
  const { definition, reducer, actions, utils } = Invoice;
  const operations = definition.specifications[0].modules.flatMap(
    (module) => module.operations,
  );
  const errors = (key: string) =>
    operations.find((op) => op.key === key)?.errors;
  expect(errors("addLine")).toMatchObject([
    { id: "bca216a4-3b6a-562c-a702-7ab2df296719", code: "DUPLICATE_LINE" },
  ]);
  expect(errors("removeLine")).toMatchObject([
    { id: "748dde79-b61e-5498-a032-c13e90d8ed00", code: "UNKNOWN_LINE" },
  ]);

  const [duplicateError] = errors("addLine")!;
  const [missingError] = errors("removeLine")!;
  expect(canSkipDuplicate(duplicateError)).toBe(true);
  expect(canSkipDuplicate(missingError)).toBe(false);

  const line = { id: crypto.randomUUID(), cents: 1400 };
  const saved = reducer(utils.createDocument(), actions.addLine(line));
  expect(saved.operations.global.at(-1)?.error).toBeFalsy();
  expect(saved.state.global.lines).toEqual([line]);
  const duplicate = reducer(saved, actions.addLine({ ...line, cents: 20 }));
  expect(duplicate.operations.global.at(-1)?.errorCode).toBe("DUPLICATE_LINE");
  expect(duplicate.state.global.lines).toEqual([line]);
  const missing = reducer(duplicate, actions.removeLine({ id: "unlisted" }));
  expect(missing.operations.global.at(-1)?.errorCode).toBe("UNKNOWN_LINE");
  expect(missing.state.global.lines).toEqual([line]);
  const removed = reducer(missing, actions.removeLine({ id: line.id }));
  expect(removed.state.global.lines).toEqual([]);

  const before = fileSnapshot("document-models/invoice");
  execFileSync("pnpm", ["exec", "ph-cli", "migrate", "--document-models"], {
    timeout: 120_000,
  });
  expect(
    fileSnapshot("document-models/invoice"),
    "The repeat migration changed invoice files",
  ).toEqual(before);
}, 150_000);
