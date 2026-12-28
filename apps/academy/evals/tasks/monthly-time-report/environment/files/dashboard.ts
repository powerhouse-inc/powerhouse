import type { AnalyticsModel } from "@powerhousedao/analytics-engine-graphql";

export function monthlyReport(
  analytics: AnalyticsModel,
  driveId: string,
  start: string,
  end: string,
) {
  return analytics.query({
    start,
    end,
    granularity: "monthly",
    metrics: ["BillableMinutes"],
    dimensions: [{ name: "drive", select: `ph/drive/${driveId}`, lod: "3" }],
  });
}
