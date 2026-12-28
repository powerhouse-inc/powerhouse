import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { docsPageIds } from "../summary.ts";
import { models } from "../subscriptions/agent.ts";
import {
  breakdown,
  changedPairs,
  combine,
  effort,
  inputCoverage,
  observations,
  totals,
} from "../subscriptions/observations.ts";
import { pinInputs } from "../subscriptions/protocol.ts";
import { equivalentIndexes } from "../subscriptions/replay.ts";
import {
  attempts,
  catalog,
  expected,
  firstValid,
  pairs,
} from "../subscriptions/results.ts";

test("recognizes docs directories saved in shell variables without running shell code", () => {
  const guide = "node_modules/@powerhousedao/ph-cli/dist/docs";
  assert.deepEqual(
    docsPageIds(
      `D=${guide}; cat "$D/README.md"; cd "\${D}/02-document-models"; cat 04-add-operations.md`,
    ),
    ["README", "document-models/add-operations"],
  );
  assert.deepEqual(
    docsPageIds(
      `D='${guide}/07-processors'; ls "$D"; cat $D/03*.md; D=src; cat $D/README.md`,
    ),
    ["processors/relational-processors"],
  );
  assert.deepEqual(docsPageIds(`D=${guide}; cat '$D/README.md'`), []);
  assert.deepEqual(docsPageIds("$D/README.md"), []);
});

const tasks = catalog();
const main = tasks.find((task) => task.name === "operation-error");
const docHash = "bundle";
const cell = { task: main.name, actor: "haiku", condition: "docs" };
const valid = {
  ...cell,
  attempt: 1,
  reward: 0,
  error: null,
  reason: "the hidden grader test failed",
  runtime: main.release,
  memoryMiB: 5120,
  docsHash: docHash,
  taskHash: main.hash,
  model: models.haiku,
};

