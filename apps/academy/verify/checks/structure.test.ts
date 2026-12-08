import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadDocs } from "../pages.ts";
import { CHECKS } from "./index.ts";

const temporary: string[] = [];

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const COMMANDS =
  "# Powerhouse CLI Commands (1.0.0)<br>\n\n## Table of Contents\n\n## Init <br>\n";

const INDEX = `---
title: Powerhouse docs
description: How to build a Powerhouse project. Start here.
---

# Powerhouse docs

These docs match the installed version.
`;

const page = (title: string, description: string, body = "") =>
  `---\ntitle: ${title}\ndescription: ${description}\n---\n\n# ${title}\n\n${body}`;

/** The structural findings of a docs section with an index page plus `files`. */
function findingsOf(files: Record<string, string>, { index = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "academy-verify-"));
  temporary.push(root);
  const sourceDir = join(root, "docs-next");
  const all = index ? { "index.md": INDEX, ...files } : files;
  for (const [path, contents] of Object.entries(all)) {
    mkdirSync(dirname(join(sourceDir, path)), { recursive: true });
    writeFileSync(join(sourceDir, path), contents);
  }
  mkdirSync(sourceDir, { recursive: true });
  const source = join(root, "COMMANDS.md");
  writeFileSync(source, COMMANDS);
  const docs = loadDocs(sourceDir, [
    {
      source,
      name: "cli-commands.md",
      title: "CLI commands",
      description: "Every command and its options.",
    },
  ]);
  return CHECKS.filter(({ category }) => category === "structure")
    .flatMap((check) => check.run(docs))
    .sort((a, b) => a.page.localeCompare(b.page) || a.line - b.line);
}

/** The line and message of each finding of the one page `contents`. */
const pageFindings = (contents: string) =>
  findingsOf({ "01-start/01-page.md": contents }).map(({ line, message }) => [
    line,
    message,
  ]);

const bodyFindings = (body: string) =>
  pageFindings(page("Page", "A page.", body));

const JSX = "MDX: a JSX or HTML tag: write Markdown, or put it in code font";
const EXPRESSION = "MDX: a { } expression: put braces in code font";

