import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * Files that hold a secret of the user (a key, a credential, a control
 * channel's token): theirs alone. Elsewhere that is the file mode. On Windows
 * a file takes the access rules of its folder, and a project folder outside
 * the user's profile commonly lets every signed-in user read it, so the
 * file's list is replaced with one entry for the user (`icacls`, the
 * system's own tool).
 */

const system32 = (exe: string) =>
  path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", exe);

const run = (exe: string, args: string[]) =>
  execFileSync(system32(exe), args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 10_000,
    stdio: ["ignore", "pipe", "ignore"],
  });

let user: { name: string; sid: string } | undefined;
/** The account this process runs as (Windows): its name and SID. */
function currentUser() {
  if (user === undefined) {
    const found = /^"(.+)","(S-[\d-]+)"\s*$/.exec(
      run("whoami.exe", ["/user", "/fo", "csv", "/nh"]).trim(),
    );
    if (!found) throw new Error("whoami named no SID.");
    user = { name: found[1], sid: found[2] };
  }
  return user;
}
const userSid = () => currentUser().sid;
const userName = () => currentUser().name;

/**
 * Windows: gives `target` one entry, the user's, and nothing it inherits;
 * `inherit` makes the entry pass to what is created in a folder.
 */
function restrictToUser(target: string, inherit: boolean): boolean {
  try {
    run("icacls.exe", [
      target,
      "/inheritance:r",
      "/grant:r",
      `*${userSid()}:${inherit ? "(OI)(CI)F" : "F"}`,
    ]);
    // A new file can also hold explicit entries, from the creating process's
    // default access list (SYSTEM and Administrators on an elevated runner).
    const user = userName().toLowerCase();
    const others = fileAccessList(target)
      .map((entry) => /^(.+?):\(/.exec(entry)?.[1])
      .filter(
        (name): name is string =>
          name !== undefined && name.toLowerCase() !== user,
      );
    if (others.length > 0) run("icacls.exe", [target, "/remove:g", ...others]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Makes an existing file the user's alone. Returns false when that could
 * not be done (Windows without its tools, a file system without modes): the
 * file keeps the access its folder gives.
 */
export function restrictFileToOwner(file: string): boolean {
  if (process.platform !== "win32") {
    try {
      fs.chmodSync(file, 0o600);
      return true;
    } catch {
      // A file system without modes (exFAT, a network share).
      return false;
    }
  }
  return restrictToUser(file, false);
}

/** The secret was not written: its file could not be made the user's alone. */
export class NotOwnerOnlyError extends Error {
  constructor(readonly file: string) {
    super(
      `Could not limit ${file} to your user, so nothing was written there.`,
    );
    this.name = "NotOwnerOnlyError";
  }
}

export type OwnerOnlyOptions = {
  /**
   * Write the text only once the empty file is the user's alone; else
   * remove it, write nothing and throw {@link NotOwnerOnlyError}. For a
   * secret that must not reach a medium that cannot be restricted.
   */
  onlyIfRestricted?: boolean;
};

/**
 * Creates `file` (it must not exist: a link planted in its place makes this
 * throw instead of writing through it), restricts it while it is empty, then
 * writes `text` through the handle that created it. A file it created and
 * could not finish is removed.
 */
function createRestricted(
  file: string,
  text: string,
  o: OwnerOnlyOptions,
): boolean {
  const fd = fs.openSync(file, "wx", 0o600);
  let restricted = false;
  let written = false;
  try {
    restricted = restrictFileToOwner(file);
    // writeFileSync writes until all of it is written; writeSync may not.
    if (restricted || !o.onlyIfRestricted) fs.writeFileSync(fd, text);
    written = true;
  } finally {
    fs.closeSync(fd);
    if (!written) fs.rmSync(file, { force: true });
  }
  if (!restricted && o.onlyIfRestricted) {
    fs.rmSync(file, { force: true });
    throw new NotOwnerOnlyError(file);
  }
  return restricted;
}

/**
 * Windows: a folder beside `file`, `<file>.<pid>.d`, restricted to the user
 * while it is empty, its entry inherited by what is created in it. A draft
 * made there is the user's from its creation: a file takes its folder's
 * rules, and a handle another user opened on a draft before `icacls` ran on
 * it would keep its access. Undefined when it cannot be made or restricted.
 */
function ownerOnlyFolder(file: string): string | undefined {
  const folder = `${file}.${process.pid}.d`;
  try {
    // One a crashed run of this pid left.
    fs.rmSync(folder, { recursive: true, force: true });
    fs.mkdirSync(folder);
  } catch {
    return undefined;
  }
  if (restrictToUser(folder, true)) return folder;
  fs.rmSync(folder, { recursive: true, force: true });
  return undefined;
}

/**
 * A draft of `file` that is the user's alone before it holds `text`: in an
 * {@link ownerOnlyFolder} on Windows, else (or when that folder cannot be
 * made) beside `file`. `dispose` removes whatever is left of it.
 */
function ownerOnlyDraft(file: string, text: string, o: OwnerOnlyOptions) {
  const folder =
    process.platform === "win32" ? ownerOnlyFolder(file) : undefined;
  // Named apart from what listings of `file`'s folder read (`*.json`).
  const draft = folder
    ? path.join(folder, "draft")
    : `${file}.${process.pid}.tmp`;
  const dispose = () =>
    fs.rmSync(folder ?? draft, { recursive: true, force: true });
  // A draft a crashed run of this pid left; created afresh below.
  if (!folder) fs.rmSync(draft, { force: true });
  try {
    return { draft, restricted: createRestricted(draft, text, o), dispose };
  } catch (error) {
    dispose();
    if (error instanceof NotOwnerOnlyError) throw new NotOwnerOnlyError(file);
    throw error;
  }
}

/**
 * Writes `text` to `file` through a draft that is the user's alone before it
 * holds the text, so `file` is never seen empty or open to others. Returns
 * what {@link restrictFileToOwner} did. Nothing of the draft is left, whatever
 * fails.
 */
export function writeOwnerOnlyFile(
  file: string,
  text: string,
  o: OwnerOnlyOptions = {},
): boolean {
  const { draft, restricted, dispose } = ownerOnlyDraft(file, text, o);
  try {
    try {
      fs.renameSync(draft, file);
    } catch {
      // A reader holds the old one open (Windows).
      fs.rmSync(file, { force: true });
      fs.renameSync(draft, file);
    }
  } finally {
    dispose();
  }
  return restricted;
}

/**
 * Writes `file` as {@link writeOwnerOnlyFile} does, but only when there is
 * none: of two processes that race, one creates it and the other gets
 * `created: false` and reads the winner's. With `onlyIfRestricted`, a file
 * that cannot be made the user's alone is never given the text
 * ({@link NotOwnerOnlyError}).
 */
export function createOwnerOnlyFile(
  file: string,
  text: string,
  o: OwnerOnlyOptions = {},
): { created: boolean; restricted: boolean } {
  const { draft, restricted, dispose } = ownerOnlyDraft(file, text, o);
  try {
    fs.linkSync(draft, file);
    return { created: true, restricted };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      return { created: false, restricted };
    }
    // A file system without hard links.
    try {
      return { created: true, restricted: createRestricted(file, text, o) };
    } catch (opening) {
      if ((opening as NodeJS.ErrnoException).code === "EEXIST") {
        return { created: false, restricted };
      }
      throw opening;
    }
  } finally {
    dispose();
  }
}

const warned = new Set<string>();
/** Says once per file that it could not be made the user's alone. */
export function warnNotOwnerOnly(file: string): void {
  if (warned.has(file)) return;
  warned.add(file);
  console.warn(
    `Could not limit ${file} to your user: other users of this computer may be able to read it.`,
  );
}

/** Who may open `file`, as `icacls` lists it: one `account:(rights)` per
 * entry (Windows). */
export function fileAccessList(file: string): string[] {
  const out = run("icacls.exe", [file]);
  const lines = out.split(/\r?\n/).filter((line) => line.trim() !== "");
  // The first entry follows the path on its line; the last line is a count.
  return lines
    .slice(0, -1)
    .map((line, index) => (index === 0 ? line.slice(file.length) : line).trim())
    .filter((entry) => entry !== "");
}
