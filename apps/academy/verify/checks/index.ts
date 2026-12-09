import type { Check } from "../check.ts";
import { cliCommands } from "./cli.ts";
import { deprecatedImports } from "./exports.ts";
import { fileNames, length, pageIds } from "./files.ts";
import { knownPitfalls } from "./pitfalls.ts";
import { heading, links, mdx, parse } from "./structure.ts";
import { vale } from "../vale-check.ts";
import { snippets } from "../snippets.ts";

/** Every check `pnpm verify` runs on the pages. */
export const CHECKS: Check[] = [
  fileNames,
  length,
  pageIds,
  parse,
  heading,
  mdx,
  links,
  cliCommands,
  deprecatedImports,
  knownPitfalls,
  vale,
  snippets,
];
