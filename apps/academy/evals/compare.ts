// Run the same tasks and verifier as Harbor through locally subscribed CLIs.
// Node >=24. Use --controls first. No API keys or host mounts enter a trial.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  checkSubscription,
  models,
  type Model,
} from "./subscriptions/agent.ts";
import {
  Images,
  suite,
  digest,
  base,
  runtime,
} from "./subscriptions/images.ts";
import {
  attempts,
  compatible,
  controls,
  expected,
  firstValid,
} from "./subscriptions/results.ts";
import { pinInputs } from "./subscriptions/protocol.ts";
import { replayImage } from "./subscriptions/replay.ts";
import { docker } from "./subscriptions/process.ts";
import { trial, type Run } from "./subscriptions/trial.ts";

const { values } = parseArgs({
  options: {
    tasks: { type: "string" },
    models: { type: "string" },
    controls: { type: "boolean" },
    condition: { type: "string" },
    prepare: { type: "boolean" },
    out: { type: "string", default: "subscriptions" },
    regrade: { type: "string" },
    jobs: { type: "string" },
    help: { type: "boolean" },
  },
});
if (values.help) {
  console.log(`node evals/compare.ts [--tasks name,name] [--out run-name] [--jobs N]
  --prepare                     Build task images only
  --regrade N                   Recheck a source patch after verifier failure, without a model call
  --controls                    Run reference, starter and each wrong implementation
  --models haiku,sonnet,luna    Run selected subscription clients (default all three)
  --condition docs|no-docs      Default both for agents, docs for controls
Use the same --out to resume. A completed observation is never overwritten.`);
  process.exit(0);
}
if (!/^[a-zA-Z0-9][\w-]*$/.test(values.out))
  throw new Error("Invalid run name");
if (values.controls && values.prepare)
  throw new Error("Choose --controls or --prepare");
if (values.controls && values.models)
  throw new Error("Run controls separately from model trials");
const tasks = readdirSync(join(suite, "tasks"), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();
const names = values.tasks?.split(",") ?? tasks;
const agents = (values.models?.split(",") ?? Object.keys(models)) as Model[];
if (
  new Set(names).size !== names.length ||
  new Set(agents).size !== agents.length
)
  throw new Error("Duplicate task or model");
for (const name of names)
  if (!tasks.includes(name)) throw new Error("Unknown task " + name);
for (const model of agents)
  if (!Object.hasOwn(models, model)) throw new Error("Unknown model " + model);
if (
  values.regrade !== undefined &&
  (!/^[1-9]\d*$/.test(values.regrade) ||
    names.length !== 1 ||
    agents.length !== 1 ||
    !values.condition ||
    values.controls ||
    values.prepare)
)
  throw new Error("--regrade N requires one task, one model and one condition");
// The installed module itself is the deliverable. Reinstalling it from a
// submitted lockfile would give credit for work the client may have skipped.
if (values.regrade && names[0] === "install-mileage-package")
  throw new Error(
    "A source patch cannot restore installed dependencies for the mileage task. Run it in a fresh project.",
  );
if (values.condition && !["docs", "no-docs"].includes(values.condition))
  throw new Error("Invalid condition");
const jobs = Number(
  values.jobs ?? (values.controls || values.prepare ? 1 : agents.length),
);
if (!Number.isInteger(jobs) || jobs < 1)
  throw new Error("Expected a positive job count");
const images = new Images(join(suite, ".runs", values.out));
const sharedHash = pinInputs(images.out);
for (const release of new Set(names.map(runtime)))
  await docker(["image", "inspect", base(release), "--format", "{{.Id}}"]);
if (!values.prepare && !values.controls && !values.regrade)
  for (const actor of agents) checkSubscription(actor);
console.log(
  "Docs bundle",
  images.docs.hash,
  "Tasks",
  names.length,
  "Output",
  images.out,
);

function arms(task: string, actor: string): Run["condition"][] {
  if (values.condition) return [values.condition as Run["condition"]];
  if (values.controls) return ["docs"];
  // Counterbalance condition order by task and agent, even after resuming.
  return (tasks.indexOf(task) + Object.keys(models).indexOf(actor)) % 2
    ? ["no-docs", "docs"]
    : ["docs", "no-docs"];
}
function next(run: Omit<Run, "attempt">): Run | undefined {
  const history = attempts(images.out, run);
  const hash = digest(join(suite, "tasks", run.task));
  const prior = firstValid(history.results, hash, images.docs.hash);
  if (prior) {
    if (!expected(prior)) {
      console.warn(
        run.task,
        run.actor,
        "retained an unexpected control outcome from attempt",
        prior.attempt,
      );
      process.exitCode = 1;
    }
    return;
  }
  return { ...run, attempt: history.next };
}
const pending = names.flatMap((task) => {
  const actors = values.controls
    ? controls(task)
    : values.prepare
      ? ["oracle" as const]
      : agents;
  return actors.flatMap((actor) =>
    arms(task, actor).map((condition) => ({ task, actor, condition })),
  );
});
const paused = new Set<string>();
const busy = new Set<string>();
async function worker() {
  while (pending.length) {
    const i = pending.findIndex(
      (r) =>
        !paused.has(r.actor) &&
        (values.controls || values.prepare || !busy.has(r.actor)),
    );
    if (i === -1) return;
    const request = pending.splice(i, 1)[0]!;
    const { actor, task, condition } = request;
    if (values.prepare) {
      console.log(task, condition, await images.trial(task, condition));
      continue;
    }
    const run = next(request);
    if (!run) continue;
    if (!values.controls && task === "finish-studio-editor") {
      const reference = attempts(images.out, {
        task,
        actor: "oracle",
        condition: "docs",
      });
      const oracle = firstValid(
        reference.results,
        digest(join(suite, "tasks", task)),
        images.docs.hash,
      );
      if (!oracle || !expected(oracle)) {
        console.warn(
          "Studio requires a passing reference with the pinned generator. Run --controls first.",
        );
        process.exitCode = 1;
        continue;
      }
    }
    let replay;
    if (values.regrade) {
      const source = attempts(images.out, request).results.find(
        (r) => r.attempt === Number(values.regrade),
      );
      const dir = join(
        images.out,
        "trials",
        task,
        condition,
        actor,
        values.regrade,
      );
      if (
        !source ||
        source.reward !== null ||
        !compatible(
          source,
          digest(join(suite, "tasks", task)),
          images.docs.hash,
        ) ||
        !/^sha256:[a-f0-9]{64}$/.test(source.image) ||
        !Number.isInteger(source.memoryMiB) ||
        !existsSync(join(dir, "changes.patch")) ||
        JSON.parse(readFileSync(join(dir, "agent.json"), "utf8")).error !== null
      )
        throw new Error(
          "Regrading requires a completed agent submission with a matching image, task and docs bundle and no valid grade",
        );
      replay = {
        ...source,
        image: await replayImage(images.out, source.image),
      };
    }
    busy.add(actor);
    const result = await trial(images, run, sharedHash, replay);
    busy.delete(actor);
    console.log(
      new Date().toISOString(),
      task,
      condition,
      actor,
      result.reward ?? "ungraded",
      result.reason || result.error,
      result.seconds + "s",
    );
    if (!expected(result)) process.exitCode = 1;
    if (
      result.error &&
      /(?:usage limit|rate.limit|resets?|quota|credits|billing|limit reached|not logged in|authentication failed)/i.test(
        result.error,
      )
    ) {
      console.warn("Paused", actor, "after subscription or access limit.");
      paused.add(actor);
    }
  }
}
await Promise.all(Array.from({ length: jobs }, worker));
