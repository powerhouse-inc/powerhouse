// Run after preparing add-operation. Uses the actual project tool server and
// disposable containers, without either subscription client.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import assert from "node:assert/strict";

function docker(...args) {
  return execFileSync("docker", args, { encoding: "utf8" }).trim();
}

for (const arm of ["docs", "no-docs"]) {
  test(`offline project tools in the ${arm} image`, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "academy-project-tools-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const id = docker(
      "run",
      "--detach",
      "--init",
      "--network",
      "none",
      "--cpus",
      "2",
      "--memory",
      "1g",
      "-e",
      "CI=true",
      "-e",
      "npm_config_offline=true",
      "ph-evals-trial:reading-list-" + arm,
      "sleep",
      "infinity",
    );
    t.after(() => docker("rm", "-f", id));
    const proc = spawn(
      process.execPath,
      [
        join(import.meta.dirname, "../subscriptions/workspace.ts"),
        id,
        join(dir, "tools.jsonl"),
        "project",
      ],
      { stdio: ["pipe", "pipe", "inherit"] },
    );
    t.after(() => proc.stdin.end());
    const lines = createInterface({ input: proc.stdout })[
      Symbol.asyncIterator
    ]();
    let serial = 0;
    async function request(method, params) {
      proc.stdin.write(
        JSON.stringify({ jsonrpc: "2.0", id: ++serial, method, params }) + "\n",
      );
      const response = JSON.parse((await lines.next()).value);
      assert.equal(response.id, serial);
      assert.ifError(response.error);
      return response.result;
    }
    await request("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "academy-test", version: "1" },
    });
    async function call(name, args, expectError = false) {
      const result = await request("tools/call", { name, arguments: args });
      assert.equal(result.isError, expectError, result.content[0].text);
      return result.content[0].text;
    }
    const shell = (command, error) => call("shell", { command }, error);
    const guide =
      "test -f node_modules/@powerhousedao/ph-cli/dist/docs/README.md";
    await shell(guide, arm === "no-docs");
    await shell("exit 7", true);
    await shell("");
    const path = "src/sample.txt";
    await call("write_file", { path, content: "one\ntwo\n" });
    await call("replace_text", { path, old_text: "one", new_text: "$&" });
    assert.equal(await call("read_file", { path }), "exit 0\n$&\ntwo\n");

    // A developer testing in a copy often reuses the installed packages.
    // pnpm must leave the original project's node_modules and guides intact.
    const output = await shell(`set -e
      target=$(mktemp -d)
      cp package.json pnpm-lock.yaml pnpm-workspace.yaml "$target/"
      ln -s "$PWD/node_modules" "$target/node_modules"
      cd "$target"
      timeout 20 pnpm exec node --version`);
    assert.match(output, /v\d+\.\d+\.\d+/);
    await shell("test -x node_modules/.bin/ph-cli");
    await shell(guide, arm === "no-docs");
  });
}