describe("structural checks", () => {
  it("pass a section with nested folders, links, anchors, drafts and notes", () => {
    expect(
      findingsOf({
        "02-document-models/01-how-they-work.md": page(
          "How document models work",
          "What a document model holds. Read it first.",
          "Next: [Add an operation](02-add-an-operation.md#steps).\n",
        ),
        "02-document-models/02-add-an-operation.md": page(
          "Add an operation",
          "'Declare an operation: its input, errors and reducer.'",
          "See [the index](../README.md) and [the reference](03-reference/01-state.md).\n\n## Steps\n",
        ),
        "02-document-models/03-reference/01-state.md": page(
          "State schema reference",
          "Every state schema builder.",
        ),
        "01-get-started/01-concepts.md": page(
          "Concepts",
          '"Documents, drives and operations: what they are."',
          "[Docs](https://powerhouse.inc), [mail](mailto:a@b.c), [top](#concepts).\n",
        ),
        "08-legacy-and-migration/01-legacy-code.md":
          "---\ntitle: Legacy code\ndescription: >\n  Recognize a legacy\n  document model.\n---\n\n# Legacy code\n",
        "_drafts/01-unfinished.md":
          "no frontmatter, and [a broken link](x.md)\n",
        "02-document-models/_notes.md": "<Notes />\n",
      }),
    ).toEqual([]);
  });

  it("ignore MDX syntax and links in code, and read pages with CRLF and a BOM", () => {
    const body = [
      "Wrap it in `<Suspense>` and return `Promise<Document>`, not `[x](/abs)`.",
      "Run `ph",
      "init` with `{ force }` and `--force`.",
      "",
      "```tsx",
      'import { Tabs } from "@theme/Tabs";',
      "export const x = 1;",
      "<Tabs>{/* note */}<details></details></Tabs>",
      "[a link](/academy/nowhere)",
      "```",
      "",
      "~~~~md",
      "```",
      "[still code](missing.md)",
      "~~~~",
      "",
      "> ```tsx",
      "> <Tabs>{x}</Tabs> [quoted code](missing.md)",
      "> ```",
      "",
      "- ```sh",
      "  ph generate {kind}",
      "  ```",
      "",
      "A note.[^1] An escaped \\<T\\> and \\{x\\}, and a < b.",
      "",
      "[^1]: See the release notes.",
      "",
    ].join("\n");
    expect(
      pageFindings(`﻿${page("Page", "A page.", body)}`.replace(/\n/g, "\r\n")),
    ).toEqual([]);
  });

  it("check anchors into the README and the references", () => {
    expect(
      findingsOf({
        "01-start/01-page.md": page(
          "Page",
          "A page.",
          [
            "[ok](../README.md#pages)",
            "[ok](../README.md#start)",
            "[ok](../cli-commands.md#init-)",
            "[ok](02-other.md#use-strict-mode)",
            "[ok](02-other.md#section-two)",
            "[missing](../README.md#nowhere)",
            "[missing](../cli-commands.md#nowhere)",
          ].join("\n"),
        ),
        "01-start/02-other.md": page(
          "Other",
          "Another page.",
          "## Use _strict_ mode\n\nSection two\n-----------\n",
        ),
      }).map(({ line, message }) => [line, message]),
    ).toEqual([
      [13, "link to ../README.md#nowhere: README.md has no heading #nowhere"],
      [
        14,
        "link to ../cli-commands.md#nowhere: cli-commands.md has no heading #nowhere",
      ],
    ]);
  });

  it("check the index's same-page anchors against README.md, which it ships as", () => {
    expect(
      findingsOf({
        "index.md": `${INDEX}\n[Below](#more), [the list](#pages), [nowhere](#nowhere).\n\n## More\n`,
        "01-start/01-page.md": page("Page", "A page."),
      }),
    ).toEqual([
      {
        page: "index.md",
        line: 10,
        message: "link to #nowhere: README.md has no heading #nowhere",
        severity: "error",
      },
    ]);
  });

  it("give a section named reference its own README anchor", () => {
    expect(
      findingsOf({
        "09-reference/01-state.md": page(
          "State reference",
          "Every builder.",
          "[Section](../README.md#reference) and [references](../README.md#reference-1).",
        ),
      }),
    ).toEqual([]);
  });

  it("read frontmatter whose closing --- has trailing spaces, and URLs in descriptions", () => {
    expect(
      pageFindings(
        "---\ntitle: Page\ndescription: See https://powerhouse.inc or write to a@b.c.\n---   \n\n# Page\n",
      ),
    ).toEqual([]);
  });
});

