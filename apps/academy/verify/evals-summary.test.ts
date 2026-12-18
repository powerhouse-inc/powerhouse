import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  docsPageIds,
  readTrials,
  runsPhGenerate,
  suggestLabel,
  taskStats,
  type Trial,
} from "../evals/summary.ts";

const root = mkdtempSync(join(tmpdir(), "evals-summary-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function write(file: string, text: string) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const STORE =
  "/app/project/node_modules/.pnpm/@powerhousedao+ph-cli@6.3.0/node_modules/@powerhousedao/ph-cli/dist/docs";

/** A Harbor trial directory, as Harbor 0.28 writes it for Claude Code. */
function trial(
  name: string,
  options: {
    reward: number | null;
    reason: string;
    calls?: { function_name: string; arguments: Record<string, string> }[];
    seconds?: number;
    rewardValid?: boolean;
    verifierFiles?: Record<string, string>;
  },
) {
  const dataset = join(root, "dataset", "processor");
  write(
    join(dataset, "task.toml"),
    '[metadata]\ntier = "core"\npages = [\n  "processors/create-a-processor",\n  "processors/test-a-processor",\n]\n',
  );
  const dir = join(root, "job", name);
  write(
    join(dir, "result.json"),
    JSON.stringify({
      task_name: "processor",
      config: { task: { path: dataset } },
      verifier_result:
        options.reward === null
          ? null
          : { rewards: { reward: options.reward } },
      agent_result: { cost_usd: 0.2, n_output_tokens: 1000 },
      exception_info: null,
      reward_valid: options.rewardValid ?? true,
      agent_execution: {
        started_at: "2026-12-18T00:00:00Z",
        finished_at: new Date(
          Date.parse("2026-12-18T00:00:00Z") + (options.seconds ?? 60) * 1000,
        ).toISOString(),
      },
    }),
  );
  write(
    join(dir, "verifier/test-stdout.txt"),
    `...\nreward ${options.reward ?? 0}: ${options.reason}\n`,
  );
  for (const [file, text] of Object.entries(options.verifierFiles ?? {}))
    write(join(dir, "verifier", file), text);
  if (options.calls)
    write(
      join(dir, "agent/trajectory.json"),
      JSON.stringify({
        steps: [
          { source: "user", message: "task" },
          {
            source: "agent",
            message: "",
            tool_calls: options.calls.map((call, i) => ({
              tool_call_id: `c${i}`,
              ...call,
            })),
          },
        ],
      }),
    );
}

trial("processor__a", {
  reward: 1,
  reason: "tsc, the project's tests and the hidden grader test passed",
  seconds: 120,
  calls: [
    {
      function_name: "Read",
      arguments: {
        file_path: `${STORE}/07-processors/02-create-a-processor.md`,
      },
    },
    {
      function_name: "Bash",
      arguments: {
        command: `cat ${STORE}/README.md ${STORE}/07-processors/03-relational-processors.md`,
      },
    },
    {
      function_name: "Bash",
      arguments: { command: "pnpm ph generate processor --name book-counts" },
    },
    {
      function_name: "Bash",
      arguments: { command: "ph generate --help" },
    },
    {
      function_name: "Edit",
      arguments: { file_path: "/app/project/processors/switchboard.ts" },
    },
    {
      function_name: "Edit",
      arguments: { file_path: "/app/project/hosts/types.d.ts" },
    },
    {
      function_name: "Write",
      arguments: {
        file_path: "/app/project/processors/book-counts/processor.ts",
      },
    },
  ],
  verifierFiles: {
    "codegen-owned.txt":
      "document-models/index.ts\nhosts/types.d.ts\nprocessors/switchboard.ts\n",
    "legacy-files.txt": "",
  },
});
trial("processor__b", {
  reward: 0,
  reason: "the hidden grader test failed",
  seconds: 300,
  calls: [
    { function_name: "Bash", arguments: { command: "ph generate --help" } },
    {
      function_name: "Bash",
      arguments: { command: 'grep -r "ph generate" .' },
    },
  ],
  verifierFiles: {
    "codegen-owned.txt": "processors/switchboard.ts\n",
    "legacy-files.txt": "subgraphs/books/index.ts\n",
  },
});
trial("processor__c", {
  reward: 0,
  reason: "no-docs condition, but docs pages are in the container: x",
});
trial("processor__d", {
  reward: 0,
  reason: "the hidden grader test failed",
  seconds: 10,
  rewardValid: false,
});

const trials = readTrials(join(root, "job"));
const [passed, failed, docsLeft, apiError] = trials as [
  Trial,
  Trial,
  Trial,
  Trial,
];

describe("docsPageIds", () => {
  it("turns paths under dist/docs into page IDs", () => {
    expect(
      docsPageIds(
        `sed -n 1,80p ${STORE}/02-document-models/04-add-operations.md; cat dist/docs/README.md`,
      ),
    ).toEqual(["document-models/add-operations", "README"]);
    expect(
      docsPageIds("ls node_modules/@powerhousedao/ph-cli/dist/docs/"),
    ).toEqual([]);
  });

  it("follows a cd into dist/docs and expands globs over the pages", () => {
    expect(
      docsPageIds(
        `cd ${STORE}/07-processors; cat 01*.md 02-create-a-processor.md | head`,
        "sed -n 1,40p 03*.md; cd ..; cat 06-subgraphs/01-*.md",
        "cd /app/project; cat 01*.md",
        `cd ${STORE}; cd ..; cat 01*.md`,
      ),
    ).toEqual([
      "processors/how-processors-work",
      "processors/create-a-processor",
      "processors/relational-processors",
      "subgraphs/create-a-subgraph",
    ]);
  });
});

describe("runsPhGenerate", () => {
  it("matches ph and ph-cli through pnpm, npx or a cd", () => {
    for (const command of [
      "pnpm ph generate processor --name book-counts",
      "pnpm exec ph-cli generate document-model --name reading-list",
      "cd /app/project; npx ph-cli generate subgraph --name books",
      "npx ph-cli generate subgraph --help | head; npx ph-cli generate subgraph books",
    ])
      expect(runsPhGenerate(command), command).toBe(true);
  });

  it("ignores help and mentions", () => {
    for (const command of [
      "ph generate --help",
      "npx ph-cli generate processor -h 2>&1 | head -30",
      'grep -r "ph generate" .',
      "cat node_modules/@powerhousedao/ph-cli/dist/docs/README.md",
    ])
      expect(runsPhGenerate(command), command).toBe(false);
  });
});

describe("readTrials", () => {
  it("reads the pages the agent opened and the listed pages it didn't", () => {
    expect(passed.pages).toEqual({
      opened: [
        "README",
        "processors/create-a-processor",
        "processors/relational-processors",
      ],
      listedOpened: ["processors/create-a-processor"],
      listedNotOpened: ["processors/test-a-processor"],
    });
    expect(failed.pages?.listedOpened).toEqual([]);
    expect(docsLeft.pages).toBeNull();
  });

  it("reads the code-shape signals", () => {
    expect(passed.shape).toEqual({
      ranPhGenerate: true,
      // processors/switchboard.ts takes entries by hand, as the docs say.
      codegenFilesEdited: ["hosts/types.d.ts"],
      legacyFiles: [],
    });
    expect(failed.shape).toEqual({
      ranPhGenerate: false,
      codegenFilesEdited: [],
      legacyFiles: ["subgraphs/books/index.ts"],
    });
  });

  it("leaves a signal null when its source is missing", () => {
    expect(docsLeft.shape).toEqual({
      ranPhGenerate: null,
      codegenFilesEdited: null,
      legacyFiles: null,
    });
    expect(docsLeft.docsLeft).toBe(true);
  });

  it("reads the agent's run time", () => {
    expect(passed.seconds).toBe(120);
  });
});

describe("taskStats", () => {
  it("counts and takes medians over graded trials only", () => {
    expect(taskStats(trials)).toEqual({
      processor: {
        trials: 4,
        graded: 2,
        passed: 1,
        passAt1: 0.5,
        passAll: false,
        medianTurns: null,
        medianCostUsd: 0.2,
        medianSeconds: 210,
      },
    });
    expect(taskStats([passed]).processor!.passAll).toBe(true);
  });
});

describe("suggestLabel", () => {
  it("labels env, and page not found only with the docs", () => {
    expect(suggestLabel(docsLeft, "no-docs")).toBe("env");
    expect(suggestLabel(apiError, "docs")).toBe("env");
    expect(apiError.pages).toBeNull();
    expect(suggestLabel(failed, "docs")).toBe("page not found");
    expect(suggestLabel(failed, "no-docs")).toBeNull();
  });
});
