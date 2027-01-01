import type { SubgraphMigrationFile } from "@powerhousedao/codegen";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { assertChangesWritable } from "../project-files.js";
import {
  applyToFiles,
  type Files,
  inputsDigest,
  migrationTarget,
  readPackage,
} from "./files.js";

const transaction = ".ph-index-migration";
export class MigrationConflict extends Error {}

const local = z
  .string()
  .min(1)
  .refine(
    (path) =>
      !/[\\:\0]/.test(path) &&
      path.split("/").every((part) => part && part !== "." && part !== ".."),
  );
const editSchema = z.strictObject({
  path: local.refine(
    (path) =>
      migrationTarget.test(path) || /^subgraphs\/.+\.graphql$/.test(path),
  ),
  before: z.string().nullable(),
  after: z.string().nullable(),
  mode: z.int().min(0).max(0o777),
});
const journalSchema = z
  .strictObject({
    formatVersion: z.literal(1),
    pid: z.int().positive(),
    planDigest: z.string().regex(/^sha256:[\da-f]{64}$/),
    edits: z.array(editSchema).min(1),
    directories: z.array(local),
  })
  .refine(
    ({ edits, directories }) =>
      new Set(edits.map((edit) => edit.path)).size === edits.length &&
      new Set(directories).size === directories.length &&
      directories.every((dir) =>
        edits.some((edit) => edit.path.startsWith(dir + "/")),
      ),
  );
type Edit = z.infer<typeof editSchema>;
type Journal = z.infer<typeof journalSchema>;

function current(root: string, path: string) {
  assertChangesWritable(root, [{ path }]);
  const file = join(root, path);
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

function check(condition: boolean, path: string) {
  if (!condition)
    throw new MigrationConflict(
      `${path} changed during migration. Review the current files and run --dry-run again.`,
    );
}

function install(root: string, edit: Edit, index: number, restore = false) {
  const from = restore ? edit.after : edit.before;
  const to = restore ? edit.before : edit.after;
  const file = join(root, edit.path);
  const staging = join(
    root,
    transaction,
    `${restore ? "restore" : "edit"}-${index}`,
  );
  if (to !== null) {
    assertChangesWritable(root, [{ path: staging }]);
    if (restore) rmSync(staging, { force: true });
    writeFileSync(staging, to, { flush: true, flag: "wx", mode: 0o600 });
    chmodSync(staging, edit.mode);
  }
  check(current(root, edit.path) === from, edit.path);
  if (to === null) rmSync(file);
  else renameSync(staging, file);
}

function rollback(
  root: string,
  journal: Journal,
  written = journal.edits.length,
) {
  const conflicts: string[] = [];
  for (let index = written - 1; index >= 0; index--) {
    const edit = journal.edits[index];
    try {
      const now = current(root, edit.path);
      if (now === edit.before) continue;
      check(now === edit.after, edit.path);
      install(root, edit, index, true);
    } catch {
      conflicts.push(edit.path);
    }
  }
  for (const dir of journal.directories.toReversed()) {
    if (!existsSync(join(root, dir))) continue;
    try {
      assertChangesWritable(root, [{ path: dir }]);
      rmdirSync(join(root, dir));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOTEMPTY") throw error;
    }
  }
  if (conflicts.length)
    throw new MigrationConflict(
      "Recovery preserved changes in " +
        conflicts.join(", ") +
        ". Review .ph-index-migration/pending before retrying.",
    );
}

function readJournal(root: string, file: string): Journal {
  const parsed = journalSchema.safeParse(
    JSON.parse(readFileSync(file, "utf8")),
  );
  if (!parsed.success) {
    throw new Error(
      "Invalid migration journal. Restore the package from its backup.",
    );
  }
  const journal = parsed.data;
  assertChangesWritable(root, journal.edits);
  return journal;
}

export function recoverMigration(
  root: string,
  options: { dryRun: boolean; json?: boolean; expectPlan?: string },
) {
  const dir = join(root, transaction);
  const pending = join(dir, "pending");
  if (!existsSync(dir)) return;
  assertChangesWritable(root, [
    { path: transaction + "/pending" },
    { path: transaction + "/committed" },
  ]);
  if (options.dryRun)
    throw new MigrationConflict(
      "A migration is in progress or needs recovery. A dry run cannot restore files.",
    );
  const committed = join(dir, "committed");
  if (existsSync(pending) === existsSync(committed)) {
    throw new MigrationConflict(
      "The migration directory is busy or incomplete. Check .ph-index-migration before retrying.",
    );
  }
  const journal = readJournal(root, existsSync(pending) ? pending : committed);
  try {
    process.kill(journal.pid, 0);
    throw new MigrationConflict("Another migration is running.");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
  if (
    (options.json || options.expectPlan !== undefined) &&
    options.expectPlan !== journal.planDigest
  ) {
    throw new MigrationConflict(
      "Use the interrupted migration's --expect-plan digest to recover it.",
    );
  }
  if (existsSync(pending)) rollback(root, journal);
  rmSync(dir, { recursive: true });
}

export function commitMigration(
  root: string,
  files: Files,
  changes: readonly SubgraphMigrationFile[],
  planDigest: string,
) {
  assertChangesWritable(root, changes);
  const directories = new Set<string>();
  const edits = changes.map((change) => {
    const stat = lstatSync(join(root, change.path), { throwIfNoEntry: false });
    for (
      let dir = dirname(change.path);
      dir !== "." && !existsSync(join(root, dir));
      dir = dirname(dir)
    )
      directories.add(dir.replaceAll("\\", "/"));
    return { ...change, mode: stat ? stat.mode & 0o777 : 0o644 };
  });
  const journal = journalSchema.parse({
    formatVersion: 1,
    pid: process.pid,
    planDigest,
    edits,
    directories: [...directories].sort(),
  });
  const dir = join(root, transaction);
  const pending = join(dir, "pending");
  try {
    mkdirSync(dir, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new MigrationConflict("Another migration is running.");
  }
  let needsRollback = false;
  let written = 0;
  try {
    check(
      inputsDigest(readPackage(root)) === inputsDigest(files),
      "The package",
    );
    writeFileSync(pending, JSON.stringify(journal), {
      flag: "wx",
      flush: true,
      mode: 0o600,
    });
    needsRollback = true;
    for (const path of journal.directories) mkdirSync(join(root, path));
    for (const [index, edit] of edits.entries()) {
      install(root, edit, index);
      written++;
    }
    check(
      inputsDigest(readPackage(root)) ===
        inputsDigest(applyToFiles(files, edits)),
      "The package",
    );
    renameSync(pending, join(dir, "committed"));
    needsRollback = false;
  } catch (error) {
    if (needsRollback) rollback(root, journal, written);
    rmSync(dir, { recursive: true });
    throw error;
  }
  rmSync(dir, { recursive: true });
}
