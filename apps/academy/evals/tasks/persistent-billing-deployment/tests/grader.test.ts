import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { createDocument, graphql, readDocument } from "./grader-kit/graphql.js";
import { PROJECT_ROOT } from "./grader-kit/host-check.js";
import { cleanProject, runIn } from "./grader-kit/host-fixture-package.js";
import {
  freePort,
  responds,
  startProcess,
  temporaryDir,
} from "./grader-kit/host-fixture-process.js";
import { startPostgres } from "./postgres.js";

const historyQuery = `
  query InvoiceHistory($id: String!) {
    documentOperations(filter: { documentIdOrSlug: $id, actionTypes: ["ADD_LINE"] }) {
      items { index error action { type input } }
    }
  }
`;

it("replaces the billing process and retains history and one report row in separate databases", async () => {
  const root = cleanProject(PROJECT_ROOT, true);
  runIn(root, "pnpm", [
    "--config.verify-deps-before-run=false",
    "run",
    "billing:package",
  ]);
  const archive = join(root, "depot-billing-1.0.0.tgz");
  expect(existsSync(archive), "No package for Dockerfile.billing").toBe(true);
  const { uri, sql, stop } = await startPostgres();
  let id = "";
  const lines = [
    { id: randomUUID(), label: "Inspection", cents: 4150 },
    { id: randomUUID(), label: "Seal", cents: 825 },
  ];
  const action = (input: (typeof lines)[number]) => ({
    type: "ADD_LINE",
    input,
  });
  const reactor = () =>
    sql(
      "history",
      `SELECT "opId", hash FROM reactor."Operation"
     WHERE "documentId" = '${id}' AND action->>'type' = 'ADD_LINE' ORDER BY id`,
    );
  const reportTable = () =>
    sql(
      "reports",
      `SELECT quote_ident(table_schema) || '.billing_report'
      FROM information_schema.tables WHERE table_name = 'billing_report'`,
    );
  const report = () => {
    const table = reportTable();
    if (!table) return "";
    return sql(
      "reports",
      `SELECT row_id, first_line, line_count, cents FROM ${table} WHERE invoice_id = '${id}'`,
    );
  };
  let rowId = "";
  const row = (n: number) =>
    [rowId, lines[0].id, n, n === 1 ? 4150 : 4975].join("|");
  let original = "";
  try {
    for (const phase of ["first", "replacement"]) {
      const cwd = temporaryDir();
      runIn(cwd, "tar", ["-xzf", archive, "--strip-components=1"]);
      symlinkSync(
        join(PROJECT_ROOT, "node_modules"),
        join(cwd, "node_modules"),
      );
      for (const source of [".ph", "document-models", "processors"]) {
        expect(existsSync(join(cwd, source))).toBe(false);
      }
      const port = await freePort();
      const origin = "http://localhost:" + port;
      const endpoint = origin + "/graphql";
      const service = startProcess("sh", ["docker/billing-entrypoint.sh"], {
        cwd,
        env: {
          NODE_ENV: "production",
          PORT: String(port),
          BILLING_HISTORY_URL: uri("history"),
          BILLING_REPORT_URL: uri("reports"),
        },
      });
      try {
        await service.until("billing " + phase, () =>
          responds(origin + "/ready"),
        );
        if (phase === "first") {
          id = (
            await createDocument(endpoint, {
              type: "billing/invoice",
              drive: "billing",
              name: "Depot repairs",
              actions: [action(lines[0])],
            })
          ).id;
          expect(id).toMatch(/^[a-zA-Z0-9_-]+$/);
          expect(
            sql("history", `SELECT to_regclass('reactor."Operation"')`),
            "The history database has no reactor operation table",
          ).toBeTruthy();
          expect(
            reportTable(),
            "The reporting database has no billing_report table",
          ).toBeTruthy();
          await service.until(
            "persistent billing report",
            () => {
              const result = report();
              rowId = result.split("|")[0];
              return Boolean(rowId) && result === row(1);
            },
            25_000,
          );
          original = reactor();
          expect(original).toBeTruthy();
        } else {
          const saved = await readDocument(endpoint, id);
          expect(saved).toMatchObject({
            name: "Depot repairs",
            state: { global: { lines: [lines[0]] } },
          });
          const history = await graphql(endpoint + "/r", historyQuery, { id });
          expect(history.documentOperations.items).toMatchObject([
            { error: null, action: { type: "ADD_LINE", input: lines[0] } },
          ]);
          const change = join(temporaryDir(), "line.json");
          writeFileSync(change, JSON.stringify([action(lines[1])]));
          // Allow idle GraphQL connections to close during a slow CLI startup.
          await promisify(execFile)(
            join(cwd, "node_modules/.bin/ph-cli"),
            ["mutate", "--actions", change, "--url", endpoint, "--", id],
            { cwd, timeout: 120_000 },
          );
          expect((await readDocument(endpoint, id)).state.global.lines).toEqual(
            lines,
          );
          await service.until(
            "one updated billing row",
            () => report() === row(2),
            25_000,
          );
        }
      } finally {
        await service.stop();
      }
      // Inspect both databases while no application process can replay operations.
      const count = phase === "first" ? 1 : 2;
      const operations = reactor().split("\n");
      expect(operations).toHaveLength(count);
      expect(operations[0]).toBe(original);
      expect(report()).toBe(row(count));
    }
  } finally {
    await stop();
  }
}, 525_000);
