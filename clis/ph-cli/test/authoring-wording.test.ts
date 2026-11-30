import { runSafely } from "cmd-ts";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { ts } from "ts-morph";
import { describe, expect, it } from "vitest";
import { subgraphDiagnostics } from "../../../packages/document-model/src/definition/subgraph/diagnostic-codes.js";
import { checkDiagnostics } from "../../../packages/document-model/src/definition/tooling/check/diagnostic-codes.js";
import { inspectDiagnostics } from "../../../packages/document-model/src/definition/tooling/inspect/diagnostic-codes.js";
import { releaseDiagnostics } from "../../../packages/document-model/src/definition/tooling/release/diagnostic-codes.js";
import { subgraphToolingDiagnostics } from "../../../packages/document-model/src/definition/tooling/subgraph/diagnostic-codes.js";
import { generate } from "../src/commands/generate.js";
import { migrate } from "../src/commands/migrate.js";
import { model } from "../src/commands/model.js";

/**
 * Values a program reads, which keep the two words: diagnostic codes, a check
 * name, wire values, and the `style`, `kind` and `layout` values as JSON
 * prints them.
 */
const IDENTIFIER_VALUES = [
  "PH-SG-SCHEMA-FIRST-CONFLICT",
  "PH-SG-SCHEMA-FIRST-UNCHECKED",
  "subgraph-schema-first-sdl",
  "explicit-schema-first",
  "schema-first-id:",
  '"schema-first"',
  '"code-first"',
];

const STYLE_WORD = /(schema|code)[- ]first/i;

/** The lines of `text` that name an authoring style outside an identifier value. */
function styleWordLines(text: string): string[] {
  return text
    .split("\n")
    .filter((line) =>
      STYLE_WORD.test(
        IDENTIFIER_VALUES.reduce(
          (rest, value) => rest.replaceAll(value, ""),
          line,
        ),
      ),
    );
}

type Group = typeof generate | typeof model | typeof migrate;

async function helpOf(group: Group, argv: string[]): Promise<string> {
  const result = await runSafely(group, [...argv, "--help"]);
  if (result._tag !== "error") throw new Error("--help printed no help");
  return stripVTControlCharacters(result.error.config.message);
}

/** The help of a command group and of each subcommand its help lists. */
async function helpTexts(group: Group): Promise<Record<string, string>> {
  const own = await helpOf(group, []);
  const subcommands = [...own.matchAll(/^- (\S+)/gm)].map(([, name]) => name);
  const texts: Record<string, string> = { [group.name]: own };
  for (const name of subcommands) {
    texts[`${group.name} ${name}`] = await helpOf(group, [name]);
  }
  return texts;
}

const REPO = fileURLToPath(new URL("../../../", import.meta.url));

/**
 * Where the text `ph migrate --document-models` and `--subgraphs` print and
 * write comes from: the command, the services it loads with their helpers,
 * the argument definitions, and codegen's converter, generators, utilities and
 * the templates the converter writes from. Each directory is read whole, tests
 * aside, so a module added under one is covered; add a root when the
 * conversion prints or writes text from somewhere else. The legacy generator
 * is left out: `ph migrate` does not print its text.
 */
const MIGRATE_ROOTS = [
  "clis/ph-cli/src/commands/migrate.ts",
  "clis/ph-cli/src/services",
  "packages/shared/clis/args",
  "packages/codegen/src/codegen",
  "packages/codegen/src/templates/code-first",
  "packages/codegen/src/utils",
];
const LEGACY_GENERATOR = "packages/codegen/src/codegen/schema-first/";

const MIGRATE_SOURCES = MIGRATE_ROOTS.flatMap((root) =>
  root.endsWith(".ts")
    ? [root]
    : readdirSync(`${REPO}${root}`, { recursive: true, encoding: "utf8" })
        .map((name) => `${root}/${name.replaceAll("\\", "/")}`)
        .filter(
          (file) =>
            /\.m?tsx?$/.test(file) &&
            !/\.test\.m?tsx?$/.test(file) &&
            !file.startsWith(LEGACY_GENERATOR),
        ),
);

/**
 * Each line of the string and template literals of a TypeScript source, as
 * `<line>: <text>`. Module specifiers and the comments outside the literals
 * are not text a user reads, so they are left out.
 */
