import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";

type Options = {
  input?: string;
  log?: string;
  timeout?: number;
  allowFailure?: boolean;
};
export async function docker(args: string[], options: Options = {}) {
  const child = spawn("docker", args, {
    timeout: (options.timeout ?? 90) * 1000,
  });
  child.stdin.on("error", () => {});
  child.stdin.end(options.input);
  let output = "",
    err = "";
  for (const stream of [child.stdout, child.stderr])
    stream.setEncoding("utf8").on("data", (chunk: string) => {
      if (options.log) appendFileSync(options.log, chunk);
      if (stream === child.stdout) output = (output + chunk).slice(-256000);
      else err = (err + chunk).slice(-4000);
    });
  const code = await new Promise<number | null>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  if (child.killed && !options.allowFailure)
    throw new Error("Docker " + args[0] + " timed out");
  if (code !== 0 && !options.allowFailure)
    throw new Error(
      `docker ${args[0]} exit ${code}: ${(err || output).slice(-1400)}`,
    );
  return output.trim();
}
