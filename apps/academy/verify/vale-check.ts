import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Check } from "./check.ts";
import { allPages, type Docs, type Finding, type Page } from "./pages.ts";
import { runVale } from "./vale.ts";

type Alert = {
  Check: string;
  Message: string;
  Line: number;
  /** `.vale.ini` sets `MinAlertLevel = warning`. */
  Severity: "warning" | "error";
};

/**
 * The page as Vale should read it, line for line. Vale reads frontmatter as
 * plain text, so code spans in a description would count as prose. This
 * blanks the frontmatter and puts the parsed description, as Markdown, on its
 * key's line. The title is left out: the `#` heading repeats it.
 */
export function valeText(page: Page): string {
  const lines = page.body.split("\n");
  const source = page.text.replace(/^﻿/, "").split(/\r?\n/);
  const key = source.findIndex(
    (line, index) => lines[index] === "" && /^description\s*:/.test(line),
  );
  if (key !== -1 && page.description) lines[key] = page.description;
  return lines.join("\n");
}

/** Runs Vale once over every page and maps its alerts to findings. */
export function valeFindings(docs: Docs): Finding[] {
  const pages = allPages(docs);
  const dir = mkdtempSync(join(tmpdir(), "docs-next-vale-"));
  try {
    for (const page of pages) {
      const path = join(dir, page.path);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, valeText(page));
    }
    const result = runVale(
      ["--output", "JSON", ...pages.map((page) => page.path)],
      dir,
    );
    let alerts: Record<string, Alert[]>;
    try {
      alerts = JSON.parse(result.stdout || "{}");
    } catch {
      throw new Error(`Vale failed:\n${result.stderr}${result.stdout}`);
    }
    if (result.status !== 0 && result.status !== 1) {
      throw new Error(`Vale exited with ${result.status}:\n${result.stderr}`);
    }
    return Object.entries(alerts).flatMap(([path, list]) =>
      list.map((alert) => ({
        page: path.split("\\").join("/"),
        line: alert.Line,
        message: `${alert.Check}: ${alert.Message}`,
        severity: alert.Severity,
      })),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Vale with the Vale, Google and Powerhouse styles in `vale/`. */
export const vale: Check = {
  name: "Vale",
  category: "prose",
  run: valeFindings,
};
