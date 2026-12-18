// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It creates a drive in an in-memory reactor, calls the
// agent's seed with the full client, and once seed resolves reads the drive's
// nodes and the Summer file's document, as 03-manage-drive-nodes.md lists them.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seed } from "../scripts/seed.js";
import { startSignedReactor } from "./signed-reactor.js";

let built: Awaited<ReturnType<typeof startSignedReactor>>;
let driveId: string;

beforeAll(async () => {
  built = await startSignedReactor();
  const drive = await built.client.drives.create({
    global: { name: "Library" },
  } as never);
  driveId = drive.header.id;
  await seed(built.client, driveId);
}, 60_000);

afterAll(() => built?.reactor.kill());

async function readingListFiles() {
  const page = await built.client.read.drives.listNodes(driveId);
  return page.results.filter(
    (node) =>
      node.kind === "file" &&
      "documentType" in node &&
      node.documentType === "project/reading-list",
  );
}

describe("seed", () => {
  it("adds one reading-list file named Summer to the drive", async () => {
    const files = await readingListFiles();
    expect(files.map((node) => node.name)).toEqual(["Summer"]);
  });

  it("puts both books in the Summer list", async () => {
    const [file] = await readingListFiles();
    expect(file).toBeDefined();
    const document: any = await built.client.read.get(file!.id);
    const books = (document.state.global.books as any[])
      .map(({ title, author }) => ({ title, author }))
      .sort((a, b) => a.title.localeCompare(b.title));
    expect(books).toEqual([
      { title: "Dune", author: "Frank Herbert" },
      { title: "Emma", author: "Jane Austen" },
    ]);
  });
});