function literalLines(text: string): string[] {
  const source = ts.createSourceFile(
    "source.ts",
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  const lines: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateExpression(node)
    ) {
      const { parent } = node;
      const isModuleSpecifier =
        ((ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
          parent.moduleSpecifier === node) ||
        (ts.isCallExpression(parent) &&
          parent.expression.kind === ts.SyntaxKind.ImportKeyword);
      if (isModuleSpecifier) return;
      const { line } = source.getLineAndCharacterOfPosition(
        node.getStart(source),
      );
      // A template's text holds the literals inside its placeholders.
      for (const [offset, part] of node.getText(source).split("\n").entries()) {
        lines.push(`${line + offset + 1}: ${part.trim()}`);
      }
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return lines;
}

describe("the words for the two authoring forms", () => {
  it("tells a style word in prose from one inside an identifier value", () => {
    expect(
      styleWordLines(
        [
          "PH-SG-SCHEMA-FIRST-CONFLICT [warning/composition]",
          'style: "schema-first", serialization explicit-schema-first',
          "a schema-first subgraph",
          "Code-first models declare: none.",
          "a legacy subgraph and a `Subgraph` class",
        ].join("\n"),
      ),
    ).toStrictEqual([
      "a schema-first subgraph",
      "Code-first models declare: none.",
    ]);
  });

  it("are absent from the help of ph generate and ph model", async () => {
    const texts = {
      ...(await helpTexts(generate)),
      ...(await helpTexts(model)),
    };
    expect(Object.keys(texts)).toEqual(
      expect.arrayContaining([
        "generate",
        "generate document-model",
        "generate subgraph",
        "model",
        "model check",
        "model inspect",
      ]),
    );
    expect(
      Object.entries(texts).flatMap(([command, text]) =>
        styleWordLines(text).map((line) => `ph ${command}: ${line}`),
      ),
    ).toStrictEqual([]);
  });

  it("are absent from the diagnostic catalog, outside the codes", () => {
    const catalogs = [
      checkDiagnostics,
      inspectDiagnostics,
      releaseDiagnostics,
      subgraphToolingDiagnostics,
      subgraphDiagnostics,
    ];
    const entries = new Map(
      catalogs.flatMap(({ codes }) =>
        Object.entries(codes).map(
          ([code, { meaning }]) => [code, `${code}: ${meaning}`] as const,
        ),
      ),
    );
    expect(entries.has("PH-SG-SCHEMA-FIRST-CONFLICT")).toBe(true);
    expect(styleWordLines([...entries.values()].join("\n"))).toStrictEqual([]);
  });

  it("are absent from the help of ph migrate", async () => {
    const help = await helpOf(migrate, []);
    for (const flag of [
      "--document-models",
      "--document-model",
      "--subgraphs",
      "--subgraph",
    ]) {
      expect(help).toMatch(new RegExp(String.raw`^\s+${flag}\s`, "m"));
    }
    expect(styleWordLines(help)).toStrictEqual([]);
  });

  it("are found in the string and template literals of a source, not in its comments or module paths", () => {
    const source = [
      'import { a } from "../templates/code-first/a.js";',
      "// The schema-first map never checked them.",
      "/** A code-first subgraph. */",
      'if (style === "code-first") out(`${label}: already code-first\\n`);',
      'refuse("The SDL declares a schema block.", "Keep this subgraph schema-first.");',
      "const header = `/**",
      " * Migrated from the schema-first reducers by ph migrate.",
      " */`;",
    ].join("\n");
    expect(styleWordLines(literalLines(source).join("\n"))).toStrictEqual([
      "4: `${label}: already code-first\\n`",
      '5: "Keep this subgraph schema-first."',
      "7: * Migrated from the schema-first reducers by ph migrate.",
    ]);
  });

  it("are absent from what ph migrate prints and writes, outside comments and identifier values", () => {
    const sources = MIGRATE_SOURCES.map((file) => ({
      file,
      lines: literalLines(readFileSync(`${REPO}${file}`, "utf8")),
    }));
    expect(sources.map(({ file }) => file)).toEqual(
      expect.arrayContaining([
        "clis/ph-cli/src/services/migrate-document-models.ts",
        "clis/ph-cli/src/services/migrate-subgraphs.ts",
        "packages/codegen/src/codegen/document-model-migration.ts",
        "packages/codegen/src/codegen/subgraph-migration.ts",
      ]),
    );
    expect(
      sources.flatMap(({ file, lines }) =>
        styleWordLines(lines.join("\n")).map((line) => `${file}:${line}`),
      ),
    ).toStrictEqual([]);
  });
});
