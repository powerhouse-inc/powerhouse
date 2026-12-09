import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { readPage, REPO_DIR, type Docs } from "../pages.ts";
import {
  checkExports,
  exportsOfFile,
  nearMiss,
  sourceEntry,
} from "./exports.ts";

const dir = mkdtempSync(join(tmpdir(), "academy-exports-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const docsOf = (body: string): Docs => {
  const page = readPage(
    "01-get-started/01-page.md",
    `---\ntitle: Page\ndescription: A page.\n---\n\n# Page\n\n${body}`,
  );
  return { root: "", pages: [page], files: [page.path], references: [] };
};

describe("exportsOfFile", () => {
  writeFileSync(
    join(dir, "c.ts"),
    [
      "/** @deprecated Use g. */",
      "export const d = 1;",
      "export const f = 2;",
      "export const g = 3;",
    ].join("\n"),
  );
  writeFileSync(
    join(dir, "a.ts"),
    [
      'import { f } from "./c.js";',
      "/** @deprecated Use b. */",
      "export function a() {}",
      "export function b() {}",
      "/** @deprecated Pass a string. */",
      "export function partly(x: number): void;",
      "export function partly(x: string): void;",
      "export function partly(x: unknown) {}",
      "/** @deprecated Gone. */",
      "export function wholly(x: number): void;",
      "/** @deprecated Gone. */",
      "export function wholly(x: string): void;",
      "export function wholly(x: unknown) {}",
      "export const { p, q: r } = { p: 1, q: 2 };",
      'export * from "./c.js";',
      'export { d as e } from "./c.js";',
      "export { f };",
      "/** @deprecated Use b. */",
      "export { b as bOld };",
      "export default b;",
    ].join("\n"),
  );
  const exports = exportsOfFile(join(dir, "a.ts"));

  it("lists declarations, destructured names, re-exports and star exports", () => {
    expect([...exports.keys()].sort()).toEqual(
      [
        "a",
        "b",
        "bOld",
        "d",
        "default",
        "e",
        "f",
        "g",
        "p",
        "partly",
        "r",
        "wholly",
      ].sort(),
    );
  });

  it("marks an export deprecated when every declaration or signature is", () => {
    const deprecated = Object.fromEntries(
      [...exports].flatMap(([name, info]) =>
        info.deprecated ? [[name, info.deprecated]] : [],
      ),
    );
    expect(deprecated).toEqual({
      a: "Use b.",
      bOld: "Use b.",
      d: "Use g.",
      e: "Use g.",
      wholly: "Gone.",
    });
  });
});

describe("sourceEntry", () => {
  it("follows the source condition, including subpath patterns", () => {
    expect(sourceEntry("@powerhousedao/reactor-browser")).toBe(
      join(REPO_DIR, "packages/reactor-browser/index.ts"),
    );
    expect(sourceEntry("@powerhousedao/connect/routes/_app/index")).toBe(
      join(REPO_DIR, "apps/connect/src/routes/_app/index.tsx"),
    );
  });

  it("gives nothing for a subpath that only reaches a build", () => {
    expect(
      sourceEntry("@powerhousedao/design-system/ui/button"),
    ).toBeUndefined();
    expect(sourceEntry("react")).toBeUndefined();
  });
});

describe("nearMiss", () => {
  it("finds a likely rename, not a value beside its type", () => {
    expect(nearMiss("useSelectedDocumen", ["useSelectedDocument"])).toBe(
      "useSelectedDocument",
    );
    expect(nearMiss("reducer", ["Reducer"])).toBeUndefined();
    expect(nearMiss("UNDO", ["undo"])).toBeUndefined();
    expect(
      nearMiss("useDocument", ["useDocument", "useDocuments"]),
    ).toBeUndefined();
  });
});

describe("checkExports", () => {
  const fence = (code: string) => "```ts\n" + code + "\n```\n";

  it("fails a fence that imports a deprecated export, at the import's line", () => {
    const { findings } = checkExports(
      docsOf(
        fence(
          [
            'import { createState } from "document-model";',
            "import {",
            "  DEFAULT_SWITCHBOARD_URL,",
            "  useDocumentOperations,",
            '} from "@powerhousedao/reactor-browser";',
          ].join("\n"),
        ),
      ),
    );
    expect(findings).toEqual([
      {
        page: "01-get-started/01-page.md",
        line: 11,
        severity: "error",
        message: expect.stringContaining(
          "DEFAULT_SWITCHBOARD_URL from @powerhousedao/reactor-browser is deprecated",
        ),
      },
    ]);
  });

  it("records each import with its resolution, leaving missing names to the type-check", () => {
    const { claims } = checkExports(
      docsOf(
        fence(
          [
            'import { createState, notAnExport } from "document-model";',
            'import { useState } from "react";',
          ].join("\n"),
        ),
      ),
    );
    expect(
      claims.map(({ text, resolution, note }) => [text, resolution ?? note]),
    ).toEqual([
      [
        'import { createState } from "document-model"',
        "document-model#createState",
      ],
      [
        'import { notAnExport } from "document-model"',
        "not exported; left to the type-check",
      ],
      [
        'import { useState } from "react"',
        "not a workspace package, not checked",
      ],
    ]);
  });

  it("reports an inline identifier that is a near miss of an export the page uses", () => {
    const { findings } = checkExports(
      docsOf(
        "Call `useSelectedDocumen()` from `@powerhousedao/reactor-browser`, not `useState`.",
      ),
    );
    expect(findings).toEqual([
      expect.objectContaining({
        line: 8,
        severity: "report",
        message: expect.stringContaining("did you mean `useSelectedDocument`?"),
      }),
    ]);
  });
});
