import { projectFiles, writeFileEnsuringDir } from "@powerhousedao/shared/clis";
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { agentsTemplate, claudeTemplate } from "templates";

export const AGENTS_BEGIN_MARKER =
  "<!-- powerhouse:begin — ph rewrites this block. Write project notes below the end marker. -->";
export const AGENTS_END_MARKER = "<!-- powerhouse:end -->";
// Fixed prefixes, so a later wording of the begin marker is still found.
const BEGIN_PREFIX = "<!-- powerhouse:begin";
const CLAUDE_IMPORT = "@AGENTS.md";

export const MANAGED_RECORD_PATH = ".agents/powerhouse-managed.json";

/** The files migrate writes agent guidance to, besides skill folders. */
export const MANAGED_AGENT_FILES = [
  "AGENTS.md",
  "CLAUDE.md",
  MANAGED_RECORD_PATH,
  ".claude/settings.json",
  ".cursor/cli.json",
  ".gemini/settings.json",
];

export type AgentFileAction =
  | "written"
  | "replaced"
  | "updated"
  | "removed"
  | "left alone"
  | "kept deleted";

export type AgentFileResult = {
  path: string;
  action: AgentFileAction;
  /** What the user should know about the action, e.g. their text was replaced. */
  notice?: string;
};

export const AGENTS_MD_REPLACED_NOTICE =
  "⚠ AGENTS.md had no managed block, so ph migrate replaced the whole file; `git diff AGENTS.md` shows what was there. Copy your own notes below the end marker.";
export const CLAUDE_MD_REPLACED_NOTICE =
  "⚠ CLAUDE.md did not start with @AGENTS.md, so ph migrate replaced the whole file; `git diff CLAUDE.md` shows what was there. Copy your own notes below the @AGENTS.md line.";

export type ManagedRecord = { files: string[]; skills: string[] };

export function readManagedRecord(
  projectDir: string,
): ManagedRecord | undefined {
  const recordPath = join(projectDir, MANAGED_RECORD_PATH);
  const text = projectFiles.read(recordPath);
  if (text === undefined) return undefined;
  try {
    const record = JSON.parse(text) as Partial<ManagedRecord>;
    return { files: record.files ?? [], skills: record.skills ?? [] };
  } catch {
    console.warn(
      `⚠ ${MANAGED_RECORD_PATH} could not be read; deleted agent files are written again.`,
    );
    return undefined;
  }
}

export async function writeManagedRecord(
  projectDir: string,
  record: ManagedRecord,
) {
  await writeFileEnsuringDir(
    join(projectDir, MANAGED_RECORD_PATH),
    `${JSON.stringify(record, null, 2)}\n`,
  );
}

/** Blank lines around the body, as Markdown formatters write them, so a
 * formatted AGENTS.md still holds the current block. */
export const agentsMdBlock = () =>
  `${AGENTS_BEGIN_MARKER}\n\n${agentsTemplate.trim()}\n\n${AGENTS_END_MARKER}`;

/** A new AGENTS.md: the managed block, then the project's own section. */
export const agentsMdFile = () => `${agentsMdBlock()}\n\n## Project notes\n`;

/** Where the managed block starts and ends; undefined without both markers.
 * The block ends at the first end marker after a begin marker, and starts at
 * the last begin marker before that, so a marker quoted above the block is
 * not taken for it. */
function managedBlockRange(agentsMd: string): [number, number] | undefined {
  const first = agentsMd.indexOf(BEGIN_PREFIX);
  const end = first === -1 ? -1 : agentsMd.indexOf(AGENTS_END_MARKER, first);
  if (end === -1) return undefined;
  return [
    agentsMd.lastIndexOf(BEGIN_PREFIX, end),
    end + AGENTS_END_MARKER.length,
  ];
}

const hasManagedBlock = (agentsMd: string) =>
  managedBlockRange(agentsMd) !== undefined;

