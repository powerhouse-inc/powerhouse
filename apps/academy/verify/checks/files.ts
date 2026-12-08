import type { Check } from "../check.ts";
import { INDEX, type Finding } from "../pages.ts";

/** `02-document-models`, `03-add-an-operation`. */
const NAME = /^\d{2}-[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_LINES = 250;

const error = (page: string, line: number, message: string): Finding => ({
  page,
  line,
  message,
  severity: "error",
});

/** Why a page can't ship where it is, judged from its path alone. */
export function pathProblem(path: string): string | undefined {
  if (path === INDEX) return undefined;
  if (path.endsWith(".mdx")) return "an MDX file: write the page as .md";
  if (!path.includes("/")) {
    return "a page outside a section folder: move it into one";
  }
  const names = path.replace(/\.md$/, "").split("/");
  if (!names.every((name) => NAME.test(name))) {
    return "a folder or file name that isn't NN-kebab-case: name it like 02-create-a-project.md";
  }
}

/** File and folder names, and the index page ph-cli renders the README from. */
export const fileNames: Check = {
  name: "file names",
  category: "structure",
  run: (docs) => {
    const findings = docs.files.flatMap((path) => {
      const problem = pathProblem(path);
      return problem ? [error(path, 1, problem)] : [];
    });
    if (!docs.files.includes(INDEX)) {
      findings.push(
        error(INDEX, 1, "missing: ph-cli renders README.md from its body"),
      );
    }
    return findings;
  },
};

/** Pages split at about 250 lines. */
export const length: Check = {
  name: "page length",
  category: "structure",
  run: (docs) =>
    docs.pages.flatMap((page) => {
      const lines = page.text.replace(/\r?\n$/, "").split(/\r?\n/).length;
      return lines > MAX_LINES
        ? [
            error(
              page.path,
              MAX_LINES + 1,
              `${lines} lines: split the page, which must stay at or under ${MAX_LINES}`,
            ),
          ]
        : [];
    }),
};

/** Page IDs, the path without number prefixes, name one page each. */
export const pageIds: Check = {
  name: "page IDs",
  category: "structure",
  run: (docs) => {
    const seen = new Map<string, string>();
    const findings: Finding[] = [];
    for (const page of docs.pages) {
      const other = seen.get(page.id);
      if (other) {
        findings.push(
          error(
            page.path,
            1,
            `page ID ${page.id} is also ${other}: rename one of them`,
          ),
        );
      } else {
        seen.set(page.id, page.path);
      }
    }
    return findings;
  },
};
