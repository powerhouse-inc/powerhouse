import { alphabet, cycles, histories, numbers } from "./calendar-data.js";
import { ModelIndexError } from "./error.js";

export { calendarRelease } from "./calendar-data.js";

interface Zone {
  readonly history: string;
  readonly cycle?: readonly number[];
  decoded?: readonly number[];
  current?: Readonly<OffsetRange>;
}

let catalog: Map<string, Zone> | undefined;
let dictionary: number[] | undefined;

function zone(name: string): Zone | undefined {
  if (!catalog) {
    catalog = new Map();
    const rules = cycles.split("\n").map((line) => line.split(" ").map(Number));
    for (const line of histories.split("\n")) {
      const [rule, history, ...names] = line.split(" ");
      const entry = { history, cycle: rules[Number(rule)] };
      for (const alias of names) catalog.set(alias, entry);
    }
  }
  return catalog.get(name);
}

export function supportedCalendarZone(name: string): boolean {
  return zone(name) !== undefined;
}

function decode(history: string): number[] {
  dictionary ??= numbers.split(" ").map(Number);
  const result: number[] = [];
  let previous = 0;
  for (let i = 0; i < history.length; i++) {
    const code =
      history[i] === "_"
        ? alphabet.indexOf(history[++i]) * 64 + alphabet.indexOf(history[++i])
        : alphabet.indexOf(history[i]);
    const n = dictionary[code];
    if (result.length % 2 === 1) previous += n;
    result.push(result.length % 2 === 1 ? previous : n);
  }
  return result;
}

// POSIX Mmonth.week.weekday rules use week 5 for the last matching
// weekday. The generator converts local wall-clock seconds to UTC.
function boundary(year: number, rule: readonly number[], start: number) {
  const month = rule[start];
  const week = rule[start + 1];
  const weekday = rule[start + 2];
  const first = Date.UTC(year, month - 1, 1);
  let day = ((weekday + 7 - new Date(first).getUTCDay()) % 7) + 7 * (week - 1);
  if (first + day * 86400000 >= Date.UTC(year, month, 1)) day -= 7;
  return first / 1000 + day * 86400 + rule[start + 3];
}

interface OffsetRange {
  start: number;
  end: number;
  offset: number;
}

// The tables use whole UTC seconds. [start, end) may be unbounded at
// either end. Beyond the last recorded change the POSIX cycle takes over.
function rangeAt(entry: Zone, instant: number): OffsetRange {
  const table = (entry.decoded ??= decode(entry.history));
  let low = 0;
  let high = (table.length - 1) / 2;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (table[middle * 2 + 1] <= instant) low = middle + 1;
    else high = middle;
  }
  const index = low * 2;
  const range = {
    start: table[index - 1] ?? -Infinity,
    end: table[index + 1] ?? Infinity,
    offset: table[index],
  };
  if (!entry.cycle || range.end !== Infinity) return range;
  const year = new Date(instant * 1000).getUTCFullYear();
  for (let y = year - 1; y <= year + 1; y++) {
    includeChange(range, instant, boundary(y, entry.cycle, 2), entry.cycle[1]);
    includeChange(range, instant, boundary(y, entry.cycle, 6), entry.cycle[0]);
  }
  return range;
}

function includeChange(
  range: OffsetRange,
  instant: number,
  change: number,
  offset: number,
) {
  if (change > instant) range.end = Math.min(range.end, change);
  else if (change > range.start) {
    range.start = change;
    range.offset = offset;
  }
}

export function calendarOffsets(name: string, second: number) {
  const entry = zone(name);
  if (!entry) throw new ModelIndexError("CAPABILITY", "Unsupported time zone.");
  if (!Number.isFinite(second))
    throw new ModelIndexError("EXPRESSION", "Expected a UTC instant.");
  const cached = entry.current;
  if (cached && cached.start <= second && second < cached.end) return cached;
  return (entry.current = Object.freeze(rangeAt(entry, second)));
}

export function calendarDay(instant: string, name: string): string {
  const utc = Date.parse(instant.slice(0, 19) + "Z") / 1000;
  const date = new Date(
    (utc + calendarOffsets(name, utc).offset) * 1000,
  ).toISOString();
  if (date.length !== 24)
    throw new ModelIndexError(
      "EXPRESSION",
      "Calendar day exceeds the supported year range.",
    );
  return date.slice(0, 10);
}
