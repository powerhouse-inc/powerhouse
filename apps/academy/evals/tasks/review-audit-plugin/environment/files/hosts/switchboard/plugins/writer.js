import { appendFile, mkdir, open, unlink } from "node:fs/promises";
import { join } from "node:path";

const dir = process.env.AUDIT_DIR ?? ".ph/audit";
const lock = join(dir, "writer.lock");
const journal = join(dir, "events");

/** @type {import("node:fs/promises").FileHandle | undefined} */
let handle;

export const writer = {
  async open() {
    await mkdir(dir, { recursive: true });
    handle = await open(lock, "wx");
    await appendFile(journal, "open\n");
  },
  async close() {
    if (!handle) throw Error("The audit writer is not open");
    await handle.close();
    handle = undefined;
    await unlink(lock);
    await appendFile(journal, "close\n");
  },
};
