import { globSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { repoCli, type Claim, type Cli } from "./checks/cli.ts";
import { ACADEMY_DIR, allPages, REPO_DIR, type Docs } from "./pages.ts";

type Section = {
  /** Globs relative to the repository root. */
  sources: string[];
  /** `<cli> <command path>` prefixes, such as `ph-cli connect`. */
  commands: string[];
};

export type Sections = {
  sections: Record<string, Section>;
  /** Workspace package directories no section covers, with the reason. */
  excluded: Record<string, string>;
  /** Environment variables the gap list leaves out, with the reason. */
  ignoredEnv: Record<string, string>;
  /** Flags the gap list leaves out, with the reason. */
  ignoredFlags: Record<string, string>;
};

/** Something a section's code offers that no page names. */
export type Gap = {
  kind: "command" | "generate-kind" | "flag" | "env";
  /** `ph connect build`, `editor`, `--port` or `PH_NO_TELEMETRY`. */
  name: string;
  /** For a flag, its command, such as `ph-cli connect build`. */
  command?: string;
  sections: string[];
  /** For an environment variable, where the sources read it: `path:line`. */
  readAt?: string[];
};

const SOURCE = /\.(ts|tsx|mts|cts|js|mjs)$/;
const NOT_SOURCE =
  /(^|\/)(node_modules|dist|test|tests|__tests__|e2e)(\/|$)|\.(test|spec|stories|d)\.[cm]?tsx?$/;

export function repoSections(): Sections {
  return JSON.parse(
    readFileSync(join(ACADEMY_DIR, "verify", "sections.json"), "utf-8"),
  ) as Sections;
}

/** The source files a glob matches, relative to the repository root. */
export function globSources(pattern: string): string[] {
  return globSync(pattern, {
    cwd: REPO_DIR,
    exclude: (name) => /^(node_modules|dist)$/.test(String(name)),
  }).filter(
    (file) =>
      SOURCE.test(file) &&
      !NOT_SOURCE.test(file) &&
      statSync(join(REPO_DIR, file)).isFile(),
  );
}

const ENV_READS = [
  /\bprocess\.env\??\.([A-Z][A-Z0-9_]+)\b/g,
  /\bprocess\.env\[\s*["'`]([A-Z][A-Z0-9_]+)["'`]\s*\]/g,
  /\benv\??\.([A-Z][A-Z0-9_]+)\b/g,
  /\benv\[\s*["'`]([A-Z][A-Z0-9_]+)["'`]\s*\]/g,
  /\b\w*Env\w*\(\s*["'`]([A-Z][A-Z0-9_]+)["'`]/g,
];

/** The environment variables a file reads, with the 1-based line of each read. */
export function envReads(text: string): { name: string; line: number }[] {
  const reads: { name: string; line: number }[] = [];
  text.split("\n").forEach((line, index) => {
    for (const pattern of ENV_READS) {
      for (const match of line.matchAll(pattern)) {
        if (!reads.some((r) => r.name === match[1] && r.line === index + 1)) {
          reads.push({ name: match[1], line: index + 1 });
        }
      }
    }
  });
  return reads;
}

const commandKey = (cli: string, path: string) => `${cli} ${path}`;

/** Whether `key` is the command `prefix` or one of its subcommands, flags or arguments. */
const within = (key: string, prefix: string) =>
  key === prefix || key.startsWith(`${prefix} `);

/**
 * The sections whose `commands` cover a command with the longest prefix, so
 * `ph-cli generate editor` goes to the section that names it, not to the one
 * that names `ph-cli generate`.
 */
export function commandSections(
  sections: Sections,
  cli: string,
  path: string,
): string[] {
  const key = commandKey(cli, path);
  const longest = Object.entries(sections.sections).map(([name, section]) => ({
    name,
    length: Math.max(
      -1,
      ...section.commands
        .filter((prefix) => within(key, prefix))
        .map((prefix) => prefix.length),
    ),
  }));
  const best = Math.max(-1, ...longest.map(({ length }) => length));
  return best === -1
    ? []
    : longest.filter(({ length }) => length === best).map(({ name }) => name);
}

/** What a claim resolved to, without `<subcommand>` or a note in parentheses. */
const resolvedTo = (claim: Claim) =>
  claim.resolution?.split(", ").map((entry) =>
    entry
      .trim()
      .replace(/ <subcommand>$/, "")
      .replace(/ \(.*\)$/, ""),
  ) ?? [];

/** The commands, flags, `generate` kinds and environment variables no page names. */
export function findGaps(
  docs: Docs,
  claims: Claim[],
  cli: Cli = repoCli(),
  sections: Sections = repoSections(),
): Gap[] {
  const pages = allPages(docs);
  const named = new Set(claims.flatMap(resolvedTo));
  // `ph desktop` resolves to `ph-cli run desktop`, which names `ph-cli run`.
  const commandNamed = (key: string) =>
    [...named].some((entry) => within(entry, key));
  const pagesClaiming = (key: string) =>
    pages.filter((page) =>
      claims.some(
        (claim) =>
          claim.page === page.path &&
          claim.kind === "command" &&
          resolvedTo(claim).some((entry) => within(entry, key)),
      ),
    );
  const gaps: Gap[] = [];

  for (const list of cli.lists) {
    for (const command of list.commands) {
      const key = commandKey(list.cli, command.path);
      const isNamed = commandNamed(key);
      const where = commandSections(sections, list.cli, command.path);
      if (!isNamed) {
        const kind = command.path.startsWith("generate ")
          ? "generate-kind"
          : "command";
        gaps.push({
          kind,
          name:
            kind === "generate-kind"
              ? command.path.slice("generate ".length)
              : `ph ${command.path}`,
          command: key,
          sections: where,
        });
        continue;
      }
      const onPages = pagesClaiming(key);
      for (const option of [...command.options, ...command.flags]) {
        if (option.name in sections.ignoredFlags) continue;
        const names = [option.name, option.short].filter(
          (name): name is string => !!name,
        );
        const flagNamed =
          names.some((name) => named.has(`${key} ${name}`)) ||
          onPages.some((page) =>
            page.inlineCode.some(({ value }) =>
              names.some(
                (name) =>
                  value === name ||
                  value.startsWith(`${name} `) ||
                  value.startsWith(`${name}=`),
              ),
            ),
          );
        if (!flagNamed) {
          gaps.push({
            kind: "flag",
            name: option.name,
            command: key,
            sections: where,
          });
        }
      }
    }
  }

  const env = new Map<string, { sections: Set<string>; readAt: string[] }>();
  for (const [name, section] of Object.entries(sections.sections)) {
    const files = new Set(section.sources.flatMap(globSources));
    for (const file of files) {
      const text = readFileSync(join(REPO_DIR, file), "utf-8");
      for (const read of envReads(text)) {
        if (read.name in sections.ignoredEnv) continue;
        const entry = env.get(read.name) ?? {
          sections: new Set(),
          readAt: [],
        };
        entry.sections.add(name);
        const at = `${file}:${read.line}`;
        if (!entry.readAt.includes(at)) entry.readAt.push(at);
        env.set(read.name, entry);
      }
    }
  }
  const pageText = pages.map((page) => page.text).join("\n");
  for (const [name, { sections: where, readAt }] of env) {
    if (new RegExp(`\\b${name}\\b`).test(pageText)) continue;
    gaps.push({
      kind: "env",
      name,
      sections: [...where].sort(),
      readAt: readAt.sort().slice(0, 5),
    });
  }

  const order = ["command", "generate-kind", "flag", "env"];
  return gaps.sort(
    (a, b) =>
      order.indexOf(a.kind) - order.indexOf(b.kind) ||
      (a.command ?? "").localeCompare(b.command ?? "") ||
      a.name.localeCompare(b.name),
  );
}
