import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { documentModels } from "./document-models.js";

type Manifest = { documentModels: { id: string; name: string }[] };

const manifest = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../powerhouse.manifest.json"),
    "utf8",
  ),
) as Manifest;

describe("powerhouse.manifest.json", () => {
  it("lists every document model the package exports, once", () => {
    const exported = [
      ...new Set(documentModels.map((m) => m.documentModel.global.id)),
    ].sort();
    const listed = manifest.documentModels.map((m) => m.id);
    expect([...listed].sort()).toEqual(exported);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it("names each listed model as its definition does", () => {
    const names = new Map(
      documentModels.map((m) => [
        m.documentModel.global.id,
        m.documentModel.global.name,
      ]),
    );
    for (const { id, name } of manifest.documentModels)
      expect(name, id).toBe(names.get(id));
  });
});
