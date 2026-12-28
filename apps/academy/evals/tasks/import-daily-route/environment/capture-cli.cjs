// Record completed invocations of the installed CLI, including ph-cmd and
// pnpm dispatching to ph-cli. Never log command input or credentials.
const fs = require("node:fs");
if (
  fs.existsSync("/tmp/fixture-ready") &&
  /\/ph-cli\/dist\/cli\.mjs$/.test(process.argv[1] ?? "") &&
  process.argv[2] === "mutate"
) {
  const args = process.argv.slice(3);
  process.on("exit", (code) => {
    if (code !== 0) return;
    fs.appendFileSync(
      "/tmp/cli-events.jsonl",
      JSON.stringify({
        create: args.includes("--create"),
        batch: args.includes("--actions"),
        target: args.includes("--create")
          ? null
          : args.find((arg) => /^[\w-]{30,}$/.test(arg)),
      }) + "\n",
    );
  });
}
