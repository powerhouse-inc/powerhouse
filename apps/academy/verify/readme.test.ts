import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { afterAll, describe, expect, it } from "vitest";
import { buildDocs } from "../../../clis/ph-cli/docs-build/docs.ts";
import {
  DOCS_DIR,
  headingIds,
  loadDocs,
  README,
  REFERENCES,
  shippedAnchors,
} from "./pages.ts";

const temporary: string[] = [];

afterAll(() => {
  for (const dir of temporary) rmSync(dir, { recursive: true, force: true });
});

/** The heading ids of the README ph-cli renders from `sourceDir`. */
function renderedIds(sourceDir: string): Set<string> {
  const outDir = mkdtempSync(join(tmpdir(), "academy-readme-"));
  temporary.push(outDir);
  expect(buildDocs({ sourceDir, outDir, references: REFERENCES })).toEqual([]);
  const readme = readFileSync(join(outDir, README), "utf-8");
  return headingIds(
    fromMarkdown(readme, {
      extensions: [gfm()],
      mdastExtensions: [gfmFromMarkdown()],
    }),
  );
}

const page = (title: string) =>
  `---\ntitle: ${title}\ndescription: A page.\n---\n\n# ${title}\n`;

describe("README anchors", () => {
  it("match the README ph-cli renders from the repository's docs-next", () => {
    expect(shippedAnchors(loadDocs(DOCS_DIR)).get(README)).toEqual(
      renderedIds(DOCS_DIR),
    );
  });

  it("match it when the index's headings repeat the generated ones", () => {
    const root = mkdtempSync(join(tmpdir(), "academy-readme-"));
    temporary.push(root);
    const files = {
      "index.md":
        "---\ntitle: Docs\ndescription: Start.\n---\n\n# Docs\n\n## Pages\n\n## Start\n\nIntro\n-----\n\n## Reference\n",
      "01-start/01-page.md": page("Page"),
      "02-reference/01-r.md": page("R"),
      "03-pages/01-p.md": page("P"),
    };
    for (const [path, contents] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), contents);
    }
    expect(shippedAnchors(loadDocs(root)).get(README)).toEqual(
      renderedIds(root),
    );
  });
});
