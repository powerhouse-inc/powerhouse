import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, posix } from "node:path";
import GithubSlugger from "github-slugger";
import type { Nodes, Root } from "mdast";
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

/** Why the docs can't ship: a page, a 1-based line in it, and the reason. */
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
/** `02-document-models`, `03-add-an-operation`. */
const NAME = /^\d{2}-[a-z0-9]+(-[a-z0-9]+)*$/;
const NOT_A_FILE = /^(https?:|mailto:)/i;

// The Academy's Docusaurus reads `.md` files as MDX with GitHub-flavored
// Markdown, so the pages are parsed the same way.
const MDX = {
  extensions: [gfm(), mdxjs()],
  mdastExtensions: [gfmFromMarkdown(), mdxFromMarkdown()],
};
// The generated files hold HTML, which MDX rejects; only their headings count.
const GFM = { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] };

type Page = {
  /** Relative to the docs root, with `/` separators. */
  path: string;
  title?: string;
  description?: string;
  /** The page with its frontmatter lines blanked, so lines match the file. */
  body: string;
  /** Undefined when the body isn't valid MDX. */
  tree?: Root;
};

/** The node and its descendants; `prune` skips a node's descendants. */
function* walk(
  node: Nodes,
  prune: (node: Nodes) => boolean = () => false,
): Generator<Nodes> {
  yield node;
  if ("children" in node && !prune(node)) {
    for (const child of node.children) yield* walk(child, prune);
  }
}

const lineOf = (node: Nodes) => node.position?.start.line ?? 1;

