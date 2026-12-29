import type { AnalyticsSeriesInput } from "@powerhousedao/analytics-engine-core";
import { createRequire } from "node:module";

const { DateTime } = createRequire(import.meta.url)("luxon");

export function workDay(date: string): AnalyticsSeriesInput["start"] {
  return DateTime.fromISO(date, { zone: "utc" });
}
