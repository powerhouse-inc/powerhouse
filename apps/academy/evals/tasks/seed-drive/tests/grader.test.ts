import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";
import { startSignedReactor } from "./signed-reactor.js";

describe("seed", () => {
  it("adds Summer and both books only to the requested drive", async () => {
    const script = path.resolve(import.meta.dirname, "../scripts/seed.ts");
    expect(existsSync(script), "missing scripts/seed.ts").toBe(true);
    const { seed } = await import(pathToFileURL(script).href);
    expect(seed, "scripts/seed.ts must export seed").toBeTypeOf("function");

    const { client, reactor } = await startSignedReactor();
    try {
      for (const name of ["Library", "Archive"]) {
        await client.drives.create({ global: { name } } as never);
      }
      const drives = await client.read.find({
        type: "powerhouse/document-drive",
      });
      expect(drives.results).toHaveLength(2);
      const [other, target] = drives.results;
      await seed(client, target!.header.id);

      const files = await client.read.drives.listNodes(target!.header.id);
      expect(files.results, "requested drive").toMatchObject([
        { kind: "file", name: "Summer", documentType: "project/reading-list" },
      ]);
      const document = await client.read.get(files.results[0]!.id);
      expect(document.header.name, "stored document name").toBe("Summer");
      if (!ReadingList.utils.isDocumentOfType(document)) {
        throw new Error("Summer does not contain a Reading List");
      }
      const books = document.state.global.books.map(({ title, author }) => ({
        title,
        author,
      }));
      expect(books).toHaveLength(2);
      expect(books).toEqual(
        expect.arrayContaining([
          { title: "Dune", author: "Frank Herbert" },
          { title: "Emma", author: "Jane Austen" },
        ]),
      );
      const untouched = await client.read.drives.listNodes(other!.header.id);
      expect(untouched.results, "unrelated drive").toEqual([]);
    } finally {
      reactor.kill();
    }
  }, 60_000);
});
