import { PGlite } from "@electric-sql/pglite";
import { BrowserAnalyticsStore } from "@powerhousedao/analytics-engine-browser";
import { AnalyticsQueryEngine } from "@powerhousedao/analytics-engine-core";
import { AnalyticsModel } from "@powerhousedao/analytics-engine-graphql";
import { expect, it } from "vitest";
import { monthlyReport } from "../dashboard.js";
import {
  billingHost,
  history,
  removal,
  sheet,
} from "./grader-kit/api-timesheets.js";

it("reports the work month and removes only the deleted sheet's contribution", async () => {
  const store = new BrowserAnalyticsStore({ pgLite: await PGlite.create() });
  await store.init();
  const analytics = new AnalyticsModel(new AnalyticsQueryEngine(store));
  const design = sheet("design", [
    { id: "a", workDate: "2024-01-31", minutes: 90 },
    { id: "b", workDate: "2024-02-01", minutes: 30 },
  ]);
  const qa = sheet("qa", [
    { id: "a", workDate: "2024-01-17", minutes: 14 },
    { id: "b", workDate: "2024-02-29", minutes: 28 },
  ]);
  const review = sheet("review", [
    { id: "a", workDate: "2024-01-31", minutes: 47 },
    { id: "b", workDate: "2024-02-16", minutes: 63 },
  ]);
  const host = await billingHost(
    { north: [design, qa], south: [review] },
    store,
  );

  async function totals(driveId: string) {
    const months = await monthlyReport(
      analytics,
      driveId,
      "2024-01-01",
      "2024-03-01",
    );
    return months.map(({ start, rows }) => [
      start.toISOString().slice(0, 7),
      rows.reduce((sum, row) => sum + row.value, 0),
    ]);
  }

  try {
    await host.send([...history(design), ...history(review)]);
    expect(await totals("north")).toEqual([
      ["2024-01", 90],
      ["2024-02", 30],
    ]);
    expect(await totals("south")).toEqual([
      ["2024-01", 47],
      ["2024-02", 63],
    ]);
    await host.send(history(qa));
    expect(await totals("north")).toEqual([
      ["2024-01", 104],
      ["2024-02", 58],
    ]);
    await host.send([removal("design", "DELETE_DOCUMENT")]);
    expect(await totals("north")).toEqual([
      ["2024-01", 14],
      ["2024-02", 28],
    ]);
    expect(await totals("south")).toEqual([
      ["2024-01", 47],
      ["2024-02", 63],
    ]);
  } finally {
    await host.close();
    await store.destroy();
  }
}, 120_000);
