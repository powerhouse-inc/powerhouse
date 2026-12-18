import type { IReactorClient } from "@powerhousedao/reactor";
import { generateId } from "document-model";
import { ReadingList } from "../document-models/reading-list/index.js";

/** Adds a reading list named Summer, with two books, to the drive. */
export async function seed(
  client: IReactorClient,
  driveId: string,
): Promise<void> {
  const list = await client.read.newDocument("project/reading-list", {
    name: "Summer",
  });
  const added = await client.write.drives.addFile(driveId, list);
  await added.readable;

  const books = await client.write.execute(added.documentId, "main", [
    ReadingList.actions.addBook({
      id: generateId(),
      title: "Dune",
      author: "Frank Herbert",
    }),
    ReadingList.actions.addBook({
      id: generateId(),
      title: "Emma",
      author: "Jane Austen",
    }),
  ]);
  await books.readable;
}
