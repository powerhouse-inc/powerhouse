import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { expect, it } from "vitest";

const PACKAGE = join(import.meta.dirname, "..");
// convert-source-map's mapFileCommentRegex, which Vite uses. Vite follows the
// last match in a file, on any line.
const SOURCE_MAP_URL =
  /(?:\/\/[@#][ \t]+?sourceMappingURL=([^\s'"`]+?)[ \t]*?$)|(?:\/\*[@#][ \t]+sourceMappingURL=([^*]+?)[ \t]*?(?:\*\/){1}[ \t]*?$)/gm;

function sourceMapUrl(code: string): string | undefined {
  const last = [...code.matchAll(SOURCE_MAP_URL)].at(-1);
  return (last?.[1] ?? last?.[2])?.trim();
}

function packedFiles(): Set<string> {
  const output = execFileSync("pnpm", ["pack", "--dry-run", "--json"], {
    cwd: PACKAGE,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  const { files } = JSON.parse(output) as { files: { path: string }[] };
  return new Set(files.map((file) => file.path));
}

// A dev server follows a script's sourceMappingURL and logs an error for
// every map the package does not ship.
it("ships the source map that each packed script names", () => {
  const packed = packedFiles();
  expect(packed, "build the package first").toContain("dist/mount.js");

  const dangling = [...packed]
    .filter((path) => /\.[cm]?js$/.test(path))
    .flatMap((path) => {
      const url = sourceMapUrl(readFileSync(join(PACKAGE, path), "utf8"));
      if (!url || url.startsWith("data:")) return [];
      const map = posix.join(posix.dirname(path), url);
      return packed.has(map) ? [] : [`${path} -> ${map}`];
    });

  expect(dangling).toEqual([]);
});
