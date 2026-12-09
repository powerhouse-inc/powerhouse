import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import GithubSlugger from "github-slugger";
import type { Code, Nodes, Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { mdxFromMarkdown } from "mdast-util-mdx";
import { toString } from "mdast-util-to-string";
import { gfm } from "micromark-extension-gfm";
import { mdxjs } from "micromark-extension-mdxjs";
import {
  isMap,
  isScalar,
  LineCounter,
  parseDocument,
  type Document,
} from "yaml";

export const ACADEMY_DIR = fileURLToPath(new URL("..", import.meta.url));
export const REPO_DIR = join(ACADEMY_DIR, "..", "..");
export const DOCS_DIR = join(ACADEMY_DIR, "docs-next");

/**
 * `error` and `warning` fail `pnpm verify`. `report` only shows in
 * `pnpm verify:report`.
 */
export type Severity = "error" | "warning" | "report";

/** A problem at a 1-based line of a docs-next file. */
export type Finding = {
  /** Relative to docs-next, with `/` separators. */
  page: string;
  line: number;
  message: string;
  severity: Severity;
};

/** A fenced code block. */
export type Fence = {
  lang: string;
  meta: string;
  value: string;
  /** The line of the opening fence. */
  line: number;
};

export type InlineCode = { value: string; line: number };

export type Page = {
  /** Relative to docs-next, with `/` separators: `02-document-models/04-add-operations.md`. */
  path: string;
  /** The path without number prefixes or extension: `document-models/add-operations`. */
  id: string;
  text: string;
  /** The page with its frontmatter lines blanked, so lines match the file. */
  body: string;
  title?: string;
  description?: string;
  /** Undefined when the body isn't valid MDX. */
  tree?: Root;
  /** Frontmatter and MDX parse problems. */
  parseFindings: Finding[];
  fences: Fence[];
  inlineCode: InlineCode[];
};

/** A generated file ph-cli ships next to the pages. */
export type Reference = {
  /** Its name in the shipped docs. */
  name: string;
  /** Where it lives in the repository. */
  source: string;
  title: string;
  description: string;
};

export type Docs = {
  root: string;
  /** `index.md`, which ph-cli ships as the body of `README.md`. */
  index?: Page;
  /** Every page except the index. */
  pages: Page[];
  /** Every `.md` and `.mdx` path that doesn't start with `_`, the index included. */
  files: string[];
  references: Reference[];
};

export const INDEX = "index.md";
export const README = "README.md";

/** The generated command references ph-cli ships beside the pages. */
export const REFERENCES: Reference[] = [
  {
    name: "cli-commands.md",
    source: join(REPO_DIR, "clis", "ph-cli", "COMMANDS.md"),
    title: "ph-cli commands",
    description:
      "Every command ph-cli runs, such as `ph vetra`, `ph generate` and `ph migrate`, with its arguments and options. Read it for a command's exact flags.",
  },
  {
    name: "ph-cmd-commands.md",
    source: join(REPO_DIR, "clis", "ph-cmd", "COMMANDS.md"),
    title: "ph-cmd commands",
    description:
      "`ph init`, `ph use`, `ph update` and the other commands of the global `ph`, with their arguments and options. Read it for the exact flags of those commands.",
  },
];

// The Academy's Docusaurus reads `.md` files as MDX with GitHub-flavored
// Markdown, so the pages are parsed the same way.
const MDX = {
  extensions: [gfm(), mdxjs()],
  mdastExtensions: [gfmFromMarkdown(), mdxFromMarkdown()],
};
// The generated references hold HTML, which MDX rejects; only their headings count.
const GFM = { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] };

/** The node and its descendants; `prune` skips a node's descendants. */
export function* walk(
  node: Nodes,
  prune: (node: Nodes) => boolean = () => false,
): Generator<Nodes> {
  yield node;
  if ("children" in node && !prune(node)) {
    for (const child of node.children) yield* walk(child, prune);
  }
}

export const lineOf = (node: Nodes) => node.position?.start.line ?? 1;

