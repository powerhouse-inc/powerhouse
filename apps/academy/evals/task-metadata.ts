// Reads the [metadata] table of a task.toml. Harbor ignores the table, so
// run.ts and `pnpm verify` read it with these regexes instead of a TOML parser.

export const TIERS = ["core", "advanced"] as const;
export type Tier = (typeof TIERS)[number];

/** The TOML without its `#` comments, keeping a `#` inside a string. */
const withoutComments = (toml: string) =>
  toml
    .split("\n")
    .map((line) =>
      line.replace(/^((?:[^#"']|"(?:[^"\\]|\\.)*"|'[^']*')*)#.*$/, "$1"),
    )
    .join("\n");

const metadataTable = (toml: string) =>
  /^\[metadata\][^\n]*\n([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(
    withoutComments(toml),
  )?.[1];

const quoted = (text: string) =>
  [...text.matchAll(/"([^"]*)"|'([^']*)'/g)].map(
    ([, double, single]) => double ?? single,
  );

/** The `pages` array of the `[metadata]` table. */
export function metadataPages(toml: string): string[] | undefined {
  const list = metadataTable(toml)?.match(/^pages\s*=\s*\[([\s\S]*?)\]/m)?.[1];
  if (list === undefined || list === "") return undefined;
  return quoted(list);
}

/** The `tier` of the `[metadata]` table, when it is one of TIERS. */
export function metadataTier(toml: string): Tier | undefined {
  const value = metadataTable(toml)?.match(/^tier\s*=\s*(.*)$/m)?.[1];
  const tier = value === undefined ? undefined : quoted(value)[0];
  return TIERS.find((known) => known === tier);
}

export function metadataField(
  toml: string,
  field: "id" | "scope" | "goal" | "primary" | "requires_version",
) {
  const line = metadataTable(toml)
    ?.split("\n")
    .find((row) => row.split("=")[0]?.trim() === field);
  return line ? quoted(line)[0] : undefined;
}
