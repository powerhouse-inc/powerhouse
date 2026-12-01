import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildDocs, groupLabel } from "../docs-build/docs.js";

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

/** A docs section with an index page plus `files`, and where it ships. */
function docs(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "ph-docs-build-"));
  temporary.push(root);
  const sourceDir = join(root, "docs-next");
  for (const [path, contents] of Object.entries({
    "index.md": INDEX,
    ...files,
  })) {
    mkdirSync(dirname(join(sourceDir, path)), { recursive: true });
    writeFileSync(join(sourceDir, path), contents);
  }
  const source = join(root, "COMMANDS.md");
  writeFileSync(source, COMMANDS);
  const references = [
    {
      source,
      name: "cli-commands.md",
      title: "CLI commands",
      description: "Every command and its options.",
    },
  ];
  return { sourceDir, references, outDir: join(root, "dist", "docs") };
}

function shipped(outDir: string) {
  return readdirSync(outDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(outDir.length + 1)
        .replace(/\\/g, "/"),
    )
    .sort();
}

/** The problems of a section whose only other page is `contents`. */
function problemsOf(contents: string) {
  const options = docs({ "01-start/01-page.md": contents });
  const problems = buildDocs(options);
  expect(existsSync(options.outDir)).toBe(false);
  return problems;
}

/** The line and message of each problem of a page with `body`. */
const bodyProblems = (body: string) =>
  problemsOf(page("Page", "A page.", body)).map(({ line, message }) => [
    line,
    message,
  ]);

const JSX = "MDX: a JSX or HTML tag: write Markdown, or put it in code font";
const EXPRESSION = "MDX: a { } expression: put braces in code font";