/** The tree, or the line and reason the MDX parser stopped at. */
export function parseMdx(
  markdown: string,
): Root | { line: number; reason: string } {
  try {
    return fromMarkdown(markdown, MDX);
  } catch (error) {
    const { line, reason = String(error) } = error as {
      line?: number;
      reason?: string;
    };
    // A tag left open at the end has no position, only "(3:1-4:6)" in its reason.
    const start = /\((\d+):\d+-/.exec(reason)?.[1];
    return { line: line ?? Number(start ?? 1), reason };
  }
}

/** Why MDX content can't ship in plain Markdown docs. */
export function mdxProblem(node: Nodes): string | undefined {
  switch (node.type) {
    case "mdxJsxFlowElement":
    case "mdxJsxTextElement":
      return "MDX: a JSX or HTML tag: write Markdown, or put it in code font";
    case "mdxFlowExpression":
    case "mdxTextExpression":
      return "MDX: a { } expression: put braces in code font";
    case "mdxjsEsm":
      return "MDX: an import or export line";
  }
}

/** An `http:`, `https:` or `mailto:` URL, the only schemes every reader opens. */
export const isUrl = (target: string) => /^(https?:|mailto:)/i.test(target);

/** The ids GitHub and Docusaurus give the headings (github-slugger). */
export function headingIds(tree: Root, slugger = new GithubSlugger()) {
  const ids = new Set<string>();
  for (const node of walk(tree)) {
    if (node.type === "heading") {
      ids.add(slugger.slug(toString(node, { includeHtml: false })));
    }
  }
  return ids;
}

/** The 1-based file line of a frontmatter key, which follows the `---` line. */
function keyLine(doc: Document, counter: LineCounter, key: string): number {
  if (!isMap(doc.contents)) return 1;
  const pair = doc.contents.items.find(
    (item) => isScalar(item.key) && item.key.value === key,
  );
  const offset = isScalar(pair?.key) ? pair.key.range?.[0] : undefined;
  return offset === undefined ? 1 : counter.linePos(offset).line + 1;
}

/** The opening fence of a fenced code block that has no closing fence. */
function unclosedFence(body: string, node: Code): string | undefined {
  const { start, end } = node.position ?? {};
  if (start?.offset === undefined || end?.offset === undefined) return;
  const lines = body
    .slice(start.offset, end.offset)
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s>]*/, ""));
  const opener = /^(`{3,}|~{3,})/.exec(lines[0])?.[1];
  if (!opener) return;
  const closer = lines.length > 1 ? /^(`+|~+)\s*$/.exec(lines.at(-1)!) : null;
  const closed =
    closer?.[1][0] === opener[0] && closer[1].length >= opener.length;
  return closed ? undefined : opener;
}

/** `02-document-models/04-add-operations.md` gives `document-models/add-operations`. */
export function pageId(path: string): string {
  return path
    .replace(/\.mdx?$/, "")
    .split("/")
    .map((name) => name.replace(/^\d+-/, ""))
    .join("/");
}

