// Setup file for the grader's runs of the agent's tests. It wraps every
// operation reducer declared with defineDocumentModel, and breaks the one that
// REDUCER_MUTANT names as `<operation>:<mutant>`, such as `removeBook:other`.
// REDUCER_MUTANT=none changes nothing, to check that the tests pass under this
// setup. Each call the mutant changes appends a line to REDUCER_MUTANT_LOG.
import type * as DocumentModel from "document-model";
import { vi } from "vitest";

vi.mock("document-model", async (importOriginal) => {
  const { appendFileSync } = await import("node:fs");
  const original = await importOriginal<typeof DocumentModel>();
  const selected = process.env.REDUCER_MUTANT ?? "none";
  const log = process.env.REDUCER_MUTANT_LOG;
  const broke = () => {
    if (log) appendFileSync(log, `${selected}\n`);
  };

  type Book = { id: string; title: string; author: string };
  type State = { books: Book[] };
  type Input = { id: string; title: string; author: string };
  type Reduce = (state: State, input: Input, ...rest: unknown[]) => unknown;

  const indexOf = (state: State, id: string) =>
    state.books.findIndex((book) => book.id === id);
  /** Another book's index than `index`, or -1 when the list has no other. */
  const otherThan = (state: State, index: number) =>
    index === -1 || state.books.length < 2
      ? -1
      : (index + 1) % state.books.length;

  /** Does nothing: no change, and no error. */
  const skip = (): Reduce => () => {
    broke();
  };
  /** Accepts an id that isn't in the list, and changes nothing. */
  const acceptMissing =
    (reduce: Reduce): Reduce =>
    (state, input, ...rest) => {
      if (indexOf(state, input.id) !== -1) return reduce(state, input, ...rest);
      broke();
    };

  const mutants: Partial<Record<string, (reduce: Reduce) => Reduce>> = {
    "addBook:skip": skip,
    "addBook:swap":
      (reduce) =>
      (state, input, ...rest) => {
        broke();
        return reduce(
          state,
          { ...input, title: input.author, author: input.title },
          ...rest,
        );
      },
    "addBook:duplicate":
      (reduce) =>
      (state, input, ...rest) => {
        if (indexOf(state, input.id) === -1)
          return reduce(state, input, ...rest);
        broke();
        state.books.push({
          id: input.id,
          title: input.title,
          author: input.author,
        });
      },
    "removeBook:skip": skip,
    "removeBook:other":
      (reduce) =>
      (state, input, ...rest) => {
        const other = otherThan(state, indexOf(state, input.id));
        if (other === -1) return reduce(state, input, ...rest);
        broke();
        state.books.splice(other, 1);
      },
    "removeBook:missing": acceptMissing,
    "renameBook:skip": skip,
    "renameBook:other":
      (reduce) =>
      (state, input, ...rest) => {
        const other = otherThan(state, indexOf(state, input.id));
        if (other === -1) return reduce(state, input, ...rest);
        broke();
        state.books[other]!.title = input.title;
      },
    "renameBook:author":
      (reduce) =>
      (state, input, ...rest) => {
        const index = indexOf(state, input.id);
        if (index === -1) return reduce(state, input, ...rest);
        broke();
        state.books[index]!.author = input.title;
      },
    "renameBook:missing": acceptMissing,
  };
  const [target] = selected.split(":");
  const mutant = mutants[selected];
  if (selected !== "none" && !mutant) {
    throw new Error(`reducer-mutants.ts has no mutant ${selected}`);
  }

  type Operation = { reduce: Reduce };
  type Build = (operation: Operation) => unknown;
  type Builders = Record<"global" | "local", Build>;

  // The builders don't know an operation's name: it is the key the module's
  // callback returns the operation under, so wrap first and name afterwards.
  const nameAndWrap = (
    operations: (builders: Builders) => Record<string, unknown>,
    builders: Builders,
  ) => {
    const slots = new Map<unknown, { name?: string }>();
    const wrap =
      (build: Build): Build =>
      (operation) => {
        const slot: { name?: string } = {};
        const token = build({
          ...operation,
          reduce: (...args) =>
            (slot.name === target && mutant
              ? mutant(operation.reduce)
              : operation.reduce)(...args),
        });
        slots.set(token, slot);
        return token;
      };
    const declared = operations({
      global: wrap(builders.global),
      local: wrap(builders.local),
    });
    for (const [name, token] of Object.entries(declared)) {
      const slot = slots.get(token);
      if (slot) slot.name = name;
    }
    return declared;
  };

  const defineDocumentModel: typeof original.defineDocumentModel = (config) => {
    const context = original.defineDocumentModel(config);
    return {
      ...context,
      module: (key, moduleConfig) =>
        context.module(key, {
          ...moduleConfig,
          operations: (builders: Builders) =>
            nameAndWrap(moduleConfig.operations as never, builders) as never,
        } as typeof moduleConfig),
    };
  };

  return { ...original, defineDocumentModel };
});
