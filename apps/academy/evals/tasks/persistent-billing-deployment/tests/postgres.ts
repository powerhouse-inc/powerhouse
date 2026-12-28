import { execFileSync } from "node:child_process";
import { chownSync } from "node:fs";
import { join } from "node:path";
import {
  freePort,
  startProcess,
  temporaryDir,
} from "./grader-kit/host-fixture-process.js";

export async function startPostgres() {
  const bin = "/usr/lib/postgresql/15/bin";
  const dir = temporaryDir();
  const owner =
    process.getuid!() === 0
      ? {
          uid: Number(execFileSync("id", ["-u", "postgres"])),
          gid: Number(execFileSync("id", ["-g", "postgres"])),
        }
      : undefined;
  if (owner) chownSync(dir, owner.uid, owner.gid);
  const data = join(dir, "data");
  execFileSync(
    join(bin, "initdb"),
    [
      "-D",
      data,
      "-U",
      "depot",
      "-A",
      "trust",
      "--no-locale",
      "--encoding=UTF8",
      "--no-sync",
    ],
    { cwd: dir, ...owner, stdio: "pipe" },
  );

  const port = await freePort();
  const server = startProcess(
    join(bin, "postgres"),
    ["-D", data, "-h", "127.0.0.1", "-p", String(port), "-k", dir],
    { cwd: dir, ...owner },
  );
  const uri = (db: string) => "postgres://depot@127.0.0.1:" + port + "/" + db;
  const sql = (db: string, query: string) =>
    execFileSync(
      join(bin, "psql"),
      ["-XqAt", "-v", "ON_ERROR_STOP=1", "-d", uri(db), "-c", query],
      { encoding: "utf8", stdio: "pipe", timeout: 10_000 },
    ).trim();
  try {
    await server.until(
      "local Postgres",
      () => {
        try {
          return sql("postgres", "SELECT 1") === "1";
        } catch {
          return false;
        }
      },
      30_000,
    );
    sql("postgres", "CREATE DATABASE history");
    sql("postgres", "CREATE DATABASE reports");
    return { uri, sql, stop: () => server.stop() };
  } catch (error) {
    await server.stop();
    throw error;
  }
}
