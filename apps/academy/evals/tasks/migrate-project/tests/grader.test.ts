// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It checks that no legacy form is left, in the forms
// base/test.sh's record_shape counts (a model's gen/ folder, a
// document-models/<name>/<name>.json spec, a subgraph that extends
// BaseSubgraph), and that the subgraphs the host finds all extend Subgraph.
// Then it checks the behavior the legacy project had: ADD_BOOK through
// `ReadingList` appends the book, and the `books` query returns a list's books
// through the stub host (grader-kit/stub-host.ts). No server, no reactor.
import { extractSubgraphs, Subgraph } from "@powerhousedao/reactor-api";
import { graphql } from "graphql";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";
import * as subgraphs from "../subgraphs/index.js";
import { apply, operationErrors } from "./grader-kit/model.js";
import {
  executableSchema,
  instantiateSubgraph,
  stubReadClient,
} from "./grader-kit/stub-host.js";

const project = fileURLToPath(new URL("..", import.meta.url));

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "node_modules") return [];
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

/** Each gen/ folder, <name>/<name>.json spec and BaseSubgraph class file. */
function legacyForms(): string[] {
  const found = new Set<string>();
  for (const path of filesUnder(join(project, "document-models"))) {
    const rel = relative(project, path).replaceAll("\\", "/");
    const gen = rel.indexOf("/gen/");
    if (gen !== -1) found.add(rel.slice(0, gen + "/gen/".length));
    else if (
      path.endsWith(".json") &&
      basename(dirname(path)) === basename(path, ".json")
    )
      found.add(rel);
  }
  for (const path of filesUnder(join(project, "subgraphs"))) {
    if (
      path.endsWith(".ts") &&
      /extends\s+BaseSubgraph\b/.test(readFileSync(path, "utf8"))
    )
      found.add(relative(project, path).replaceAll("\\", "/"));
  }
  return [...found].sort();
}

const books = [
  { id: "dune", title: "Dune", author: "Frank Herbert" },
  { id: "emma", title: "Emma", author: "Jane Austen" },
];
const document = apply(
  ReadingList,
  books.map((book) => ReadingList.actions.addBook(book)),
);

describe("the conversion", () => {
  it("leaves no legacy document model or legacy subgraph", () => {
    expect(legacyForms(), "legacy forms remain").toEqual([]);
  });

  it("leaves every subgraph extending Subgraph", () => {
    const legacy = extractSubgraphs(subgraphs)
      .filter((Class) => !(Class.prototype instanceof Subgraph))
      .map((Class) => Class.name);
    expect(legacy, "subgraph classes that don't extend Subgraph").toEqual([]);
  });
});

describe("ADD_BOOK", () => {
  it("adds each book to the end of the list, as before", () => {
    expect(document.header.documentType).toBe("project/reading-list");
    expect(operationErrors(document)).toEqual([null, null]);
    expect(document.state.global).toEqual({ books });
  });
});

describe("the books query", () => {
  const read = stubReadClient([document]);
  const withBooks = extractSubgraphs(subgraphs)
    .map((Class) => executableSchema(instantiateSubgraph(Class, read)))
    .filter((schema) => schema.getQueryType()?.getFields().books !== undefined);

  it("is served by one subgraph in subgraphs/", () => {
    expect(withBooks).toHaveLength(1);
  });

  it("returns the reading list's books, as before", async () => {
    const result = await graphql({
      schema: withBooks[0]!,
      source: `{ books(documentId: ${JSON.stringify(document.header.id)}) { title author } }`,
      contextValue: { clients: { read }, user: undefined },
    });
    expect(result.errors).toBeUndefined();
    expect(result.data?.books).toEqual(
      books.map(({ title, author }) => ({ title, author })),
    );
  });
});