/** Whether a block is the current one. A formatter may have rewrapped its
 * paragraphs, so line breaks inside a paragraph don't count; indentation and
 * the blank lines between paragraphs do. */
const isCurrentBlock = (block: string) =>
  paragraphs(block) === paragraphs(agentsMdBlock());
const paragraphs = (text: string) =>
  text
    .replace(/\r\n/g, "\n")
    .trim()
    .split(/\n(?:[ \t]*\n)+/)
    .map((paragraph) => paragraph.replace(/[ \t]*\n[ \t]*/g, " "))
    .join("\n\n");

/** AGENTS.md with its managed block replaced; the whole file when it has no
 * markers, the format before codegen managed it. */
export function managedAgentsMd(existing: string): string {
  const range = managedBlockRange(existing);
  if (!range) return agentsMdFile();
  const [begin, end] = range;
  if (isCurrentBlock(existing.slice(begin, end))) return existing;
  return existing.slice(0, begin) + agentsMdBlock() + existing.slice(end);
}

export type AgentsMdRefresh = "updated" | "current" | "no file" | "no markers";

/** Rewrites only AGENTS.md's managed block, as the dev commands do when they
 * start. A missing file, or one without markers, is left to ph migrate, which
 * says when it replaces a whole file. */
export async function refreshAgentsMdBlock(
  projectDir: string,
): Promise<AgentsMdRefresh> {
  const filePath = join(projectDir, "AGENTS.md");
  let bytes: Buffer;
  try {
    bytes = await readFile(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "no file";
    throw error;
  }
  // Latin-1 maps each byte to one character, so the ASCII markers' offsets
  // are byte offsets and the bytes outside the block are written back as
  // they were, whatever their encoding.
  const range = managedBlockRange(bytes.toString("latin1"));
  if (!range) return "no markers";
  const [begin, end] = range;
  const current = bytes.subarray(begin, end).toString("utf-8");
  if (isCurrentBlock(current)) return "current";
  // A Windows checkout may have CRLF line endings; the block keeps the file's.
  const block = current.includes("\r\n")
    ? agentsMdBlock().replace(/\n/g, "\r\n")
    : agentsMdBlock();
  await writeFileEnsuringDir(
    filePath,
    Buffer.concat([
      bytes.subarray(0, begin),
      Buffer.from(block),
      bytes.subarray(end),
    ]),
  );
  return "updated";
}

/** Whether two paths resolve to one file on disk. */
function isSameFile(a: string, b: string) {
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return false;
  }
}

/** CLAUDE.md as the import form; undefined when it already starts with it. */
export function managedClaudeMd(existing: string): string | undefined {
  const firstLine = existing.trimStart().split("\n", 1)[0]?.trim();
  return firstLine === CLAUDE_IMPORT ? undefined : claudeTemplate.trimStart();
}

/** AGENTS.md and CLAUDE.md; a file the record lists but the project lacks was
 * deleted by the user and stays deleted. */