/** The tree, or the line and reason the MDX parser stopped at. */
function parseMdx(markdown: string): Root | { line: number; reason: string } {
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
function mdxProblem(node: Nodes): string | undefined {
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

/** The ids GitHub and Docusaurus give the headings (github-slugger). */
function headingIds(tree: Root): Set<string> {
  const slugger = new GithubSlugger();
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

/** Reads a page: its frontmatter fields and its parsed body. */
function readPage(path: string, text: string) {
  const problems: DocsProblem[] = [];
  const add = (line: number, message: string) =>
    problems.push({ file: path, line, message });
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const isFence = (line: string) => line.trimEnd() === "---";
  const end = isFence(lines[0])
    ? lines.findIndex((l, i) => i > 0 && isFence(l))
    : -1;
  const page: Page = {
    path,
    body: lines.map((line, index) => (index <= end ? "" : line)).join("\n"),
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
      add(
        (issue.linePos?.[0].line ?? 0) + 1,
        `frontmatter: ${issue.message.split("\n")[0]}`,
      );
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
          ((node.type === "link" || node.type === "image") &&
            !NOT_A_FILE.test(node.url));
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
  if ("type" in parsed) page.tree = parsed;
  else add(parsed.line, `MDX: ${parsed.reason}`);
  return { page, problems };
}

function decoded(path: string) {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

/** Heading and MDX problems, and links that resolve to no shipped file or heading. */
function checkPage(
  page: Page,
  anchors: ReadonlyMap<string, ReadonlySet<string>>,
): DocsProblem[] {
  const { tree, title } = page;
  if (!tree) return [];
  const problems: DocsProblem[] = [];
  const add = (line: number, message: string) =>
    problems.push({ file: page.path, line, message });

  const heading = [...walk(tree)].find(
    (node) => node.type === "heading" && node.depth === 1,
  );
  if (!heading || heading.type !== "heading") {
    add(1, "no # heading");
  } else {
    const first = heading.children[0]?.position?.start.offset;
    const last = heading.children.at(-1)?.position?.end.offset;
    const text = first === undefined ? "" : page.body.slice(first, last);
    if (title && text !== title) {
      add(
        lineOf(heading),
        `# heading "${text}" differs from the title "${title}"`,
      );
    }
  }

  // A tag's content is part of its problem.
  for (const node of walk(tree, (node) => mdxProblem(node) !== undefined)) {
    const problem = mdxProblem(node);
    if (problem) add(lineOf(node), problem);
    if (
      node.type !== "link" &&
      node.type !== "image" &&
      node.type !== "definition"
    ) {
      continue;
    }
    const target = node.url;
    if (target === "" || NOT_A_FILE.test(target)) continue;
    if (target.startsWith("/")) {
      add(
        lineOf(node),
        `link to the site path ${target}: link a relative .md file or a full https:// URL`,
      );
      continue;
    }
    const [path, fragment] = decoded(target).split("#", 2);
    // The index ships as README.md, so its own anchors are README.md's.
    const file = path
      ? posix.normalize(
          posix.join(posix.dirname(page.path), path.split("?")[0]),
        )
      : page.path === INDEX
        ? README
        : page.path;
    const ids = anchors.get(file);
    if (!ids) {
      add(lineOf(node), `link to ${target}: the docs have no ${file}`);
    } else if (fragment && !ids.has(fragment)) {
      add(
        lineOf(node),
        `link to ${target}: ${file} has no heading #${fragment}`,
      );
    }
  }
  return problems;
}

/** The `.md` and `.mdx` files under `dir`, skipping names that start with `_`. */
function listPages(dir: string, prefix = ""): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(join(dir, prefix), { withFileTypes: true })) {
    if (entry.name.startsWith("_")) continue;
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...listPages(dir, path));
    else if (/\.mdx?$/.test(entry.name)) files.push(path);
  }
  return files;
}

/** Why a page can't ship where it is, judged from its path alone. */
function pathProblem(path: string): string | undefined {
  if (path.endsWith(".mdx")) return "an MDX file: write the page as .md";
  if (!path.includes("/")) {
    return "a page outside a section folder: move it into one";
  }
  const names = path.replace(/\.md$/, "").split("/");
  if (!names.every((name) => NAME.test(name))) {
    return "a folder or file name that isn't NN-kebab-case: name it like 02-create-a-project.md";
  }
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
    entries.push(entry(page.title ?? "", page.path, page.description ?? ""));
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
 * Returns the problems that stop the docs from shipping, and writes nothing
 * when there are any.
 */
export function buildDocs(options: BuildDocsOptions): DocsProblem[] {
  const { sourceDir, references, outDir } = options;
  const problems: DocsProblem[] = [];
  const pages: Page[] = [];
  let index: Page | undefined;
  for (const path of listPages(sourceDir)) {
    const problem = path === INDEX ? undefined : pathProblem(path);
    if (problem) problems.push({ file: path, line: 1, message: problem });
    if (path.endsWith(".mdx")) continue;
    const read = readPage(path, readFileSync(join(sourceDir, path), "utf-8"));
    problems.push(...read.problems);
    if (path === INDEX) index = read.page;
    else pages.push(read.page);
  }
  if (!index) {
    problems.push({
      file: INDEX,
      line: 1,
      message: "missing: README.md starts with its body",
    });
  }

  const readme = index && renderReadme(index, pages, references);
  const anchors = new Map<string, ReadonlySet<string>>([
    ...pages.map((page): [string, ReadonlySet<string>] => [
      page.path,
      page.tree ? headingIds(page.tree) : new Set(),
    ]),
    [README, readme ? headingIds(fromMarkdown(readme, GFM)) : new Set()],
    ...references.map(({ source, name }): [string, ReadonlySet<string>] => [
      name,
      headingIds(fromMarkdown(readFileSync(source, "utf-8"), GFM)),
    ]),
  ]);
  for (const page of index ? [index, ...pages] : pages) {
    problems.push(...checkPage(page, anchors));
  }
  if (!readme || problems.length > 0) {
    return problems.sort(
      (a, b) => a.file.localeCompare(b.file) || a.line - b.line,
    );
  }

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const { path } of pages) {
    mkdirSync(dirname(join(outDir, path)), { recursive: true });
    copyFileSync(join(sourceDir, path), join(outDir, path));
  }
  writeFileSync(join(outDir, README), readme);
  for (const { source, name } of references) {
    copyFileSync(source, join(outDir, name));
  }
  return [];
}