describe("structural checks fail, with the page and line of each problem, when", () => {
  it("a page has no frontmatter", () => {
    expect(pageFindings("# Page\n")).toEqual([
      [
        1,
        "no frontmatter: start the page with title and description between --- lines",
      ],
    ]);
  });

  it("the frontmatter has no title or no description", () => {
    expect(pageFindings("---\ndescription: A page.\n---\n\n# Page\n")).toEqual([
      [1, "frontmatter has no title"],
    ]);
    expect(
      pageFindings("---\ntitle: Page\ndescription: ''\n---\n\n# Page\n"),
    ).toEqual([[1, "frontmatter has no description"]]);
  });

  it("the frontmatter isn't valid YAML", () => {
    const lines = [
      "---\ntitle: Page\ndescription: Build it: the fast way.\n---\n\n# Page\n",
      "---\ntitle: `ph init` basics\ndescription: A page.\n---\n\n# Page\n",
      "---\ntitle: Page\ndescription: A page.\ndescription: Again.\n---\n\n# Page\n",
      "---\ntitle: !foo Page\ndescription: A page.\n---\n\n# Page\n",
    ].map((contents) =>
      pageFindings(contents).map(([line, message]) => [
        line,
        String(message).split(":")[0],
      ]),
    );

    expect(lines).toEqual([
      [[3, "frontmatter"]],
      [[2, "frontmatter"]],
      [[4, "frontmatter"]],
      [[2, "frontmatter"]],
    ]);
  });

  it("the frontmatter has a tab, with the file line in the finding and no other line in its message", () => {
    expect(
      pageFindings(
        "---\ntitle: Page\ndescription:\n\tA page.\n---\n\n# Page\n",
      ),
    ).toEqual([
      [4, "frontmatter: Tabs are not allowed as indentation"],
      [4, "frontmatter: Implicit map keys need to be followed by map values"],
    ]);
  });

  it("the title or description holds a tag, an expression or a link", () => {
    const messages = (description: string) =>
      pageFindings(page("Page", description));

    expect(messages("Edit the <name>.json file.")).toEqual([
      [
        3,
        expect.stringMatching(
          /^frontmatter description: MDX: Expected a closing tag for `<name>`/,
        ),
      ],
    ]);
    expect(messages("Pass {props} on.")).toEqual([
      [3, `frontmatter description: ${EXPRESSION}`],
    ]);
    for (const description of [
      "Read [the other page](02-other.md) first.",
      "See ![the diagram](diagram.png) first.",
    ]) {
      expect(messages(description)).toEqual([
        [
          3,
          "frontmatter description has a relative link or image: the README lists it from another folder, so put it in the page instead",
        ],
      ]);
    }
    expect(messages("Edit the `<name>.json` file.")).toEqual([]);
  });

  it("the first # heading differs from the title", () => {
    expect(
      pageFindings(page("Page", "A page.").replace("# Page", "# Another page")),
    ).toEqual([[6, '# heading "Another page" differs from the title "Page"']]);
  });

  it("a page has a second # heading, or its only one is in a quote", () => {
    expect(bodyFindings("Text.\n\n# Another top heading\n")).toEqual([
      [10, "a second # heading: make it ## or lower"],
    ]);
    expect(
      pageFindings(
        "---\ntitle: Page\ndescription: A page.\n---\n\n> # Page\n\n## Steps\n",
      ),
    ).toEqual([[1, "no # heading"]]);
  });

  it("a page has no # heading", () => {
    expect(
      pageFindings("---\ntitle: Page\ndescription: A page.\n---\n\n## Page\n"),
    ).toEqual([[1, "no # heading"]]);
  });

  it("a relative link resolves to no shipped page", () => {
    expect(
      findingsOf({
        "01-start/01-page.md": page(
          "Page",
          "A page.",
          [
            "[Missing](02-missing.md#steps)",
            "[Draft](../_drafts/01-draft.md)",
            "[Index](../index.md)",
            "[Outside](../../README.md)",
            "[Folder](../01-start/)",
            "See [the guide](",
            "03-missing.md) and ![a logo](logo.png).",
            "",
            "> [g]: 04-missing.md",
          ].join("\n"),
        ),
        "_drafts/01-draft.md": page("Draft", "Not shipped."),
      }).map(({ line, message }) => [line, message]),
    ).toEqual([
      [
        8,
        "link to 02-missing.md#steps: the docs have no 01-start/02-missing.md",
      ],
      [
        9,
        "link to ../_drafts/01-draft.md: the docs have no _drafts/01-draft.md",
      ],
      [10, "link to ../index.md: the docs have no index.md"],
      [11, "link to ../../README.md: the docs have no ../README.md"],
      [12, "link to ../01-start/: the docs have no 01-start/"],
      [13, "link to 03-missing.md: the docs have no 01-start/03-missing.md"],
      [14, "link to logo.png: the docs have no 01-start/logo.png"],
      [16, "link to 04-missing.md: the docs have no 01-start/04-missing.md"],
    ]);
  });

  it("a link uses a site path", () => {
    expect(
      bodyFindings(
        "[Academy](/academy/Build/intro) [mail](MAILTO:a@b.c) [web](HTTP://example.com)\n\n[ref]: /docs\n",
      ),
    ).toEqual([
      [
        8,
        "link to the site path /academy/Build/intro: link a relative .md file or a full https:// URL",
      ],
      [
        10,
        "link to the site path /docs: link a relative .md file or a full https:// URL",
      ],
    ]);
  });

  it("a link has a scheme other than http, https or mailto", () => {
    const targets = [
      "file:///Users/me/x.md",
      "C:/docs/x.md",
      "javascript:alert(1)",
      "vscode://file/x",
      "tel:123",
      "//example.com/a",
    ];
    expect(
      bodyFindings(targets.map((target) => `[x](${target})`).join("\n")),
    ).toEqual(
      targets.map((target, index) => [
        8 + index,
        `link to ${target}: only http, https and mailto links open for every reader: link a relative .md file or a full https:// URL`,
      ]),
    );
  });

  it("a reference link has no definition", () => {
    expect(
      bodyFindings(
        [
          "See [the docs][docs], [`ph init`][init] and [Setup][].",
          "Defined: [ok][ok]. Escaped: \\[a\\][b\\]. Code: `[a][b]`.",
          "",
          "[ok]: https://powerhouse.inc",
        ].join("\n"),
      ),
    ).toEqual(
      ["docs", "init", "Setup"].map((label) => [
        8,
        `reference link [${label}] has no definition, so it shows as plain text: add \`[${label}]: <url>\` or write an inline link`,
      ]),
    );
  });

  it("a code fence is never closed", () => {
    expect(
      bodyFindings(
        ["````bash", "ph init", "```", "", "[x](missing.md) <Tabs />"].join(
          "\n",
        ),
      ),
    ).toEqual([
      [
        8,
        "this fence is never closed, so the rest of its block reads as code: close it with ```` on its own line",
      ],
    ]);
    expect(
      bodyFindings(
        "- ```sh\n  ph init\n\nAfter the list.\n\n> ~~~\n> quoted\n",
      ),
    ).toEqual([
      [
        8,
        "this fence is never closed, so the rest of its block reads as code: close it with ``` on its own line",
      ],
      [
        13,
        "this fence is never closed, so the rest of its block reads as code: close it with ~~~ on its own line",
      ],
    ]);
  });

  it("a link points at monorepo source on GitHub", () => {
    const source =
      "https://github.com/powerhouse-inc/powerhouse/blob/main/x.ts";
    const message = `link to monorepo source ${source}: name the import or the file in the reader's project instead`;
    expect(
      bodyFindings(
        [
          `See [the reducer](${source}) and [the repo](https://github.com/powerhouse-inc/powerhouse).`,
          `See [the code][c], ${source} and [x](<${source}>).`,
          "",
          "```md",
          `[x](${source})`,
          "```",
          "",
          `[c]: ${source}`,
        ].join("\n"),
      ),
    ).toEqual([
      [8, message],
      [9, message],
      [9, message],
      [15, message],
    ]);
    const raw = [
      "https://raw.githubusercontent.com/powerhouse-inc/powerhouse/main/x.ts",
      "https://github.com/powerhouse-inc/powerhouse/commit/abc123",
      "https://github.com/powerhouse-inc/powerhouse/blame/main/x.ts",
    ];
    expect(
      bodyFindings(raw.map((target) => `[x](${target})`).join("\n")),
    ).toEqual(
      raw.map((target, index) => [
        8 + index,
        `link to monorepo source ${target}: name the import or the file in the reader's project instead`,
      ]),
    );
  });

  it("a page holds an import, a JSX or HTML tag, or an expression", () => {
    expect(
      bodyFindings(
        [
          'import Tabs from "@theme/Tabs";',
          "",
          "<Tabs />",
          "",
          "<details><summary>More</summary></details>",
          "",
          "Pass {props.name} through.",
        ].join("\n"),
      ),
    ).toEqual([
      [8, "MDX: an import or export line"],
      [10, JSX],
      [12, JSX],
      [14, EXPRESSION],
    ]);
  });

  it("a page isn't valid MDX", () => {
    for (const [body, line] of [
      ["Replace <name> with the model name.", 8],
      ["Read <https://example.com>.", 8],
      ["<!-- a comment -->", 8],
      ["Keep count<limit at all times.", 8],
      ["An unclosed {", 8],
      ["Text.\n\n<details\nopen>", 10],
      ["> ```\n> code\n\nThen {not code}.", 11],
    ] as const) {
      expect(bodyFindings(body)).toEqual([
        [line, expect.stringMatching(/^MDX: /)],
      ]);
    }
  });

  it("a link names a heading the target page doesn't have", () => {
    expect(
      findingsOf({
        "01-start/01-page.md": page(
          "Page",
          "A page.",
          [
            "[ok](02-other.md#add-an-operation-with-ph-generate)",
            "[ok](02-other.md#notes-1)",
            "[ok](#a-heading)",
            "[missing](02-other.md#nowhere)",
            "[missing](#nowhere)",
            "",
            "## A heading",
          ].join("\n"),
        ),
        "01-start/02-other.md": page(
          "Other",
          "Another page.",
          "## Add an operation, with `ph generate`\n\n## Notes\n\n## Notes\n",
        ),
      }).map(({ line, message }) => [line, message]),
    ).toEqual([
      [
        11,
        "link to 02-other.md#nowhere: 01-start/02-other.md has no heading #nowhere",
      ],
      [12, "link to #nowhere: 01-start/01-page.md has no heading #nowhere"],
    ]);
  });

  it("the index has a problem, or a page is MDX, outside a section or misnamed", () => {
    expect(
      findingsOf({
        "index.md": INDEX.replace("These docs", "[These docs](/academy)"),
        "01-start/01-page.mdx": page("Page", "A page."),
        "02-loose.md": page("Loose", "Not in a section."),
        "03-more/02 a page.md": page("Spaced", "A space in its name."),
        "04-Upper/01-page.md": page("Upper", "An upper-case folder."),
      }).map(({ page, line, message }) => [page, line, message]),
    ).toEqual([
      ["01-start/01-page.mdx", 1, "an MDX file: write the page as .md"],
      ["02-loose.md", 1, "a page outside a section folder: move it into one"],
      [
        "03-more/02 a page.md",
        1,
        "a folder or file name that isn't NN-kebab-case: name it like 02-create-a-project.md",
      ],
      [
        "04-Upper/01-page.md",
        1,
        "a folder or file name that isn't NN-kebab-case: name it like 02-create-a-project.md",
      ],
      [
        "index.md",
        8,
        "link to the site path /academy: link a relative .md file or a full https:// URL",
      ],
    ]);
  });

  it("a page runs past 250 lines", () => {
    const at = (lines: number) =>
      page("Page", "A page.", "Line.\n".repeat(lines - 7));
    expect(pageFindings(at(250))).toEqual([]);
    expect(pageFindings(at(260))).toEqual([
      [251, "260 lines: split the page, which must stay at or under 250"],
    ]);
  });

  it("two pages share a page ID", () => {
    expect(
      findingsOf({
        "01-start/01-page.md": page("Page", "A page."),
        "01-start/02-page.md": page("Page", "Another page."),
      }).map(({ page, message }) => [page, message]),
    ).toEqual([
      [
        "01-start/02-page.md",
        "page ID start/page is also 01-start/01-page.md: rename one of them",
      ],
    ]);
  });

  it("there is no index page", () => {
    expect(
      findingsOf(
        { "01-start/01-page.md": page("Page", "A page.") },
        { index: false },
      ),
    ).toEqual([
      {
        page: "index.md",
        line: 1,
        message: "missing: ph-cli renders README.md from its body",
        severity: "error",
      },
    ]);
  });
});
