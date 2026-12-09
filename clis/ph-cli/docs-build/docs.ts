import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { parseDocument } from "yaml";

/** Why the README index can't be rendered: a page, a 1-based line, the reason. */
export type DocsProblem = { file: string; line: number; message: string };

/** A generated file the docs ship unchanged, listed under Reference. */
export type DocsReference = {
  /** The file to copy, such as ph-cli's `COMMANDS.md`. */
  source: string;
  /** Its name in the docs, such as `cli-commands.md`. */
  name: string;
  title: string;
  description: string;
};

export type BuildDocsOptions = {
  /** The docs section, `apps/academy/docs-next`. */
  sourceDir: string;
  references: DocsReference[];
  /** Where the docs ship, `dist/docs`. */
  outDir: string;
};

const INDEX = "index.md";
const README = "README.md";

type Page = {
  /** Relative to the docs root, with `/` separators. */
  path: string;
  title: string;
  description: string;
  /** The page after its frontmatter. */
  body: string;
};

/**
 * The title, description and body of a page, or why the README can't list it.
 * The Academy's `pnpm verify` checks the rest of each page.
 */
function readPage(path: string, text: string): Page | DocsProblem {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  const isFence = (line: string) => line.trimEnd() === "---";
  const end = isFence(lines[0])
    ? lines.findIndex((l, i) => i > 0 && isFence(l))
    : -1;
  const problem = (message: string): DocsProblem => ({
    file: path,
    line: 1,
    message,
  });
  if (end === -1) return problem("no frontmatter");
  const doc = parseDocument(lines.slice(1, end).join("\n"));
  const issue = [...doc.errors, ...doc.warnings].at(0);
  if (issue) {
    return problem(`frontmatter: ${issue.message.split("\n")[0]}`);
  }
  const field = (name: string) => {
    const value = doc.get(name);
    return typeof value === "string" && value.trim() !== ""
      ? value.trim().split(/\s+/).join(" ")
      : undefined;
  };
  const title = field("title");
  const description = field("description");
  if (!title) return problem("frontmatter has no title");
  if (!description) return problem("frontmatter has no description");
  return { path, title, description, body: lines.slice(end + 1).join("\n") };
}

/** The `.md` files under `dir`, skipping names that start with `_`. */
function listPages(dir: string, prefix = ""): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
    if (entry.name.startsWith("_")) continue;
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...listPages(dir, path));
    else if (entry.name.endsWith(".md")) files.push(path);
  }
  return files;
}

/** `02-document-models` gives "Document models". */
export function groupLabel(folder: string): string {
  const words = folder.replace(/^\d+-/, "").replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function renderReadme(
  index: Page,
  pages: Page[],
  references: DocsReference[],
): string {
  const entry = (title: string, path: string, description: string) =>
    `- [${title.replace(/[[\]]/g, "\\$&")}](${path}): ${description}`;
  const groups = new Map<string, string[]>();
  for (const page of [...pages].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    const group = groupLabel(page.path.split("/")[0]);
    const entries = groups.get(group) ?? [];
    entries.push(entry(page.title, page.path, page.description));
    groups.set(group, entries);
  }
  const sections = [...groups].map(
    ([group, entries]) => `### ${group}\n\n${entries.join("\n")}`,
  );
  const listed = references.map(({ title, name, description }) =>
    entry(title, name, description),
  );
  sections.push(`### Reference\n\n${listed.join("\n")}`);
  return `${index.body.trim()}\n\n## Pages\n\n${sections.join("\n\n")}\n`;
}

/**
 * Writes the docs section to `outDir`: its pages, a README.md that is the
 * index page's body followed by a list of every page, and the references.
 * Returns the problems that stop it from rendering that README, and writes
 * nothing when there are any.
 */
export function buildDocs(options: BuildDocsOptions): DocsProblem[] {
  const { sourceDir, references, outDir } = options;
  const problems: DocsProblem[] = [];
  const pages: Page[] = [];
  let index: Page | undefined;
  for (const path of listPages(sourceDir)) {
    const read = readPage(path, readFileSync(join(sourceDir, path), "utf-8"));
    if ("message" in read) problems.push(read);
    else if (path === INDEX) index = read;
    else pages.push(read);
  }
  if (!index && !problems.some(({ file }) => file === INDEX)) {
    problems.push({
      file: INDEX,
      line: 1,
      message: "missing: README.md starts with its body",
    });
  }
  if (!index || problems.length > 0) {
    return problems.sort((a, b) => a.file.localeCompare(b.file));
  }

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const { path } of pages) {
    mkdirSync(dirname(join(outDir, path)), { recursive: true });
    copyFileSync(join(sourceDir, path), join(outDir, path));
  }
  writeFileSync(join(outDir, README), renderReadme(index, pages, references));
  for (const { source, name } of references) {
    copyFileSync(source, join(outDir, name));
  }
  return [];
}