test("a shell glob is resolved against the recorded bundle, even if page numbers changed", (t) => {
  const out = mkdtempSync(join(tmpdir(), "academy-pages-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const trial = join(out, "trials", main.name, "docs", "haiku", "1");
  const pages = join(out, "build", docHash, "docs", "93-document-models");
  mkdirSync(trial, { recursive: true });
  mkdirSync(pages, { recursive: true });
  writeFileSync(join(pages, "91-operation-errors.md"), "Recorded page");
  writeFileSync(join(trial, "result.json"), JSON.stringify(valid));
  writeFileSync(
    join(trial, "tools.jsonl"),
    JSON.stringify({
      server: "project",
      tool: "shell",
      ok: true,
      command: "cat dist/docs/93-document-models/91-*.md",
    }) + "\n",
  );
  const row = observations(out, docHash).find((r) => r.task.name === main.name);
  const docs = row.trials.find(
    (c) => c.condition === "docs" && c.actor === "haiku",
  );
  assert.deepEqual(docs.relevantPages, [main.primary]);
});

test("effort uses the same successful tasks for both arms of each client", () => {
  const row = (docs, stripped, reward = 1, included = true) => ({
    included,
    trials: [
      {
        ...valid,
        condition: "no-docs",
        agentSeconds: stripped,
        calls: 7,
        reward,
      },
      { ...valid, condition: "docs", agentSeconds: docs, calls: 5, reward: 1 },
    ],
  });
  const rows = [
    row(300, 200),
    row(80, 95),
    row(1, 1, 0),
    row(1, 1, 1, false),
    row(1, null),
  ];
  assert.deepEqual(effort(rows, "haiku"), {
    model: "haiku",
    tasks: 2,
    docsSeconds: 190,
    strippedSeconds: 147.5,
    docsCalls: 5,
    strippedCalls: 7,
  });
  assert.equal(effort([...rows, row(220, 110)], "haiku").docsSeconds, 220);
  assert.equal(effort(rows, "luna").docsSeconds, null);
});

test("a resumed comparison rejects added, removed and edited shared inputs", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "academy-pin-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const inputs = { agent: "a", verifier: "b" };
  const original = pinInputs(dir, inputs);
  for (const next of [
    { agent: "a" },
    { ...inputs, host: "h" },
    { ...inputs, verifier: "c" },
  ])
    assert.throws(() => pinInputs(dir, next), /Shared inputs changed/);
  assert.equal(pinInputs(dir, inputs), original);
});

test("a patch cannot establish that the mileage package was installed", () => {
  const result = spawnSync(
    process.execPath,
    [
      join(import.meta.dirname, "../compare.ts"),
      "--tasks",
      "install-mileage-package",
      "--models",
      "luna",
      "--condition",
      "docs",
      "--regrade",
      "1",
      "--out",
      "test-install-replay",
    ],
    { encoding: "utf8" },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /cannot restore installed dependencies/);
});

test("a replay can tolerate new build attestations but never a changed project image", () => {
  const id = (value) => "sha256:" + value.repeat(64);
  const build = (index, layer, config) =>
    [
      "#9 exporting manifest " + id(layer) + " done",
      "#9 exporting config " + id(config) + " done",
      "#9 exporting manifest list " + id(index) + " done",
      "",
    ].join("\n");
  const original = build("a", "1", "2");
  const cached = original + build("b", "1", "2");
  assert.deepEqual(equivalentIndexes(cached, id("a")), [id("b")]);
  assert.deepEqual(equivalentIndexes(cached, id("c")), []);
  assert.deepEqual(
    equivalentIndexes(original + build("b", "3", "2"), id("a")),
    [],
  );
  assert.deepEqual(
    equivalentIndexes(original + build("b", "1", "3"), id("a")),
    [],
  );
  // BuildKit appends a new block when the same task is built again.
  const start = '#0 building with "local" instance using docker driver\n';
  const mixed = [
    build("d", "3", "4"),
    original,
    build("c", "1", "3"),
    build("b", "1", "2"),
  ]
    .map((log) => start + log)
    .join("");
  assert.deepEqual(equivalentIndexes(mixed, id("a")), [id("b")]);
  assert.deepEqual(equivalentIndexes(mixed, id("d")), []);
  assert.deepEqual(
    equivalentIndexes(mixed + start + build("a", "4", "4"), id("a")),
    [],
  );
  assert.deepEqual(
    equivalentIndexes(mixed + start + build("b", "4", "4"), id("a")),
    [],
  );
});

test("every task has a unique goal identifier and a deliberate negative", () => {
  assert.equal(new Set(tasks.map((task) => task.id)).size, tasks.length);
  for (const task of tasks) {
    assert.ok(task.controls.length >= 3);
    assert.ok(!task.primary || task.pages.includes(task.primary));
  }
  assert.equal(tasks.find((task) => task.id === "D02").scope, "cli");
  assert.equal(tasks.find((task) => task.id === "E01").scope, "studio");
  assert.equal(
    tasks.find((task) => task.id === "E01").release,
    "6.4.0-next.18",
  );
});

test("first valid wins even when it is a failure, with unrelated builds and models excluded", () => {
  const mismatch = [
    { ...valid, docsHash: "other" },
    { ...valid, taskHash: "older" },
    { ...valid, runtime: "other" },
    { ...valid, model: models.sonnet },
    { ...valid, error: "client timed out", reward: null },
  ];
  assert.equal(firstValid(mismatch, main.hash, docHash), undefined);
  assert.equal(
    firstValid(
      [...mismatch, { ...valid, attempt: 3, reward: 1 }, valid],
      main.hash,
      docHash,
    ).reward,
    0,
  );
});

test("a compilation error cannot establish that a planted mistake was caught", () => {
  const broken = { ...valid, model: null, actor: "broken-year-input-float" };
  assert.equal(expected(broken), true);
  assert.equal(expected({ ...broken, reason: "pnpm run tsc failed" }), false);
  assert.equal(expected({ ...broken, actor: "starter", reward: 1 }), false);
  assert.equal(expected({ ...broken, actor: "oracle", reward: 0 }), false);
  assert.equal(expected({ ...broken, actor: "oracle", reward: 1 }), true);
});

test("paired results exclude incomplete pairs and keep both directions", () => {
  assert.deepEqual(
    pairs([
      { docs: 0, stripped: null },
      { docs: null, stripped: 0 },
      { docs: 0, stripped: 0 },
      { docs: 1, stripped: 0 },
      { docs: 1, stripped: 0 },
      { docs: 0, stripped: 1 },
      { docs: 1, stripped: 1 },
    ]),
    {
      total: 5,
      docs: 3,
      stripped: 2,
      both: 1,
      withOnly: 2,
      withoutOnly: 1,
      neither: 1,
      differencePP: 20,
    },
  );
  assert.equal(pairs([]).differencePP, null);
});

test("the paired review list keeps both directions and uses only docs-side references", () => {
  const trial = (actor, condition, reward, relevantPages = []) => ({
    actor,
    condition,
    reward,
    relevantPages,
    directory: actor + "/" + condition,
    failures: reward === 0 ? ["keep the other books"] : [],
  });
  const row = {
    task: main,
    included: true,
    trials: [
      trial("haiku", "docs", 1, [main.primary]),
      trial("sonnet", "no-docs", 1, [main.primary]),
      trial("luna", "docs", 1),
      trial("sonnet", "docs", 0),
      trial("haiku", "no-docs", 0),
      trial("luna", "no-docs", 1),
    ],
  };
  const review = changedPairs([row, { ...row, included: false }]);
  assert.deepEqual(
    review.map(({ model, passed, failed, docs }) => [
      model,
      passed.condition,
      failed.directory,
      failed.failures,
      docs.relevantPages,
    ]),
    [
      [
        "haiku",
        "docs",
        "haiku/no-docs",
        ["keep the other books"],
        [main.primary],
      ],
      ["sonnet", "no-docs", "sonnet/docs", ["keep the other books"], []],
    ],
  );
  assert.deepEqual(
    changedPairs([
      {
        ...row,
        trials: [trial("luna", "docs", null), trial("luna", "no-docs", 1)],
      },
    ]),
    [],
  );
});

test("separate studies must cover disjoint tasks, even if one trial is missing", (t) => {
  const root = mkdtempSync(join(tmpdir(), "academy-studies-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const out = join(root, "main");
  const partner = join(root, "partner");
  function add(dir, condition) {
    const folder = join(dir, "trials", main.name, condition, "haiku", "1");
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "result.json"),
      JSON.stringify({ ...valid, condition }),
    );
    writeFileSync(join(folder, "changes.patch"), "");
    writeFileSync(
      join(folder, "tools.jsonl"),
      JSON.stringify({
        server: "project",
        tool: "shell",
        command: " ",
        ok: true,
      }) + "\n",
    );
  }
  add(partner, "docs");
  const rows = combine(out, docHash, [partner]);
  const entry = rows.find((row) => row.task.name === main.name).trials[0];
  assert.equal(entry.reward, 0);
  assert.equal(
    entry.directory,
    join("..", "partner", "trials", main.name, "docs", "haiku", "1"),
  );
  assert.deepEqual(totals(rows).clients[0], {
    actor: "haiku",
    graded: 1,
    emptyCommands: 1,
    failedWithoutPatch: 1,
    both: 1,
  });
  add(out, "no-docs");
  assert.throws(() => combine(out, docHash, [partner]), /same task/);
});

test("only the common, calibrated task set enters the headline score", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "academy-out-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  function save(task, actor, condition, reward, attempt = 1, settings = {}) {
    const path = join(
      dir,
      "trials",
      task.name,
      condition,
      actor,
      String(attempt),
    );
    mkdirSync(path, { recursive: true });
    writeFileSync(
      join(path, "result.json"),
      JSON.stringify({
        ...valid,
        task: task.name,
        runtime: task.release,
        actor,
        condition,
        reward,
        attempt,
        taskHash: task.hash,
        model: models[actor] ?? null,
        error: reward === null ? "usage limit" : null,
        sharedHash: "initial",
        ...settings,
      }),
    );
  }
  for (const task of [
    main,
    tasks.find((t) => t.id === "D02"),
    tasks.find((t) => t.id === "E01"),
  ]) {
    for (const model of Object.keys(models)) {
      for (const arm of ["docs", "no-docs"])
        save(
          task,
          model,
          arm,
          model === "luna" && arm === "no-docs" && task === main ? null : 1,
        );
    }
    if (task !== main)
      for (const control of task.controls)
        save(task, control, "docs", control === "oracle" ? 1 : 0);
  }
  const stats = () => totals(observations(dir, docHash));
  assert.equal(stats().matched, 0);
  save(main, "luna", "no-docs", 0, 2);
  assert.equal(stats().matched, 0);
  for (const control of main.controls)
    save(main, control, "docs", control === "oracle" ? 1 : 0);
  for (const condition of ["docs", "no-docs"]) {
    writeFileSync(
      join(dir, "trials", main.name, condition, "haiku", "1", "tools.jsonl"),
      JSON.stringify({
        server: "project",
        tool: "read_file",
        path: "dist/docs/02-document-models/operation-errors.md",
        ok: true,
      }) + "\n",
    );
  }
  const result = stats();
  assert.equal(inputCoverage(observations(dir, docHash)), null);
  assert.equal(result.matched, 1);
  assert.deepEqual(result.references[0], {
    actor: "haiku",
    primary: 1,
    supportingOnly: 0,
    absent: 0,
    failedWithReference: 0,
    failedWithoutReference: 0,
  });
  assert.equal(result.references[1].absent, 1);
  assert.equal(result.excludedAttempts, 1);
  assert.deepEqual(result.profiles, [{ memoryMiB: 5120, tasks: 1 }]);
  for (const by of ["section", "tier"]) {
    const groups = breakdown(observations(dir, docHash), by);
    assert.equal(
      groups.reduce((n, group) => n + group.tasks, 0),
      tasks.filter((task) => task.scope === "docs-next").length,
    );
    assert.equal(
      groups.reduce((n, group) => n + group.matched, 0),
      1,
    );
    assert.deepEqual(
      groups.find((group) => group.matched).scores,
      result.scores,
    );
  }
  assert.deepEqual(
    result.scores.map((s) => s.withOnly),
    [0, 0, 1],
  );
  for (const settings of [
    { memoryMiB: 3500 },
    { memoryMiB: null },
    { sharedHash: "changed" },
    { sharedHash: null },
    { runtime: "stale" },
    { model: models.haiku },
  ]) {
    save(main, "luna", "no-docs", 0, 2, settings);
    assert.equal(stats().matched, 0);
  }
  save(main, "luna", "no-docs", 0, 2);
  assert.equal(stats().matched, 1);
  // Early launches recorded resources separately, before per-trial hashes.
  save(main, "luna", "no-docs", 0, 2, { sharedHash: null });
  save(main, "luna", "docs", 1, 1, { sharedHash: null });
  assert.equal(stats().matched, 0);
  for (const [condition, attempt] of [
    ["docs", "1"],
    ["no-docs", "2"],
  ]) {
    const folder = join(dir, "trials", main.name, condition, "luna", attempt);
    writeFileSync(
      join(folder, "context.json"),
      JSON.stringify({ memoryMiB: 5120, runtime: main.release }),
    );
  }
  assert.equal(stats().matched, 1);
  const early = inputCoverage(observations(dir, docHash));
  assert.match(early.note, /2 trials used earlier launch records/);
  assert.deepEqual(
    early.scores.map((s) => s.total),
    [0, 0, 0],
  );
  save(main, "luna", "docs", 1);
  assert.equal(stats().matched, 0);
  // The verifier has a hash, but the original submission predates it.
  save(main, "luna", "docs", null, 1, { sharedHash: null });
  save(main, "luna", "docs", 1, 2, { regradedFrom: 1 });
  save(main, "luna", "no-docs", null, 2, { sharedHash: null });
  save(main, "luna", "no-docs", 0, 3, { regradedFrom: 2 });
  const replayed = observations(dir, docHash);
  const subject = replayed.find((r) => r.task.name === main.name);
  assert.equal(subject.included, true);
  assert.deepEqual(
    subject.trials
      .filter((r) => r.actor === "luna")
      .map((r) => [
        r.launchAttempt,
        r.launchHash,
        r.sharedHash,
        r.resourceSource,
      ]),
    [
      [1, null, "initial", "launch record"],
      [2, null, "initial", "launch record"],
    ],
  );
  assert.equal(inputCoverage(replayed).note, early.note);
  save(main, "luna", "docs", 1, 2, { regradedFrom: 2 });
  assert.throws(() => observations(dir, docHash), /Invalid replay source/);
  const path = join(dir, "trials", cell.task, cell.condition, cell.actor, "2");
  mkdirSync(path);
  assert.equal(attempts(dir, cell).next, 3);
});
