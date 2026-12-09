import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { parse } from "yaml";
import { createServer } from "node:http";
import { afterAll, describe, expect, it, vi } from "vitest";
import { formatFindings } from "./check.ts";
import { ACADEMY_DIR, loadDocs } from "./pages.ts";
import { valeFindings } from "./vale-check.ts";
import {
  WORD_LIST_EXCLUSIONS,
  checkedTerms,
  generatedRules,
} from "./vale-rules.ts";
import { GOOGLE_DIR, download, ensureVale } from "./vale.ts";

const page = (body: string, description = "A page for a Vale rule test.") =>
  `---\ntitle: Fixture\ndescription: ${description}\n---\n\n# Fixture\n\n${body}\n`;

/** The first body line of `page()`. */
const BODY = 8;

type Fixture = {
  rule: string;
  trigger?: string;
  clean: string;
  /** Where the clean page lives, when the folder matters. */
  cleanPath?: string;
};

const FIXTURES: Fixture[] = [
  {
    rule: "Powerhouse.Legacy",
    trigger: "A legacy model keeps its `gen/` folder.",
    clean:
      "A legacy document model keeps its `gen/` folder. See [Legacy code](01-legacy-code.md).",
  },
  {
    rule: "Powerhouse.Legacy",
    clean: "A legacy model keeps its `gen/` folder.",
    cleanPath: "13-legacy-and-migration/01-fixture.md",
  },
  {
    rule: "Powerhouse.EmDash",
    trigger: "Run the build — then publish it.",
    clean: "Run the build, then publish it.",
  },
  {
    rule: "Powerhouse.Filler",
    trigger: "Adding a module is easy.",
    clean: "To add a module, run `ph generate`.",
  },
  {
    rule: "Powerhouse.Opening",
    trigger: "This page describes reducers.",
    clean: "A reducer applies an action to the state.",
  },
  {
    rule: "Powerhouse.Opening",
    clean:
      "A reducer applies an action to the state.\n\nThis section covers the reducers of a model.",
  },
  {
    rule: "Powerhouse.Opening",
    clean:
      "A reducer applies an action to the state.\n\n```bash\n# install\nThis page covers the reducers\n```",
  },
  {
    rule: "Powerhouse.LinkText",
    trigger: "To add an operation, see [here](02-add-operations.md).",
    clean: "See [Add an operation](02-add-operations.md).",
  },
  {
    rule: "Powerhouse.LinkText",
    trigger: "To learn more, click here.",
    clean:
      "The parser reads `[here](x.md)` as a link.\n\n```md\nSee [here](x.md), or click here.\n```",
  },
  {
    rule: "Powerhouse.Recap",
    trigger: "## Summary\n\nReducers apply actions.",
    clean: "## Show a summary field\n\nThe editor shows it.",
  },
  {
    rule: "Powerhouse.Terms",
    trigger: "Open the drive editor in Connect.",
    clean: "Open the drive app in Connect.",
  },
  {
    rule: "Powerhouse.Terms",
    clean:
      "Connect shows the app name in the title. Publish the app in the App Store.",
  },
  {
    rule: "Powerhouse.WordList",
    trigger: "Copy the url of the drive.",
    clean: "Copy the URL of the drive.",
  },
  {
    rule: "Powerhouse.WordListCase",
    trigger: "Select the check box.",
    clean: "Select the checkbox.",
  },
  {
    rule: "Powerhouse.WordListCase",
    clean: "Components must not touch `window` while they render.",
  },
  {
    rule: "Vale.Spelling",
    trigger: "Documents you recieve are stored.",
    clean: "Subgraphs read documents with Kysely and PGlite.",
  },
  {
    rule: "Google.OxfordComma",
    trigger: "Add drives, documents and editors.",
    clean: "Add drives, documents, and editors.",
  },
];

/** Phrases on one page, each with the rule that must flag it. */
const SCRATCH: [string, string][] = [
  ["Files you recieve go to the drive.", "Vale.Spelling"],
  ["Open the drive editor.", "Powerhouse.Terms"],
  ["Restart the dev server.", "Powerhouse.Terms"],
  ["Run the build — then publish it.", "Powerhouse.EmDash"],
  ["To learn more, click here.", "Powerhouse.LinkText"],
];