describe("buildDocs", () => {
  it("ships the pages, a README of the index and every page, and the references", () => {
    const pages = {
      "02-document-models/01-how-they-work.md": page(
        "How document models work",
        "What a document model holds. Read it first.",
        "Next: [Add an operation](02-add-an-operation.md#steps).\n",
      ),
      "02-document-models/10-add-a-version.md": page(
        "Add a version",
        "Change a document model without breaking documents.",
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
      "_drafts/01-unfinished.md": "no frontmatter, and [a broken link](x.md)\n",
      "02-document-models/_notes.md": "<Notes />\n",
    };
    const options = docs(pages);

    expect(buildDocs(options)).toEqual([]);

    expect(readFileSync(join(options.outDir, "README.md"), "utf-8")).toBe(
      `# Powerhouse docs

These docs match the installed version.

## Pages

### Get started

- [Concepts](01-get-started/01-concepts.md): Documents, drives and operations: what they are.

### Document models

- [How document models work](02-document-models/01-how-they-work.md): What a document model holds. Read it first.
- [Add an operation](02-document-models/02-add-an-operation.md): Declare an operation: its input, errors and reducer.
- [State schema reference](02-document-models/03-reference/01-state.md): Every state schema builder.
- [Add a version](02-document-models/10-add-a-version.md): Change a document model without breaking documents.

### Legacy and migration

- [Legacy code](08-legacy-and-migration/01-legacy-code.md): Recognize a legacy document model.

### Reference

- [CLI commands](cli-commands.md): Every command and its options.
`,
    );
    expect(shipped(options.outDir)).toEqual([
      "01-get-started/01-concepts.md",
      "02-document-models/01-how-they-work.md",
      "02-document-models/02-add-an-operation.md",
      "02-document-models/03-reference/01-state.md",
      "02-document-models/10-add-a-version.md",
      "08-legacy-and-migration/01-legacy-code.md",
      "README.md",
      "cli-commands.md",
    ]);
    for (const path of Object.keys(pages).filter((p) => !p.includes("_"))) {
      expect(readFileSync(join(options.outDir, path), "utf-8")).toBe(
        pages[path as keyof typeof pages],
      );
    }
    expect(readFileSync(join(options.outDir, "cli-commands.md"), "utf-8")).toBe(
      COMMANDS,
    );
  });

  it("replaces what an earlier build shipped", () => {
    const options = docs({ "01-start/01-page.md": page("Page", "A page.") });
    mkdirSync(join(options.outDir, "09-removed"), { recursive: true });
    writeFileSync(join(options.outDir, "09-removed/01-old.md"), "old\n");

    expect(buildDocs(options)).toEqual([]);

    expect(shipped(options.outDir)).toEqual([
      "01-start/01-page.md",
      "README.md",
      "cli-commands.md",
    ]);
  });

  it("ignores MDX syntax and links in code, and reads pages with CRLF and a BOM", () => {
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
    const options = docs({
      "01-start/01-page.md": `\uFEFF${page("Page", "A page.", body)}`.replace(
        /\n/g,
        "\r\n",
      ),
    });

    expect(buildDocs(options)).toEqual([]);
  });

  it("checks anchors into the README and the references", () => {
    const options = docs({
      "01-start/01-page.md": page(
        "Page",
        "A page.",
        [
          "[ok](../README.md#pages)",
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
    });

    expect(
      buildDocs(options).map(({ line, message }) => [line, message]),
    ).toEqual([
      [12, "link to ../README.md#nowhere: README.md has no heading #nowhere"],
      [
        13,
        "link to ../cli-commands.md#nowhere: cli-commands.md has no heading #nowhere",
      ],
    ]);
  });

  it("checks the index's same-page anchors against README.md, which it ships as", () => {
    const options = docs({
      "index.md": `${INDEX}\n[Below](#more), [the list](#pages), [nowhere](#nowhere).\n\n## More\n`,
      "01-start/01-page.md": page("Page", "A page."),
    });

    expect(buildDocs(options)).toEqual([
      {
        file: "index.md",
        line: 10,
        message: "link to #nowhere: README.md has no heading #nowhere",
      },
    ]);
  });

  it("reads frontmatter whose closing --- has trailing spaces, and URLs in descriptions", () => {
    const options = docs({
      "01-start/01-page.md":
        "---\ntitle: Page\ndescription: See https://powerhouse.inc or write to a@b.c.\n---   \n\n# Page\n",
    });

    expect(buildDocs(options)).toEqual([]);
  });

  it("lists a section folder named reference apart from the references", () => {
    const options = docs({
      "09-reference/01-state.md": page("State reference", "Every builder."),
    });

    expect(buildDocs(options)).toEqual([]);

    expect(readFileSync(join(options.outDir, "README.md"), "utf-8")).toContain(
      "### Reference\n\n- [State reference](09-reference/01-state.md): Every builder.\n\n### Reference\n\n- [CLI commands](cli-commands.md): Every command and its options.\n",
    );
  });

  describe("fails, with the file and line of each problem, when", () => {
    it("a page has no frontmatter", () => {
      expect(problemsOf("# Page\n")).toEqual([
        {
          file: "01-start/01-page.md",
          line: 1,
          message:
            "no frontmatter: start the page with title and description between --- lines",
        },
      ]);
    });

    it("the frontmatter has no title or no description", () => {
      expect(problemsOf("---\ndescription: A page.\n---\n\n# Page\n")).toEqual([
        {
          file: "01-start/01-page.md",
          line: 1,
          message: "frontmatter has no title",
        },
      ]);
      expect(
        problemsOf("---\ntitle: Page\ndescription: ''\n---\n\n# Page\n"),
      ).toEqual([
        {
          file: "01-start/01-page.md",
          line: 1,
          message: "frontmatter has no description",
        },
      ]);
    });

    it("the frontmatter isn't valid YAML", () => {
      const lines = [
        "---\ntitle: Page\ndescription: Build it: the fast way.\n---\n\n# Page\n",
        "---\ntitle: `ph init` basics\ndescription: A page.\n---\n\n# Page\n",
        "---\ntitle: Page\ndescription: A page.\ndescription: Again.\n---\n\n# Page\n",
      ].map((contents) =>
        problemsOf(contents).map(({ line, message }) => [
          line,
          message.split(":")[0],
        ]),
      );

      expect(lines).toEqual([
        [[3, "frontmatter"]],
        [[2, "frontmatter"]],
        [[4, "frontmatter"]],
      ]);
    });

    it("the title or description holds a tag, an expression or a link", () => {
      const messages = (description: string) =>
        problemsOf(page("Page", description)).map(({ line, message }) => [
          line,
          message,
        ]);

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
      expect(
        problemsOf(
          "---\ntitle: !foo Page\ndescription: A page.\n---\n\n# Page\n",
        ).map(({ line, message }) => [line, message.split(":")[0]]),
      ).toEqual([[2, "frontmatter"]]);
      expect(
        buildDocs(
          docs({
            "01-start/01-page.md": page("Page", "Edit the `<name>.json` file."),
          }),
        ),
      ).toEqual([]);
    });

    it("the first # heading differs from the title", () => {
      expect(
        problemsOf(page("Page", "A page.").replace("# Page", "# Another page")),
      ).toEqual([
        {
          file: "01-start/01-page.md",
          line: 6,
          message: '# heading "Another page" differs from the title "Page"',
        },
      ]);
    });

    it("a page has no # heading", () => {
      expect(
        problemsOf("---\ntitle: Page\ndescription: A page.\n---\n\n## Page\n"),
      ).toEqual([
        { file: "01-start/01-page.md", line: 1, message: "no # heading" },
      ]);
    });

    it("a relative link resolves to no page in the output", () => {
      const options = docs({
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
      });

      expect(
        buildDocs(options).map(({ line, message }) => [line, message]),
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
        bodyProblems("[Academy](/academy/Build/intro)\n\n[ref]: /docs\n"),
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

    it("a page holds an import, a JSX or HTML tag, or an expression", () => {
      expect(
        bodyProblems(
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
        expect(bodyProblems(body)).toEqual([
          [line, expect.stringMatching(/^MDX: /)],
        ]);
      }
    });

    it("a link names a heading the target page doesn't have", () => {
      const options = docs({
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
      });

      expect(
        buildDocs(options).map(({ line, message }) => [line, message]),
      ).toEqual([
        [
          11,
          "link to 02-other.md#nowhere: 01-start/02-other.md has no heading #nowhere",
        ],
        [12, "link to #nowhere: 01-start/01-page.md has no heading #nowhere"],
      ]);
    });

    it("the index has a problem, or a page is MDX, outside a section or misnamed", () => {
      const options = docs({
        "index.md": INDEX.replace("These docs", "[These docs](/academy)"),
        "01-start/01-page.mdx": page("Page", "A page."),
        "02-loose.md": page("Loose", "Not in a section."),
        "03-more/02 a page.md": page("Spaced", "A space in its name."),
        "04-Upper/01-page.md": page("Upper", "An upper-case folder."),
      });

      expect(
        buildDocs(options).map(({ file, line, message }) => [
          file,
          line,
          message,
        ]),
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

    it("there is no index page", () => {
      const options = docs({ "01-start/01-page.md": page("Page", "A page.") });
      rmSync(join(options.sourceDir, "index.md"));

      expect(buildDocs(options)).toEqual([
        {
          file: "index.md",
          line: 1,
          message: "missing: README.md starts with its body",
        },
      ]);
    });
  });
});

describe("groupLabel", () => {
  it("drops the number and writes the folder name in sentence case", () => {
    expect(groupLabel("02-document-models")).toBe("Document models");
    expect(groupLabel("08-legacy-and-migration")).toBe("Legacy and migration");
    expect(groupLabel("connect")).toBe("Connect");
  });
});
