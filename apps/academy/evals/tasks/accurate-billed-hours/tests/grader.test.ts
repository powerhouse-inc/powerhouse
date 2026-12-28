import { expect, it } from "vitest";
import { billableEntries } from "../dashboard.js";
import { Timesheet } from "../document-models/timesheet/index.js";
import {
  billingHost,
  history,
  removal,
  sheet,
} from "./grader-kit/api-timesheets.js";
import { replay } from "./grader-kit/model.js";

function entry(id: string, minutes: number) {
  return { id, minutes, workDate: "2026-01-31" };
}

function row(document_id: string, entry_id: string, minutes: number) {
  return { document_id, entry_id, minutes };
}

it.each(["DELETE_DOCUMENT", "PURGE_DOCUMENT"] as const)(
  "keeps current rows through retry, correction, replay and %s",
  async (type) => {
    const first = sheet("sheet-a", [entry("visit", 450)]);
    const other = sheet("sheet-b", [entry("visit", 27)]);
    const second = sheet("sheet-c", [entry("visit", 89)]);
    const host = await billingHost({ north: [first, other], south: [second] });

    async function check(expected: ReturnType<typeof row>[]) {
      const north = await billableEntries("north", host.db);
      expect(north).toEqual([...expected, row("sheet-b", "visit", 27)]);
      expect(await billableEntries("south", host.db)).toEqual([
        row("sheet-c", "visit", 89),
      ]);
    }

    try {
      const batch = [...history(first), ...history(other), ...history(second)];
      await host.send(batch);
      await check([row("sheet-a", "visit", 450)]);
      await host.send(batch);
      await check([row("sheet-a", "visit", 450)]);

      const corrected = replay(first.document, Timesheet.reducer, [
        Timesheet.actions.addEntry(entry("planning", 16)),
        Timesheet.actions.correctMinutes({ id: "visit", minutes: 405 }),
      ]);
      Object.assign(first.document, corrected.document);
      const changed = history(corrected).slice(-2);
      const current = [
        row("sheet-a", "planning", 16),
        row("sheet-a", "visit", 405),
      ];
      await host.send(changed);
      await check(current);
      await host.send(changed);
      await check(current);

      await host.rebuild([
        [...batch.slice(0, 1), ...changed],
        history(other),
        history(second),
      ]);
      await check(current);
      await host.send([removal("sheet-a", type)]);
      await check([]);
    } finally {
      await host.close();
    }
  },
  120_000,
);
