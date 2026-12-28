import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { digest, suite } from "./images.ts";

// A task digest alone misses shared grading code, project images and the
// prompt. Changing any of these starts a new comparison.
export function sharedInputs() {
  const inputs: Record<string, string> = {};
  for (const name of ["states", "base/grader-kit", "base/ui-harness"])
    inputs[name] = digest(join(suite, name));
  for (const name of [
    "base/Dockerfile",
    "base/test.sh",
    "base/strip-docs.sh",
    "subscriptions/agent.ts",
    "subscriptions/workspace.ts",
    "subscriptions/process.ts",
    "subscriptions/trial.ts",
    "subscriptions/images.ts",
    "subscriptions/protocol.ts",
  ]) {
    inputs[name] = createHash("sha256")
      .update(readFileSync(join(suite, name)))
      .digest("hex");
  }
  return inputs;
}

export function pinInputs(out: string, inputs = sharedInputs()) {
  const file = join(out, "shared-inputs.json");
  if (!existsSync(file)) {
    try {
      writeFileSync(file, JSON.stringify(inputs, null, 2) + "\n", {
        flag: "wx",
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  const baseline: Record<string, string> = JSON.parse(
    readFileSync(file, "utf8"),
  );
  const changed = [
    ...new Set([...Object.keys(inputs), ...Object.keys(baseline)]),
  ].filter((name) => inputs[name] !== baseline[name]);
  if (changed.length)
    throw new Error(
      "Shared inputs changed. Choose a new --out for " + changed.join(", "),
    );
  return createHash("sha256").update(JSON.stringify(inputs)).digest("hex");
}
