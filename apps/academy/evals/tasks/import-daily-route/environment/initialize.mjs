import { execFileSync, spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
const cli = "node_modules/.bin/ph-cli";
const host = spawn(
  cli,
  ["run", "switchboard", "dev", "--port", "7478", "--strictPort"],
  {
    detached: true,
    stdio: "ignore",
  },
);
host.unref();
const url = "http://localhost:7478";
const end = Date.now() + 180000;
while (
  !(await fetch(url + "/ready").then(
    (res) => res.ok,
    () => false,
  ))
) {
  if (host.exitCode !== null || Date.now() > end)
    throw new Error("Local Switchboard did not start");
  await delay(500);
}
// The first write creates a project-local pseudonym. Keep only the public
// address and the pre-existing document ID for the hidden assertions.
const created = JSON.parse(
  execFileSync(
    cli,
    [
      "mutate",
      "--create",
      "dispatch/route",
      "--parent",
      "east",
      "--name",
      "Tuesday PM",
      "--url",
      url + "/graphql",
      "--json",
    ],
    { encoding: "utf8" },
  ),
);
writeFileSync(
  "/opt/ph-evals/dispatcher.json",
  JSON.stringify({
    east: created.documentId,
    address: created.signer.address,
  }),
);
