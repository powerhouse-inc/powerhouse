import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  defineDocumentModel,
  materialize,
  ph,
  projectModelIndex,
  validateModelIndex,
} from "@powerhousedao/shared/definition";
import { canonicalDigest } from "@powerhousedao/shared/definition/kernel/primitives";
import { calendarDay } from "@powerhousedao/shared/definition/compiler/indexes/model/calendar";
import { histories } from "@powerhousedao/shared/definition/compiler/indexes/model/calendar-data";
import {
  explainIndex,
  parseIndexExplanationReport,
} from "document-model/tooling";
import { diagnosticsOf } from "../helpers/diagnostics.js";

const model = defineDocumentModel({
  name: "Event",
  id: "test/calendar",
  description: "",
  extension: "",
  version: 1,
  author: { name: "Test" },
  scopes: {
    global: {
      schema: ph.object("EventState", {
        fields: { time: ph.DateTime({ required: true }) },
      }),
      initialValue: { time: "2000-01-01T00:00:00Z" },
    },
  },
});

function compile(zone: string) {
  return materialize(
    model.version({
      modules: [],
      indexes: ({ doc, index, eb }) => ({
        byDay: index(
          eb.fn<string>("calendar_day", [doc.state.global.time, eb.val(zone)]),
        ),
      }),
    }),
  );
}
const source = (time: string) => ({
  header: { id: "e", branch: "main" },
  state: { document: { version: 1 }, global: { time } },
});

describe("pinned IANA calendar days", () => {
  it.each([
    ["UTC", "0000-01-01T00:00:00Z", "0000-01-01"],
    ["Europe/Berlin", "1945-05-26T21:05:00Z", "1945-05-27"],
    ["Africa/Monrovia", "1970-01-01T00:44:29.999999999Z", "1969-12-31"],
    ["Africa/Monrovia", "1970-01-01T00:44:30Z", "1970-01-01"],
    ["US/Eastern", "2006-03-26T04:10:00Z", "2006-03-25"],
    ["Pacific/Apia", "2011-12-30T09:59:59.999999Z", "2011-12-29"],
    ["Pacific/Apia", "2011-12-30T10:00:00Z", "2011-12-31"],
    ["Asia/Kathmandu", "2024-04-02T18:15:00Z", "2024-04-03"],
    ["America/Havana", "2026-12-01T04:10:00Z", "2026-12-01"],
    ["America/Coyhaique", "2026-07-02T03:10:00Z", "2026-07-02"],
    ["Australia/Lord_Howe", "2100-04-01T13:00:00Z", "2100-04-02"],
    ["Australia/Lord_Howe", "2100-07-01T13:00:00Z", "2100-07-01"],
    ["Europe/Dublin", "2100-01-01T23:15:00Z", "2100-01-01"],
    ["Europe/Dublin", "2100-06-01T23:15:00Z", "2100-06-02"],
    ["Asia/Gaza", "2100-04-01T21:15:00Z", "2100-04-02"],
    ["Antarctica/Troll", "2100-04-01T22:15:00Z", "2100-04-02"],
    ["Etc/UTC", "9999-12-31T23:59:59.999999Z", "9999-12-31"],
  ])("uses the day in %s at %s", async (zone, instant, day) => {
    const module = compile(zone);
    const copy: unknown = JSON.parse(JSON.stringify(module.indexes.byDay));
    validateModelIndex(copy, module);
    expect(copy.key[0].codec).toBe("day-v1");
    expect(copy.expressions?.[0]).toMatchObject({
      timeZoneDatabase: "iana-2026f-v1",
    });
    const { entries } = await projectModelIndex(copy, source(instant));
    expect(entries.map(({ key }) => key)).toEqual([[day]]);
  });

  it("includes the required rule release in explanations and each operand", async () => {
    const plan = compile("Asia/Kathmandu").indexes.byDay;
    const report = await explainIndex(plan);
    expect(report.status).toBe("ok");
    if (report.status !== "ok") return;
    const operation = {
      name: "calendar_day",
      version: 1,
      timeZoneDatabase: "iana-2026f-v1",
    };
    expect(report.operators).toEqual([operation]);
    expect(report.requiredCapabilities).toContain(operation.timeZoneDatabase);
    expect(report.trace.fields.map(({ via }) => via)).toEqual([
      [{ ...operation, argument: 0 }],
      [{ ...operation, argument: 1 }],
    ]);
    expect(parseIndexExplanationReport(report)).toEqual(report);
  });

  it("rejects unavailable zones, out-of-range local years and obsolete rules even if resealed", async () => {
    for (const unsupported of [
      "local",
      "GMT+32",
      "__proto__",
      "america/New_York",
    ]) {
      expect(diagnosticsOf(() => compile(unsupported))[0]).toMatchObject({
        code: "PH-DM-INDEX-EXPRESSION",
      });
    }
    const module = compile("Pacific/Kiritimati");
    const plan = module.indexes.byDay;
    await expect(
      projectModelIndex(plan, source("9999-12-31T23:00:00Z")),
    ).rejects.toMatchObject({ code: "PH-DM-INDEX-EXPRESSION" });
    validateModelIndex(plan);
    const { planDigest: _, ...data } = plan;
    const changed = {
      ...data,
      expressions: [
        { ...plan.expressions?.[0], timeZoneDatabase: "iana-2020a-v1" },
      ],
    };
    expect(() =>
      validateModelIndex(
        { ...changed, planDigest: canonicalDigest(changed) },
        module,
      ),
    ).toThrowError(expect.objectContaining({ code: "PH-DM-INDEX-EXPRESSION" }));
  });

  it("agrees with Python ZoneInfo across all names, seasons, hours and century years", () => {
    // The generator's --fixtures mode also prints this independent digest.
    const names = histories
      .split("\n")
      .flatMap((line) => line.split(" ").slice(2))
      .sort();
    expect(new Set(names).size).toBe(598);
    const digest = createHash("sha256");
    for (const name of names) {
      for (const year of [1800, 1945, 2026, 2100, 2400, 9998]) {
        for (const month of [1, 4, 7, 10]) {
          for (let hour = 0; hour < 24; hour++) {
            const instant = new Date(Date.UTC(year, month - 1, 1, hour))
              .toISOString()
              .replace(".000Z", "Z");
            digest.update(`${name} ${instant} ${calendarDay(instant, name)}\n`);
          }
        }
      }
    }
    expect(digest.digest("hex")).toBe(
      "7fc9510342482a615e65d57d3893f3c8e116b808adb2e0fdb64840c9608c797d",
    );
  }, 30000);
  const fixture = process.env.PH_INDEX_TZ_FIXTURES;
  if (fixture) {
    it("matches each supplied UTC transition and adjacent local midnight", () => {
      for (const line of readFileSync(fixture, "utf8").trimEnd().split("\n")) {
        const [name, instant, day] = line.split(" ");
        const result = calendarDay(instant, name);
        if (result !== day) throw new Error(`${line} gave ${result}`);
      }
    }, 30000);
  }
});
