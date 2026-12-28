// Setup file for the grader's runs of the agent's tests. It wraps every
// operation reducer declared with defineDocumentModel, and breaks each call
// that adds one book to `books` the way REDUCER_MUTANT says:
//   drop: the book isn't added.
//   swap: the book is added with its title and author swapped.
//   none: nothing changes, to check that the tests pass under this setup.
// Each broken call appends a line to REDUCER_MUTANT_LOG.
import type * as DocumentModel from "document-model";
import { vi } from "vitest";

// All three entry points export the same builder. Instrument the one the
// project uses so a valid test suite is not rejected for its import path.
vi.mock("document-model", instrument);
vi.mock("document-model/core", instrument);
vi.mock("@powerhousedao/shared/definition", instrument);

async function instrument(importOriginal: <T>() => Promise<T>) {
  const { appendFileSync } = await import("node:fs");
  const original = await importOriginal<typeof DocumentModel>();
  const mutant = process.env.REDUCER_MUTANT ?? "none";
  const log = process.env.REDUCER_MUTANT_LOG;

  type Book = { title: unknown; author: unknown };
  const books = (state: unknown): Book[] | undefined => {
    const value = (state as { books?: unknown } | null | undefined)?.books;
    return Array.isArray(value) ? value : undefined;
  };

  /** The index of the one book in `after` that `before` doesn't hold. */
  const addedIndex = (before: string[], after: Book[]) => {
    const left = [...before];
    return after.findIndex((book) => {
      const index = left.indexOf(JSON.stringify(book));
      if (index === -1) return true;
      left.splice(index, 1);
      return false;
    });
  };

  const breakReducer =
    (reduce: (...args: unknown[]) => unknown) =>
    (state: unknown, ...rest: unknown[]) => {
      const before = books(state)?.map((book) => JSON.stringify(book));
      const result = reduce(state, ...rest);
      const after = books(result ?? state);
      if (mutant === "none" || !before || after?.length !== before.length + 1)
        return result;
      const index = addedIndex(before, after);
      const book = after[index]!;
      if (mutant === "drop") after.splice(index, 1);
      if (mutant === "swap")
        after[index] = { ...book, title: book.author, author: book.title };
      if (log) appendFileSync(log, `${mutant}\n`);
      return result;
    };

  type Operation = { reduce: (...args: unknown[]) => unknown };
  type Builders = Record<"global" | "local", (operation: Operation) => unknown>;
  const breakBuilders = (builders: Builders): Builders => ({
    global: (operation) =>
      builders.global({ ...operation, reduce: breakReducer(operation.reduce) }),
    local: (operation) =>
      builders.local({ ...operation, reduce: breakReducer(operation.reduce) }),
  });

  const defineDocumentModel: typeof original.defineDocumentModel = (config) => {
    const context = original.defineDocumentModel(config);
    return {
      ...context,
      module: (key, moduleConfig) =>
        context.module(key, {
          ...moduleConfig,
          operations: (builders: Builders) =>
            (moduleConfig.operations as (builders: Builders) => never)(
              breakBuilders(builders),
            ),
        } as typeof moduleConfig),
    };
  };

  return { ...original, defineDocumentModel };
}
