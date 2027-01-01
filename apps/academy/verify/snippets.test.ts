import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { byPage, reportsOnly } from "./check.ts";
import { describeChecks } from "./describe-checks.ts";
import {
  docsModules,
  fenceHash,
  importedPackages,
  pageModules,
  isWorkspaceSpecifier,
  referencedDirs,
  tscPath,
  typeCheck,
} from "./fences.ts";
import { ACADEMY_DIR, readPage, repoDocs, type Docs } from "./pages.ts";
import {
  checkSnippets,
  formatCoverage,
  readSnippets,
  snippetsResult,
  writtenSnippets,
  type Entry,
  type Snippets,
} from "./snippets.ts";
import { workspacePackages } from "./workspace.ts";

describeChecks("snippets");

const result = snippetsResult(repoDocs());
process.stderr.write(
  `Snippets: ${formatCoverage(result.coverage)}. tsc took ${result.ms} ms.\n`,
);

const page = (path: string, fences: string[]) =>
  readPage(
    path,
    `---\ntitle: Test\ndescription: Test.\n---\n\n${fences.map((fence) => `\`\`\`ts\n${fence}\n\`\`\`\n`).join("\n")}`,
  );

const empty = {
  coverage: { full: 0, partial: 0, excluded: 0 },
  preludes: {},
  fences: {},
};

describe("linked snippet projects", () => {
  const definition = page("definition.md", [
    '// model/index.ts\nexport const value = "open";',
  ]);
  const consumer = page("read.md", [
    '// read.ts\nimport { value } from "demo/model";\nexport const status: "paid" = value;',
  ]);
  const pages = [definition, consumer];
  const docs: Docs = {
    root: "",
    pages,
    files: pages.map((p) => p.path),
    references: [],
  };

  it("reports a wrong key on the consuming page with the actual source type", () => {
    const result = checkSnippets(docs, {
      ...empty,
      projectImports: { "demo/model": "demo/model/index.ts" },
      projects: {
        demo: {
          "model/index.ts": definition.path,
          "read.ts": consumer.path,
        },
      },
    });
    expect(result.outside).toEqual([]);
    expect(result.findings).toEqual([
      expect.objectContaining({
        page: consumer.path,
        message: expect.stringContaining("TS2322"),
        line: consumer.fences[0].line + 3,
      }),
    ]);
  });
  it.each(["demo/absent.ts", "../model/index.ts"])(
    "requires the package import to point to a linked file for %s",
    (file) => {
      expect(() =>
        checkSnippets(docs, {
          ...empty,
          projectImports: { "demo/model": file },
          projects: { demo: { "model/index.ts": definition.path } },
        }),
      ).toThrow(file);
    },
  );
  it.each(["../read.ts", "absent.ts"])(
    "refuses an invalid or missing project file %s",
    (file) => {
      expect(() =>
        checkSnippets(docs, {
          ...empty,
          projects: { demo: { [file]: consumer.path } },
        }),
      ).toThrow(file);
    },
  );
});

describe.skipIf(reportsOnly("snippets"))("the repository's fences", () => {
  it("raise no diagnostic outside the fence files", () => {
    expect(result.outside).toEqual([]);
  });

  it("aren't excluded more than verify/snippets.json records", () => {
    const recorded = readSnippets().coverage.excluded;
    expect(
      result.coverage.excluded,
      `More fences are excluded than the ${recorded} verify/snippets.json records. Make the new ones parse, or check them as partial.`,
    ).toBeLessThanOrEqual(recorded);
  });

  it("import only workspace packages the fence config references", () => {
    const workspace = workspacePackages();
    const referenced = new Set(referencedDirs());
    const modules = docsModules(repoDocs());
    const missing = [...importedPackages(modules)]
      .filter((name) => isWorkspaceSpecifier(name) && workspace.has(name))
      .filter((name) => !referenced.has(workspace.get(name)!));
    expect(
      missing,
      "add these to the references in verify/tsconfig.fences.json",
    ).toEqual([]);
  });
});

describe("the fence type-check", () => {
  const context = "const id: string = payload.id;\nreturn id;";
  const pages = [
    page("01-test/01-import.md", [
      'import type { AddFileInput } from "@powerhousedao/shared/document-drive";\n\nconst input: AddFileInput = { id: 1, name: "a.txt", documentType: "a/b" };',
    ]),
    page("01-test/02-full.md", [context]),
    page("01-test/03-partial.md", [context]),
    page("01-test/04-missing-export.md", [
      'import { notAnExport } from "@powerhousedao/reactor-browser";\nnotAnExport(payload);',
    ]),
    page("01-test/05-syntax-error.md", ["const x = {;"]),
    page("01-test/06-type-error.md", ["const n: number = 'not a number';"]),
    page("01-test/07-excluded.md", [
      "export const parses = 1;",
      "  steps: [1, 2],",
    ]),
  ];
  const [, , partial, missingExport, , , excluded] = pages;
  const modes = {
    ...empty,
    fences: {
      [partial.path]: {
        [fenceHash(partial.fences[0])]: { mode: "partial" as const },
      },
      [missingExport.path]: {
        [fenceHash(missingExport.fences[0])]: { mode: "partial" as const },
      },
      [excluded.path]: Object.fromEntries(
        excluded.fences.map((fence) => [
          fenceHash(fence),
          { mode: "excluded" as const, reason: "test" },
        ]),
      ),
    },
  };
  const docs: Docs = {
    root: "",
    pages,
    files: pages.map((p) => p.path),
    references: [],
  };
  const found = byPage(checkSnippets(docs, modes).findings);
  const codes = (path: string) =>
    (found.get(path) ?? []).map(({ line, message }) => [
      line,
      message.split(":")[0],
    ]);

  it("types imports through the package declarations", () => {
    expect(codes("01-test/01-import.md")).toEqual([[9, "TS2322"]]);
  });

  it("ignores context diagnostics only in partial fences", () => {
    expect(codes("01-test/02-full.md")).toEqual([
      [7, "TS2304"],
      [8, "TS1108"],
    ]);
    expect(codes("01-test/03-partial.md")).toEqual([]);
  });

  it("fails a missing export in a partial fence", () => {
    expect(codes("01-test/04-missing-export.md")).toEqual([[7, "TS2305"]]);
  });

  it("reports a fence that doesn't parse without hiding other pages' type errors", () => {
    expect(codes("01-test/05-syntax-error.md")).toEqual([[7, "TS1136"]]);
    expect(codes("01-test/06-type-error.md")).toEqual([[7, "TS2322"]]);
  });

  it("fails an excluded fence that parses", () => {
    expect(codes("01-test/07-excluded.md")).toEqual([
      [6, "this fence parses, so it can't be excluded"],
    ]);
  });

  it("runs tsc with node, not through the .bin shell shim", () => {
    expect(readFileSync(tscPath(), "utf8").split("\n")[0]).toBe(
      "#!/usr/bin/env node",
    );
  });

  it("checks a program with no modules", () => {
    expect(typeCheck([]).diagnostics).toEqual([]);
  });

  it("joins fences that share a file-path comment until one declares a name again", () => {
    const modules = pageModules(
      page("01-test/01-page.md", [
        "// src/a.ts\nexport const a = 1;",
        "// src/a.ts\nexport const b = a + 1;",
        "// src/a.ts\nexport const a = 2;",
        "// src/b.ts\nexport const { c, d: [e] } = f();",
        "// src/b.ts\nexport const { e } = g();",
      ]),
    );
    expect(
      modules.map((module) => module.parts.map((part) => part.fence.line)),
    ).toEqual([[6, 11], [16], [21], [26]]);
  });
});

describe("context in partial and project-specific fences", () => {
  const scratch = mkdtempSync(join(tmpdir(), "docs-next-snippets-test-"));
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));
  /** A prelude file, named relative to `verify/` as verify/snippets.json names one. */
  const prelude = (name: string, text: string) => {
    writeFileSync(join(scratch, name), text);
    return relative(join(ACADEMY_DIR, "verify"), join(scratch, name));
  };

  const cases: [string, string, Entry][] = [
    [
      "02-test/01-unbound-export.md",
      "const { theme } = useTheme();\nreturn theme;",
      { mode: "partial" },
    ],
    [
      "02-test/02-unbound-local.md",
      "const value = input.value;\nreturn value;",
      { mode: "partial" },
    ],
    [
      "02-test/03-prelude-import.md",
      "const { theme } = useTheme();\nreturn theme;",
      { mode: "partial" },
    ],
    [
      "02-test/04-prelude-renamed.md",
      "return useThemeRenamed();",
      { mode: "partial" },
    ],
    [
      "02-test/05-npm-typo.md",
      'import { thing } from "left-pad-nonexistent";\nthing();',
      { mode: "partial" },
    ],
    [
      "02-test/06-workspace-typo.md",
      'import { thing } from "ph-cmd/nope";\nthing();',
      { mode: "partial" },
    ],
    [
      "02-test/07-project-paths.md",
      'import { a } from "./a.js";\nimport { b } from "../b.js";\nimport { Todo } from "document-models/todo";\na(b, Todo);',
      { mode: "partial" },
    ],
    [
      "02-test/08-stale-ignore.md",
      'import { generateId } from "document-model";\nexport const id: string = generateId();',
      { mode: "project-specific", ignore: [2339], reason: "test" },
    ],
    [
      "02-test/09-used-ignore.md",
      'import { generateId } from "document-model";\ngenerateId().notAMethod();',
      { mode: "project-specific", ignore: [2339], reason: "test" },
    ],
    [
      "02-test/10-excluded-tsx-by-path.md",
      "// src/a.tsx\nexport const el = <div />;",
      { mode: "excluded", reason: "test" },
    ],
    [
      "02-test/11-unbound-ignored.md",
      "const { theme } = useTheme();\nreturn theme;",
      { mode: "project-specific", ignore: [2304], reason: "test" },
    ],
    ["02-test/12-unbound-elsewhere.md", "return run();", { mode: "partial" }],
    [
      "02-test/13-project-folders.md",
      'import { amount } from "scalars/amount";\nimport { routes } from "hosts/connect/routes";\namount(routes);',
      { mode: "partial" },
    ],
  ];
  const pages = cases.map(([path, fence]) => page(path, [fence]));
  const snippets: Snippets = {
    ...empty,
    preludes: {
      "02-test/03-prelude-import.md": prelude(
        "import.ts",
        'import { useTheme } from "@powerhousedao/reactor-browser";',
      ),
      "02-test/04-prelude-renamed.md": prelude(
        "renamed.ts",
        'import { useThemeRenamed } from "@powerhousedao/reactor-browser";',
      ),
    },
    fences: Object.fromEntries(
      cases.map(([path, , entry], index) => [
        path,
        { [fenceHash(pages[index].fences[0])]: entry },
      ]),
    ),
  };
  const docs: Docs = {
    root: "",
    pages,
    files: pages.map((p) => p.path),
    references: [],
  };
  const found = byPage(checkSnippets(docs, snippets).findings);
  const messages = (path: string) =>
    (found.get(path) ?? []).map(({ line, message }) => [line, message]);

  it("fails an unbound name that a workspace package exports", () => {
    expect(messages("02-test/01-unbound-export.md")).toEqual([
      [
        7,
        expect.stringMatching(
          /^TS2304: Cannot find name 'useTheme'\. \(in a partial fence\); `useTheme` is an export of @powerhousedao\/reactor-browser\. If the fence means that export, import it in the fence or in the page's prelude/,
        ),
      ],
    ]);
    expect(messages("02-test/02-unbound-local.md")).toEqual([]);
  });

  it("passes an export the prelude imports, and fails it at the prelude once renamed", () => {
    expect(messages("02-test/03-prelude-import.md")).toEqual([]);
    expect(messages("02-test/04-prelude-renamed.md")).toEqual([
      [6, expect.stringMatching(/^the prelude .*renamed\.ts: TS2305: /)],
    ]);
  });

  it("fails a package that doesn't resolve, and ignores only the reader's own modules", () => {
    expect(messages("02-test/05-npm-typo.md")).toEqual([
      [
        7,
        expect.stringMatching(
          /^TS2307: Cannot find module 'left-pad-nonexistent'/,
        ),
      ],
    ]);
    expect(messages("02-test/06-workspace-typo.md")).toEqual([
      [7, expect.stringMatching(/^TS2307: Cannot find module 'ph-cmd\/nope'/)],
    ]);
    expect(messages("02-test/07-project-paths.md")).toEqual([]);
    expect(isWorkspaceSpecifier("ph-cmd/nope")).toBe(true);
    expect(isWorkspaceSpecifier("left-pad")).toBe(false);
  });

  it("reports an ignored unbound export once, without calling the ignore stale", () => {
    expect(messages("02-test/11-unbound-ignored.md")).toEqual([
      [7, expect.stringMatching(/^TS2304: Cannot find name 'useTheme'/)],
    ]);
  });

  it("leaves names alone that only packages the docs don't import export", () => {
    expect(messages("02-test/12-unbound-elsewhere.md")).toEqual([]);
  });

  it("treats the folders `ph init` aliases as the reader's modules, and no others", () => {
    expect(messages("02-test/13-project-folders.md")).toEqual([
      [
        8,
        expect.stringMatching(
          /^TS2307: Cannot find module 'hosts\/connect\/routes'/,
        ),
      ],
    ]);
  });

  it("fails an ignored code the fence no longer raises", () => {
    expect(messages("02-test/08-stale-ignore.md")).toEqual([
      [
        6,
        "verify/snippets.json ignores TS2339 for this fence, which no longer raises it: remove it from `ignore`",
      ],
    ]);
    expect(messages("02-test/09-used-ignore.md")).toEqual([]);
  });

  it("parses an excluded fence with a .tsx path comment as TSX", () => {
    expect(messages("02-test/10-excluded-tsx-by-path.md")).toEqual([
      [6, expect.stringMatching(/^this fence parses, so it can't be excluded/)],
    ]);
  });
});

describe("snippets.ts --write", () => {
  const recorded: Snippets = {
    coverage: { full: 1, partial: 0, excluded: 1 },
    preludes: {},
    fences: {
      "a.md": { aaaaaaaaaaaa: { mode: "excluded", reason: "test" } },
      "b.md": { bbbbbbbbbbbb: { mode: "partial" } },
    },
  };
  const fence = (page: string, hash: string, mode: "full" | "excluded") =>
    ({ page, hash, mode }) as Parameters<
      typeof writtenSnippets
    >[1]["fences"][number];

  it("drops the entries of fences the pages no longer have", () => {
    const next = writtenSnippets(recorded, {
      fences: [fence("a.md", "aaaaaaaaaaaa", "excluded")],
      coverage: { full: 0, partial: 0, excluded: 1 },
    });
    expect(next.fences).toEqual({ "a.md": recorded.fences["a.md"] });
    expect(next.coverage.excluded).toBe(1);
  });

  it("refuses to raise the excluded count", () => {
    expect(() =>
      writtenSnippets(recorded, {
        fences: [],
        coverage: { full: 0, partial: 0, excluded: 2 },
      }),
    ).toThrow(
      /more than the 1 verify\/snippets\.json records, so --write wrote nothing/,
    );
  });
});
