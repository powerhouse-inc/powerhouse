import type { Heading } from "mdast";
import { posix } from "node:path";
import type { Check } from "../check.ts";
import {
  allPages,
  INDEX,
  README,
  isUrl,
  lineOf,
  mdxProblem,
  shippedAnchors,
  walk,
  type Finding,
  type Page,
} from "../pages.ts";

/** Readers have the installed packages, not the repository. */
const SOURCE_LINK =
  /^https?:\/\/((www\.)?github\.com\/powerhouse-inc\/powerhouse\/(blob|tree|raw|blame|commit)\/|raw\.githubusercontent\.com\/powerhouse-inc\/powerhouse\/)/i;

/** `][label]` of a full reference, or `[text][]` of a collapsed one, left as text. */
const REFERENCE_TEXT =
  /(?<!\\)\]\[((?:[^\]\\\n]|\\.)+)(?<!\\)\]|(?<!\\)\[((?:[^[\]\\\n]|\\.)+)(?<!\\)\]\[\]/g;

const error = (page: Page, line: number, message: string): Finding => ({
  page: page.path,
  line,
  message,
  severity: "error",
});

function decoded(path: string) {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

/** Frontmatter and MDX parse problems. */
export const parse: Check = {
  name: "frontmatter and MDX parse",
  category: "structure",
  run: (docs) => allPages(docs).flatMap((page) => page.parseFindings),
};

/** One `#` heading equal to the title. */
export const heading: Check = {
  name: "# heading",
  category: "structure",
  run: (docs) =>
    allPages(docs).flatMap((page) => {
      if (!page.tree) return [];
      const headings = page.tree.children.filter(
        (node): node is Heading => node.type === "heading" && node.depth === 1,
      );
      if (headings.length === 0) return [error(page, 1, "no # heading")];
      const [node, ...extra] = headings;
      const findings = extra.map((node) =>
        error(page, lineOf(node), "a second # heading: make it ## or lower"),
      );
      const first = node.children[0]?.position?.start.offset;
      const last = node.children.at(-1)?.position?.end.offset;
      const text = first === undefined ? "" : page.body.slice(first, last);
      if (page.title && text !== page.title) {
        findings.unshift(
          error(
            page,
            lineOf(node),
            `# heading "${text}" differs from the title "${page.title}"`,
          ),
        );
      }
      return findings;
    }),
};

/** Imports, JSX or HTML tags and `{ }` expressions, which agents read as noise. */
export const mdx: Check = {
  name: "MDX content",
  category: "structure",
  run: (docs) =>
    allPages(docs).flatMap((page) => {
      if (!page.tree) return [];
      const findings: Finding[] = [];
      // A tag's content is part of its problem.
      for (const node of walk(page.tree, (node) => !!mdxProblem(node))) {
        const problem = mdxProblem(node);
        if (problem) findings.push(error(page, lineOf(node), problem));
      }
      return findings;
    }),
};

/** Links that resolve to no shipped file or heading. */
export const links: Check = {
  name: "links and anchors",
  category: "structure",
  run: (docs) => {
    const anchors = shippedAnchors(docs);
    return allPages(docs).flatMap((page) => {
      if (!page.tree) return [];
      const findings: Finding[] = [];
      for (const node of walk(page.tree, (node) => !!mdxProblem(node))) {
        if (
          node.type !== "link" &&
          node.type !== "image" &&
          node.type !== "definition"
        ) {
          continue;
        }
        const target = node.url;
        const line = lineOf(node);
        if (SOURCE_LINK.test(target)) {
          findings.push(
            error(
              page,
              line,
              `link to monorepo source ${target}: name the import or the file in the reader's project instead`,
            ),
          );
        }
        if (target === "" || isUrl(target)) continue;
        if (/^([a-z][a-z\d+.-]*:|\/\/)/i.test(target)) {
          findings.push(
            error(
              page,
              line,
              `link to ${target}: only http, https and mailto links open for every reader: link a relative .md file or a full https:// URL`,
            ),
          );
          continue;
        }
        if (target.startsWith("/")) {
          findings.push(
            error(
              page,
              line,
              `link to the site path ${target}: link a relative .md file or a full https:// URL`,
            ),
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
          findings.push(
            error(page, line, `link to ${target}: the docs have no ${file}`),
          );
        } else if (fragment && !ids.has(fragment)) {
          findings.push(
            error(
              page,
              line,
              `link to ${target}: ${file} has no heading #${fragment}`,
            ),
          );
        }
      }
      findings.push(...undefinedReferences(page));
      return findings;
    });
  },
};

/**
 * `[text][label]` with no `[label]: url` definition. GFM leaves it as plain
 * text, so only the page's text shows it.
 */
function undefinedReferences(page: Page): Finding[] {
  if (!page.tree) return [];
  const findings: Finding[] = [];
  for (const node of walk(page.tree, (node) => !!mdxProblem(node))) {
    const { start, end } = node.position ?? {};
    if (node.type !== "text" || start?.offset === undefined || !end) continue;
    const source = page.body.slice(start.offset, end.offset);
    for (const match of source.matchAll(REFERENCE_TEXT)) {
      const label = match[1] ?? match[2];
      const line =
        start.line + source.slice(0, match.index).split("\n").length - 1;
      findings.push(
        error(
          page,
          line,
          `reference link [${label}] has no definition, so it shows as plain text: add \`[${label}]: <url>\` or write an inline link`,
        ),
      );
    }
  }
  return findings;
}
