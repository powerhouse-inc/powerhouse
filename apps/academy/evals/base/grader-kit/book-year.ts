import type { DocumentModelGlobalState } from "document-model";
import { Kind, parse, print } from "graphql";
import { expect } from "vitest";

export function expectBookYear(
  model: DocumentModelGlobalState,
  version: number,
  expected: "Int" | "Int!",
) {
  const spec = model.specifications.find((entry) => entry.version === version);
  expect(spec, `missing version ${version} schema`).toBeDefined();
  const types = parse(spec!.state.global.schema).definitions.filter(
    (type) => type.kind === Kind.OBJECT_TYPE_DEFINITION,
  );
  const books = types
    .flatMap((type) => type.fields ?? [])
    .find((field) => field.name.value === "books");
  expect(books, "missing books in global state").toBeDefined();
  let bookType = books!.type;
  while (bookType.kind !== Kind.NAMED_TYPE) bookType = bookType.type;
  const book = types.find((type) => type.name.value === bookType.name.value);
  const year = book?.fields?.find((field) => field.name.value === "year");
  expect(year && print(year.type), "stored book.year").toBe(expected);

  const operation = spec!.modules
    .flatMap((module) => module.operations)
    .find((operation) => operation.name === "ADD_BOOK");
  expect(operation?.schema, "missing ADD_BOOK input").toBeTruthy();
  const input = parse(operation!.schema!)
    .definitions.filter(
      (type) => type.kind === Kind.INPUT_OBJECT_TYPE_DEFINITION,
    )
    .find((type) => type.name.value === "AddBookInput");
  const field = input?.fields?.find((field) => field.name.value === "year");
  expect(field && print(field.type), "ADD_BOOK input.year").toBe(expected);
}
