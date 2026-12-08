import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  documentModelPrompt,
  plainObjectSubgraphPrompt,
  subgraphPrompt,
} from "../src/project/legacy-prompts.js";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));

/** Where the text `ph migrate --document-model` and `--subgraph` print, and their help, come from. */
const CLI_ROOTS = [
  "clis/ph-cli/src/services",
  "packages/codegen/src/codegen",
  "packages/shared/clis/args",
];

function sourceText(path: string): string {
  const absolute = join(REPO, path);
  if (path.endsWith(".ts")) return readFileSync(absolute, "utf8");
  return readdirSync(absolute, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() ||
        (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")),
    )
    .map((entry) => sourceText(join(path, entry.name)))
    .join("\n");
}

const cli = CLI_ROOTS.map(sourceText).join("\n");

const documentModel = documentModelPrompt({
  folder: "document-models/todo",
  type: "powerhouse/todo",
  command: "ph migrate --document-model todo",
});
const subgraph = subgraphPrompt({
  folder: "subgraphs/orders",
  command: "ph migrate --subgraph orders",
});
const plainObject = plainObjectSubgraphPrompt({ folder: "subgraphs/orders" });

/**
 * What a prompt tells the agent to look for, and the text `ph migrate` prints
 * or its help says. A change to either side fails here, so the prompt is
 * rechecked against the command.
 */
const QUOTED: { prompt: string; quote: string; cli: string }[] = [
  {
    prompt: documentModel,
    quote: "`converted ... every version keeps its definition`",
    cli: "; every version keeps its definition",
  },
  { prompt: documentModel, quote: "`not converted`", cli: "not converted" },
  { prompt: documentModel, quote: "`Note:` line", cli: "`Note: " },
  {
    prompt: documentModel,
    quote: "`--rename-conflicting-types`",
    cli: "--rename-conflicting-types",
  },
  {
    prompt: documentModel,
    quote: "where the names the generated code exported go",
    cli: "export the names the generated code exported",
  },
  {
    prompt: documentModel,
    quote: "the command rewrites imports in this project only",
    cli: "imports of removed files are rewritten",
  },
  {
    prompt: subgraph,
    quote: "`converted ... it serves the same schema`",
    cli: "; it serves the same schema",
  },
  {
    prompt: plainObject,
    quote: "`index.ts exports no subgraph class`",
    cli: "index.ts exports no subgraph class.",
  },
  { prompt: subgraph, quote: "`// ph migrate:`", cli: "// ph migrate:" },
  {
    prompt: subgraph,
    quote: "a repair that says to convert it by hand",
    cli: "Convert the subgraph by hand.",
  },
  {
    prompt: subgraph,
    quote: "or to leave it as it is",
    cli: "Leave this legacy subgraph as it is.",
  },
];

describe("the agent prompts for legacy modules", () => {
  it.each(QUOTED)("quote $quote matches what ph migrate prints", (entry) => {
    expect(entry.prompt).toContain(entry.quote);
    expect(cli).toContain(entry.cli);
  });

  it("name no authoring style and no layout the converter writes", () => {
    for (const prompt of [documentModel, subgraph, plainObject]) {
      expect(prompt).not.toMatch(/(schema|code)[- ]first/i);
      expect(prompt).not.toContain("compat/");
    }
  });

  it("give the by-hand recipe only for a subgraph no command converts", () => {
    expect(subgraph).not.toContain("registerSubgraphInstance");
    expect(plainObject).toContain("registerSubgraphInstance");
    expect(plainObject).not.toContain("ph migrate --subgraph");
  });
});
