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

  it("reads pages with CRLF line ends and a BOM", () => {
    const options = docs({
      "index.md": `﻿${INDEX}`.replace(/\n/g, "\r\n"),
      "01-start/01-page.md": `﻿${page("Page", "A page.")}`.replace(
        /\n/g,
        "\r\n",
      ),
    });

    expect(buildDocs(options)).toEqual([]);
    expect(readFileSync(join(options.outDir, "README.md"), "utf-8")).toContain(
      "# Powerhouse docs\n\nThese docs match the installed version.\n\n## Pages\n\n### Start\n\n- [Page](01-start/01-page.md): A page.\n",
    );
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

  describe("writes nothing, naming the page, when the README index can't be rendered because", () => {
    it("a page has no frontmatter", () => {
      expect(problemsOf("# Page\n")).toEqual([
        { file: "01-start/01-page.md", line: 1, message: "no frontmatter" },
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
      for (const contents of [
        "---\ntitle: Page\ndescription: Build it: the fast way.\n---\n\n# Page\n",
        "---\ntitle: !foo Page\ndescription: A page.\n---\n\n# Page\n",
      ]) {
        const problems = problemsOf(contents);
        expect(problems.map(({ file, line }) => ({ file, line }))).toEqual([
          { file: "01-start/01-page.md", line: 1 },
        ]);
        expect(problems[0].message).toMatch(/^frontmatter: /);
      }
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

  it("leaves links, anchors, headings and MDX to the Academy's checks", () => {
    const options = docs({
      "01-start/01-page.md": page(
        "Page",
        "A page.",
        "[Missing](02-missing.md#steps) <Tabs /> {x}\n",
      ).replace("# Page", "# Another page"),
    });

    expect(buildDocs(options)).toEqual([]);
  });
});

describe("groupLabel", () => {
  it("drops the number and writes the folder name in sentence case", () => {
    expect(groupLabel("02-document-models")).toBe("Document models");
    expect(groupLabel("08-legacy-and-migration")).toBe("Legacy and migration");
    expect(groupLabel("connect")).toBe("Connect");
  });
});
