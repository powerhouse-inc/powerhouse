import {
  calendarOffsets,
  calendarRelease,
  supportedCalendarZone,
} from "../model/calendar.js";
import { normalizeIndexScalar } from "../values.js";
import { ModelIndexError, record } from "../model/error.js";
import type { HistoryBucket, OperationsBinding } from "./contract.js";

type Bucket = NonNullable<OperationsBinding["bucket"]>;
const path = ["sources", "bucket"];
const fields = ["calendar", "timeZone", "interval", "bounds", "late"];
const compiledFields = [...fields, "timeZoneDatabase"];

export function checkedBucket(
  bucket: Bucket,
  source: "declaration" | "plan" | "query",
): Bucket {
  const data = record(
    bucket,
    path,
    source === "declaration" ? fields : compiledFields,
  );
  if (
    data.calendar !== "iso8601" ||
    data.bounds !== "[)" ||
    data.late !== "replay" ||
    !["hour", "day", "month", "year"].includes(bucket.interval)
  ) {
    throw new ModelIndexError(
      "CAPABILITY",
      "Use half-open ISO hours, days, months or years and replay late events.",
      path,
    );
  }
  if (
    typeof data.timeZone !== "string" ||
    !supportedCalendarZone(data.timeZone)
  ) {
    throw new ModelIndexError(
      "CAPABILITY",
      "Choose UTC or a supported IANA time zone.",
      [...path, "timeZone"],
    );
  }
  const named = data.timeZone !== "UTC";
  if (source === "declaration" && named)
    return { ...bucket, timeZoneDatabase: calendarRelease };
  const pinned = Object.hasOwn(data, "timeZoneDatabase");
  if (
    (named && source === "plan" && !pinned) ||
    (pinned && (!named || data.timeZoneDatabase !== calendarRelease))
  ) {
    throw new ModelIndexError(
      "CAPABILITY",
      "Recompile with the host's time zone database version.",
      [...path, "timeZoneDatabase"],
    );
  }
  return bucket;
}

function localBounds(wall: number, interval: HistoryBucket["interval"]) {
  const time = new Date(wall * 1000);
  time.setUTCMinutes(0, 0, 0);
  if (interval !== "hour") time.setUTCHours(0);
  if (interval === "month" || interval === "year") time.setUTCDate(1);
  if (interval === "year") time.setUTCMonth(0);
  const start = time.getTime() / 1000;
  switch (interval) {
    case "hour":
      time.setUTCHours(time.getUTCHours() + 1);
      break;
    case "day":
      time.setUTCDate(time.getUTCDate() + 1);
      break;
    case "month":
      time.setUTCMonth(time.getUTCMonth() + 1);
      break;
    case "year":
      time.setUTCFullYear(time.getUTCFullYear() + 1);
      break;
  }
  return { start, end: time.getTime() / 1000 };
}

function iso(seconds: number) {
  const value = new Date(seconds * 1000).toISOString();
  if (value.length !== 24)
    throw new ModelIndexError(
      "EXPRESSION",
      "Bucket boundary exceeds the supported year range.",
    );
  return value;
}

/** UTC bounds containing an event. Pass the same bucket options as operations().
 * Hour buckets also split on offset changes, so a repeated hour keeps two identities.
 */
export function historyBucketBounds(instant: string, bucket: HistoryBucket) {
  const { timeZone, interval } = checkedBucket(bucket, "query");
  const normalized = normalizeIndexScalar(
    { type: "DateTime", codec: "datetime-v1", nullable: false },
    instant,
  );
  if (typeof normalized !== "string")
    throw new ModelIndexError("EXPRESSION", "Expected a UTC instant.");
  // Never round an event just before a transition up to the next second.
  const event = Date.parse(normalized.slice(0, 19) + "Z") / 1000;
  const current = calendarOffsets(timeZone, event);
  const { start, end } = localBounds(event + current.offset, interval);
  function continues(second: number, offset: number) {
    if (interval === "hour" && offset !== current.offset) return false;
    const wall = second + offset;
    return wall >= start && wall < end;
  }
  // A transition can skip or repeat midnight. Walk the adjacent UTC ranges
  // only while the civil period stays the same on both sides of the change.
  let left = current;
  while (left.start >= start - left.offset) {
    const before = left.start - 1;
    const previous = calendarOffsets(timeZone, before);
    if (!continues(before, previous.offset)) break;
    left = previous;
  }
  let right = current;
  while (right.end <= end - right.offset) {
    const next = calendarOffsets(timeZone, right.end);
    if (!continues(right.end, next.offset)) break;
    right = next;
  }
  return {
    bucketStart: iso(Math.max(left.start, start - left.offset)),
    bucketEnd: iso(Math.min(right.end, end - right.offset)),
  };
}