export async function writeAgentInstructionFiles(
  projectDir: string,
): Promise<AgentFileResult[]> {
  const record = readManagedRecord(projectDir);
  const agentsMdPath = join(projectDir, "AGENTS.md");
  // Path, update, new file, and the notice for an update that replaces it whole.
  const files: [
    string,
    (existing: string) => string | undefined,
    string,
    (existing: string) => string | undefined,
  ][] = [
    [
      "AGENTS.md",
      managedAgentsMd,
      agentsMdFile(),
      (existing) =>
        hasManagedBlock(existing) ? undefined : AGENTS_MD_REPLACED_NOTICE,
    ],
    [
      "CLAUDE.md",
      managedClaudeMd,
      claudeTemplate.trimStart(),
      () => CLAUDE_MD_REPLACED_NOTICE,
    ],
  ];
  const results: AgentFileResult[] = [];
  for (const [path, update, fresh, wholeFileNotice] of files) {
    const filePath = join(projectDir, path);
    // A CLAUDE.md that is a symlink to AGENTS.md, or the other way round,
    // already gives Claude the block; writing it would overwrite AGENTS.md.
    if (path === "CLAUDE.md" && isSameFile(filePath, agentsMdPath)) {
      results.push({ path, action: "left alone" });
      continue;
    }
    const existing = projectFiles.read(filePath);
    if (existing === undefined) {
      if (record?.files.includes(path)) {
        results.push({ path, action: "kept deleted" });
        continue;
      }
      await writeFileEnsuringDir(filePath, fresh);
      results.push({ path, action: "written" });
      continue;
    }
    const contents = update(existing);
    if (contents === undefined || contents === existing) {
      results.push({ path, action: "left alone" });
      continue;
    }
    await writeFileEnsuringDir(filePath, contents);
    const notice = wholeFileNotice(existing);
    results.push({ path, action: "replaced", ...(notice && { notice }) });
  }
  const written = new Set([
    ...(record?.files ?? []),
    ...files.map(([path]) => path),
  ]);
  await writeManagedRecord(projectDir, {
    files: [...written],
    skills: record?.skills ?? [],
  });
  return results;
}

/** The managed agent paths with uncommitted changes; undefined outside a git
 * work tree. */
export function uncommittedAgentFiles(
  projectDir: string,
  paths: readonly string[] = MANAGED_AGENT_FILES,
): string[] | undefined {
  const git = (args: string[]) =>
    execFileSync("git", args, {
      cwd: projectDir,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  try {
    if (git(["rev-parse", "--is-inside-work-tree"]).trim() !== "true") {
      return undefined;
    }
  } catch {
    return undefined;
  }
  const status = git([
    "status",
    "--porcelain",
    "--untracked-files=all",
    "--",
    ...paths,
  ]);
  return status
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3));
}

/** The managed agent paths git ignores. */
export function ignoredAgentFiles(
  projectDir: string,
  paths: readonly string[],
): string[] {
  try {
    return execFileSync("git", ["check-ignore", "--", ...paths], {
      cwd: projectDir,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .split("\n")
      .filter(Boolean);
  } catch {
    // Exit code 1: none is ignored.
    return [];
  }
}

/** Stops a migrate that would replace uncommitted agent files. An AGENTS.md
 * whose block is current, as the dev commands leave it, isn't replaced. */
export function assertAgentFilesCommitted(
  projectDir: string,
  paths: readonly string[],
) {
  const agentsMdPath = join(projectDir, "AGENTS.md");
  const agentsMd = projectFiles.read(agentsMdPath);
  const agentsMdKept =
    agentsMd !== undefined && managedAgentsMd(agentsMd) === agentsMd;
  // A CLAUDE.md that is the same file as AGENTS.md is written only as AGENTS.md.
  const isAgentsMd = (path: string) =>
    path === "AGENTS.md" ||
    (path === "CLAUDE.md" && isSameFile(join(projectDir, path), agentsMdPath));
  const replaced = paths.filter((path) => !(agentsMdKept && isAgentsMd(path)));
  const uncommitted =
    replaced.length === 0 ? [] : uncommittedAgentFiles(projectDir, replaced);
  if (uncommitted === undefined) {
    console.warn(
      "⚠ Not a git repository: ph migrate replaces agent guidance files and can't show what it replaced.",
    );
    return;
  }
  const ignored = ignoredAgentFiles(projectDir, paths);
  if (ignored.length > 0) {
    console.warn(
      `⚠ git ignores ${ignored.join(", ")}: teammates don't get them, and ph migrate can't show what it replaces there.`,
    );
  }
  if (uncommitted.length === 0) return;
  throw new Error(
    [
      "ph migrate replaces these agent files, which have uncommitted changes:",
      ...uncommitted.map((path) => `  ${path}`),
      "Commit or stash them, then run ph migrate again.",
    ].join("\n"),
  );
}
