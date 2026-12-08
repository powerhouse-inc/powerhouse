import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDocs } from "./docs.js";

const path = (relativePath: string) =>
  fileURLToPath(new URL(relativePath, import.meta.url));
const packageDir = path("..");
const sourceDir = path("../../../apps/academy/docs-next");
const outDir = join(packageDir, "dist", "docs");

const problems = buildDocs({
  sourceDir,
  references: [
    {
      source: join(packageDir, "COMMANDS.md"),
      name: "cli-commands.md",
      title: "ph-cli commands",
      description:
        "Every command ph-cli runs, such as `ph vetra`, `ph generate` and `ph migrate`, with its arguments and options. Read it for a command's exact flags.",
    },
    {
      source: path("../../ph-cmd/COMMANDS.md"),
      name: "ph-cmd-commands.md",
      title: "ph-cmd commands",
      description:
        "`ph init`, `ph use`, `ph update` and the other commands of the global `ph`, with their arguments and options. Read it for the exact flags of those commands.",
    },
  ],
  outDir,
});
const shown = (file: string) => relative(process.cwd(), file);
if (problems.length > 0) {
  console.error(
    `${shown(outDir)} was not written: its README index can't be rendered. Fix these problems in ${shown(sourceDir)}, then run \`pnpm verify\` in apps/academy for the other checks:`,
  );
  for (const { file, line, message } of problems) {
    console.error(`  ${shown(join(sourceDir, file))}:${line}: ${message}`);
  }
  process.exit(1);
}
console.log(`Wrote ${shown(outDir)} from ${shown(sourceDir)}`);
