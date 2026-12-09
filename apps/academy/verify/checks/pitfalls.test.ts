import { describe, expect, it } from "vitest";
import { readPage } from "../pages.ts";
import { pitfallFindings } from "./pitfalls.ts";

/** `line: match` for each pitfall a page with `body` repeats. */
const found = (body: string) =>
  pitfallFindings([
    readPage(
      "01-get-started/01-page.md",
      `---\ntitle: Page\ndescription: A page.\n---\n\n# Page\n\n${body}`,
    ),
  ]).map(
    ({ line, message }) =>
      `${line}: ${message.split(": a known false claim")[0]}`,
  );

const ts = (code: string) => "```ts\n" + code + "\n```\n";

describe("known false claims", () => {
  it("finds each claim at its line", () => {
    expect(
      found(
        [
          "Set `CI=true` to silence the update notice.",
          "It prints `No packages found in the project.`",
          ts(
            [
              "if (isDocumentZip(data)) {}",
              "const files = parseBulkArchive(data);",
              "const name = `${title}.${utils.fileExtension}.phd`;",
              "static override getNamespace(): string {}",
            ].join("\n"),
          ),
          ts('import { DateTime } from "luxon";'),
          "```graphql\nmutation { addTodoItem }\nquery { items {\n  id text } }\n```",
        ].join("\n\n"),
      ),
    ).toEqual([
      "8: `CI=true`",
      "10: `No packages found in the project.`",
      "13: `isDocumentZip(`",
      "14: `parseBulkArchive(`",
      "15: `${utils.fileExtension}.phd`",
      "16: `getNamespace():`",
      '21: `from "luxon"`',
      "26: `addTodoItem`",
      "27: `items { id text`",
    ]);
  });

  it("passes the correct forms", () => {
    expect(
      found(
        [
          "Set `CI=1` to silence the update notice.",
          "GitHub Actions sets `CI=true` for every job.",
          "It prints `No packages found in the project`.",
          "`isDocumentZip(data)` resolves to `true` for a document file.",
          ts(
            [
              "if (await isDocumentZip(data)) {}",
              "const files = await parseBulkArchive(data);",
              'const name = `${title}${utils.fileExtension.replace(/^\\./, ".")}.phd`;',
              "static override getNamespace(driveId: string): string {}",
            ].join("\n"),
          ),
          "Its name ends in `.<extension>.phd`, such as `invoice.phd`.",
          "Add `@types/luxon` as a dev dependency.",
          ts('import { DateTime } from "luxon";'),
          "```graphql\nmutation { addItem }\nquery { items { id label } }\n```",
        ].join("\n\n"),
      ),
    ).toEqual([]);
  });
});

describe("a pitfall with g or y flags", () => {
  it("matches every line, as without them", () => {
    const page = readPage(
      "01-get-started/01-page.md",
      "---\ntitle: Page\ndescription: A page.\n---\n\n# Page\n\nCI=true for the notice.\n\nCI=true for the notice.\n",
    );
    const pitfall = {
      in: "page" as const,
      pattern: /CI=true/gy,
      line: /notice/g,
      fact: "a fact",
    };
    expect(pitfallFindings([page], [pitfall]).map(({ line }) => line)).toEqual([
      8, 10,
    ]);
  });
});