const root = mkdtempSync(join(tmpdir(), "docs-next-vale-test-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const write = (path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
FIXTURES.forEach((fixture, index) => {
  if (fixture.trigger) write(`trigger-${index}.md`, page(fixture.trigger));
  write(fixture.cleanPath ?? `clean-${index}.md`, page(fixture.clean));
});
write("scratch.md", page(SCRATCH.map(([text]) => text).join("\n\n")));
write(
  "description.md",
  page("Reducers apply actions.", "Documents you recieve."),
);
write(
  "description-code.md",
  page(
    "Reducers apply actions.",
    "Call `ph.AttachmentRef()` through `reactor-mcp`.",
  ),
);
write("_skipped.md", page("Files you recieve go to the drive."));

const findings = valeFindings(loadDocs(root, []));
const on = (path: string) =>
  findings.filter((finding) => finding.page === path);

describe("Vale rules", () => {
  FIXTURES.forEach((fixture, index) => {
    const clean = fixture.cleanPath ?? `clean-${index}.md`;
    if (fixture.trigger) {
      it(`${fixture.rule} flags: ${fixture.trigger}`, () => {
        expect(
          on(`trigger-${index}.md`).map((finding) => finding.message),
        ).toContainEqual(expect.stringMatching(`^${fixture.rule}: `));
      });
    }
    it(`${fixture.rule} passes: ${clean}: ${fixture.clean}`, () => {
      expect(formatFindings(on(clean))).toBe("");
    });
  });

  it.each(SCRATCH.map(([text, rule], index) => [text, rule, BODY + index * 2]))(
    "a scratch page fails on: %s, with %s",
    (_, rule, line) => {
      const rules = on("scratch.md")
        .filter((finding) => finding.line === line)
        .map(
          (finding) => `${finding.message.split(":")[0]} (${finding.severity})`,
        );
      expect(rules).toEqual([`${rule} (error)`]);
    },
  );

  it("flags an em dash with Powerhouse.EmDash only, not Google.EmDash too", () => {
    const index = FIXTURES.findIndex((f) => f.rule === "Powerhouse.EmDash");
    expect(
      on(`trigger-${index}.md`).map((finding) => finding.message.split(":")[0]),
    ).toEqual(["Powerhouse.EmDash"]);
  });

  it("checks the description as Markdown on its frontmatter line", () => {
    expect(formatFindings(on("description.md"))).toBe(
      "docs-next/description.md:3: Vale.Spelling: Did you really mean 'recieve'?",
    );
    expect(formatFindings(on("description-code.md"))).toBe("");
  });

  it("skips files that start with _", () => {
    expect(on("_skipped.md")).toEqual([]);
  });
});

describe("generated Vale rules", () => {
  it.each(
    [...generatedRules()].map(([path, content]) => [
      relative(ACADEMY_DIR, path),
      content,
    ]),
  )("%s matches its source: run `pnpm vale:rules`", (path, content) => {
    expect(readFileSync(join(ACADEMY_DIR, path), "utf-8")).toBe(content);
  });

  it("excludes only entries the pinned Google word list has", () => {
    const keys = ["WordList", "WordListCase"].flatMap((name) =>
      Object.keys(
        parse(readFileSync(join(GOOGLE_DIR, `${name}.yml`), "utf-8")).swap,
      ),
    );
    expect(
      Object.keys(WORD_LIST_EXCLUSIONS).filter((key) => !keys.includes(key)),
    ).toEqual([]);
  });

  it("maps each checked phrase to the terms of its row", () => {
    const table = (use: string) =>
      `| Use | Not | Checked |\n| --- | --- | --- |\n| document model | doc model | \`doc model\` |\n| ${use} | x | \`the x\` |\n| scope (\`global\`) | layer | |\n`;
    expect(checkedTerms(table("Connect, Switchboard"))).toEqual({
      "doc model": "document model",
      "the x": "Connect|Switchboard",
    });
    expect(() => checkedTerms(table("scope (`global`)"))).toThrow(
      /must list only terms/,
    );
  });
});

describe("installing Vale", () => {
  it("gives up on a download with no answer, and says what to do", async () => {
    const server = createServer(() => {});
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as { port: number };
    try {
      await expect(
        download(`http://127.0.0.1:${port}/vale.tar.gz`, "0", 200),
      ).rejects.toThrow(
        /failed \(no answer in 0\.2 s\)\. .*set VALE_BIN to its path/,
      );
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  it("names the cause when the download can't connect", async () => {
    const server = createServer();
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as { port: number };
    await new Promise((done) => server.close(done));
    await expect(
      download(`http://127.0.0.1:${port}/vale.tar.gz`, "0"),
    ).rejects.toThrow(/ failed \(connect ECONNREFUSED 127\.0\.0\.1:\d+\)\. /);
  });

  const withBin = (bin: string, run: () => void) => {
    const before = process.env.VALE_BIN;
    process.env.VALE_BIN = bin;
    try {
      run();
    } finally {
      if (before === undefined) delete process.env.VALE_BIN;
      else process.env.VALE_BIN = before;
    }
  };

  it("uses VALE_BIN, and fails clearly when it doesn't run", () => {
    withBin(join(root, "no-vale"), () =>
      expect(() => ensureVale()).toThrow(
        /^VALE_BIN is .*no-vale, which doesn't run/,
      ),
    );
  });

  it.skipIf(process.platform === "win32")(
    "warns when VALE_BIN isn't the pinned version",
    () => {
      const bin = join(root, "old-vale");
      writeFileSync(bin, '#!/bin/sh\necho "vale version 3.0.0"\n', {
        mode: 0o755,
      });
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        withBin(bin, () => expect(ensureVale()).toBe(bin));
        expect(warn).toHaveBeenCalledWith(
          "VALE_BIN is Vale 3.0.0, not the pinned 3.29.0. Its findings can differ from CI's.",
        );
      } finally {
        warn.mockRestore();
      }
    },
  );
});
