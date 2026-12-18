// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It builds every Switchboard processor through the factory
// list codegen keeps, once per drive, and delivers the drives' operations and
// then the reading lists' as the reactor does (grader-kit/processor-host.ts).
// It then reads the book_counts table, as 07-processors/06-test-a-processor.md
// describes.
import { afterAll, describe, expect, it } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";
import { processorFactoryBuilders } from "../processors/switchboard.js";
import { replay } from "./grader-kit/model.js";
import { stubProcessorHost } from "./grader-kit/processor-host.js";

const host = stubProcessorHost();
afterAll(() => host.destroy());

function readingList(books: { title: string; author: string }[]) {
  const { actions, reducer, utils } = ReadingList;
  return replay(
    utils.createDocument(),
    reducer,
    books.map((book) =>
      actions.addBook({ id: book.title.toLowerCase(), ...book }),
    ),
  );
}

/** Each drive's book counts, from every namespace that has a row for it. */
async function bookCounts(): Promise<Record<string, number[]>> {
  const counts: Record<string, Set<number>> = {};
  for (const row of await host.rows("book_counts"))
    (counts[String(row.drive_id)] ??= new Set()).add(Number(row.books));
  return Object.fromEntries(
    Object.entries(counts).map(([driveId, values]) => [driveId, [...values]]),
  );
}

describe("the book counts processor", () => {
  // A namespace may hold rows for every drive, as long as each row is right.
  it("counts the books added in each drive", async () => {
    await host.runDrives(processorFactoryBuilders, {
      "drive-1": [
        readingList([
          { title: "Dune", author: "Frank Herbert" },
          { title: "Emma", author: "Jane Austen" },
        ]),
        readingList([{ title: "Ulysses", author: "James Joyce" }]),
      ],
      "drive-2": [readingList([{ title: "Beloved", author: "Toni Morrison" }])],
    });

    expect(await bookCounts()).toEqual({ "drive-1": [3], "drive-2": [1] });
  });
});