/** Reads a page: its frontmatter, its parsed body, its fences and inline code. */
export function readPage(path: string, text: string): Page {
  const parseFindings: Finding[] = [];
  const add = (line: number, message: string) =>
    parseFindings.push({ page: path, line, message, severity: "error" });
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  const isFence = (line: string) => line.trimEnd() === "---";
  const end = isFence(lines[0])
    ? lines.findIndex((l, i) => i > 0 && isFence(l))
    : -1;
  const page: Page = {
    path,
    id: pageId(path),
    text,
    body: lines.map((line, index) => (index <= end ? "" : line)).join("\n"),
    parseFindings,
    fences: [],
    inlineCode: [],
  };

  if (end === -1) {
    add(
      1,
      "no frontmatter: start the page with title and description between --- lines",
    );
  } else {
    const counter = new LineCounter();
    const doc = parseDocument(lines.slice(1, end).join("\n"), {
      lineCounter: counter,
    });
    // Warnings too: Docusaurus's YAML parser rejects what `yaml` only warns
    // about, such as an unknown tag.
    const issues = [...doc.errors, ...doc.warnings];
    for (const issue of issues) {
      const message = issue.message
        .split("\n")[0]
        .replace(/ at line \d+, column \d+:?$/, "");
      add((issue.linePos?.[0].line ?? 0) + 1, `frontmatter: ${message}`);
    }
    const fields =
      issues.length === 0 ? (["title", "description"] as const) : [];
    for (const field of fields) {
      const value = doc.get(field);
      if (typeof value !== "string" || value.trim() === "") {
        add(1, `frontmatter has no ${field}`);
        continue;
      }
      // One line in the README, which lists it from another folder.
      page[field] = value.trim().split(/\s+/).join(" ");
      const line = keyLine(doc, counter, field);
      const parsed = parseMdx(page[field]);
      if (!("type" in parsed)) {
        add(line, `frontmatter ${field}: MDX: ${parsed.reason}`);
        continue;
      }
      for (const node of walk(parsed, (node) => !!mdxProblem(node))) {
        const problem = mdxProblem(node);
        if (problem) add(line, `frontmatter ${field}: ${problem}`);
        // A relative target breaks in the README; a URL works anywhere.
        const relative =
          node.type === "linkReference" ||
          node.type === "imageReference" ||
          ((node.type === "link" || node.type === "image") && !isUrl(node.url));
        if (relative) {
          add(
            line,
            `frontmatter ${field} has a relative link or image: the README lists it from another folder, so put it in the page instead`,
          );
        }
      }
    }
  }

  const parsed = parseMdx(page.body);
  if (!("type" in parsed)) {
    add(parsed.line, `MDX: ${parsed.reason}`);
    return page;
  }
  page.tree = parsed;
  for (const node of walk(parsed)) {
    if (node.type === "code") {
      const unclosed = unclosedFence(page.body, node);
      if (unclosed) {
        add(
          lineOf(node),
          `this fence is never closed, so the rest of its block reads as code: close it with ${unclosed} on its own line`,
        );
      }
      page.fences.push({
        lang: node.lang ?? "",
        meta: node.meta ?? "",
        value: node.value,
        line: lineOf(node),
      });
    } else if (node.type === "inlineCode") {
      page.inlineCode.push({ value: node.value, line: lineOf(node) });
    }
  }
  return page;
}

/** The `.md` and `.mdx` files under `dir`, skipping names that start with `_`. */
export function listFiles(dir: string, prefix = ""): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
    if (entry.name.startsWith("_")) continue;
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...listFiles(dir, path));
    else if (/\.mdx?$/.test(entry.name)) files.push(path);
  }
  return files.sort();
}

/** Reads every page of a docs-next folder. */
export function loadDocs(
  root = DOCS_DIR,
  references: Reference[] = REFERENCES,
): Docs {
  const files = listFiles(root);
  const docs: Docs = { root, pages: [], files, references };
  for (const path of files) {
    if (path.endsWith(".mdx")) continue;
    const page = readPage(path, readFileSync(join(root, path), "utf-8"));
    if (path === INDEX) docs.index = page;
    else docs.pages.push(page);
  }
  return docs;
}

/** Every page, the index first. */
export const allPages = (docs: Docs): Page[] =>
  docs.index ? [docs.index, ...docs.pages] : docs.pages;

let cached: Docs | undefined;

/** The repository's docs-next, read once per process. */
export function repoDocs(): Docs {
  cached ??= loadDocs();
  return cached;
}

/** `02-document-models` gives "Document models", as the README and sidebar name it. */
export function groupLabel(folder: string): string {
  const words = folder.replace(/^\d+-/, "").replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The heading ids of every file the docs ship: each page, `README.md` (the
 * index's body, then "Pages", a heading per section and "Reference", as ph-cli
 * renders it) and each reference.
 */
export function shippedAnchors(docs: Docs): Map<string, ReadonlySet<string>> {
  const anchors = new Map<string, ReadonlySet<string>>();
  for (const page of docs.pages) {
    anchors.set(page.path, page.tree ? headingIds(page.tree) : new Set());
  }
  if (docs.index) {
    const slugger = new GithubSlugger();
    const ids = docs.index.tree
      ? headingIds(docs.index.tree, slugger)
      : new Set<string>();
    ids.add(slugger.slug("Pages"));
    const groups = new Set(
      docs.pages.map((page) => groupLabel(page.path.split("/")[0])),
    );
    for (const group of groups) ids.add(slugger.slug(group));
    ids.add(slugger.slug("Reference"));
    anchors.set(README, ids);
  }
  for (const { name, source } of docs.references) {
    anchors.set(
      name,
      headingIds(fromMarkdown(readFileSync(source, "utf-8"), GFM)),
    );
  }
  return anchors;
}
