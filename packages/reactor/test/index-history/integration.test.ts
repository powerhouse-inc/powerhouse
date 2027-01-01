import { afterEach, describe, expect, it } from "vitest";
import type { InProcessReactorClientModule } from "../../src/core/types.js";
import {
  activity,
  audit,
  create,
  cut,
  daily,
  fixture,
  permitted,
  policyFor,
  post,
  purge,
  readDirect,
} from "./fixture.js";

let host: InProcessReactorClientModule | undefined;
afterEach(async () => {
  await host?.reactorModule?.shutdown();
  host = undefined;
});

describe("durable operation history", () => {
  it("replays calendar-day boundaries through the authorized client in the declared zone", async () => {
    host = await fixture([daily]);
    const id = await create(host);
    await post(host, id, "Before close");
    const { results } = await host.read.queryIndex(daily, { cut });
    expect(results).toHaveLength(1);
    const [
      {
        key: [start],
        value: { bucketEnd, eventTime, label },
      },
    ] = results;
    expect(label).toBe("Before close");
    expect(start).toMatch(/T18:15:00Z$/);
    expect(bucketEnd).toMatch(/T18:15:00Z$/);
    expect(Date.parse(start)).toBeLessThanOrEqual(Date.parse(eventTime));
    expect(Date.parse(bucketEnd)).toBeGreaterThan(Date.parse(eventTime));
    expect(
      (await host.read.queryIndex(daily, { cut, eq: [start] })).results,
    ).toEqual(results);
    expect(
      (await host.read.queryIndex(daily, { cut, eq: [bucketEnd] })).results,
    ).toEqual([]);
  });

  it("captures actual Reactor writes, replays a cut idempotently and fences local copies on purge", async () => {
    host = await fixture([activity, audit]);
    const id = await create(host);
    const db = host.reactorModule!.database;
    expect((await readDirect(host, activity)).rows.e).toEqual([]);
    await post(host, id, "January");
    await post(host, id, "February", 2);
    const first = await readDirect(host, activity);
    expect(first.rows.e.map((row) => row.columns)).toEqual([
      { label: "January", priority: 1 },
      { label: "February", priority: 2 },
    ]);
    const second = await readDirect(host, audit);
    expect(second.rows.e.map((row) => row.columns)).toMatchObject([
      { position: 0, origin: "east", label: "January", disposition: "applied" },
      {
        position: 1,
        origin: "east",
        label: "February",
        disposition: "applied",
      },
    ]);
    expect(await first.revalidate()).toBe(true);
    expect((await readDirect(host, activity)).rows).toEqual(first.rows);
    const persisted = await db
      .selectFrom("IndexHistoryEvent")
      .selectAll()
      .execute();
    expect(persisted).toHaveLength(4);
    expect(JSON.stringify(persisted)).not.toContain("signer");
    await purge(host, id);
    expect(await first.revalidate()).toBe(false);
    expect((await readDirect(host, activity)).rows.e).toEqual([]);
    expect(
      await db.selectFrom("IndexHistoryStream").selectAll().execute(),
    ).toEqual([]);
    expect(
      await db.selectFrom("IndexHistoryEvent").selectAll().execute(),
    ).toEqual([]);
  });

  it("stops an oversized UTF-8 journal before replacing the last complete receipt", async () => {
    host = await fixture(
      [activity],
      policyFor([activity], { limits: { bytes: 1_500 } }),
    );
    const id = await create(host);
    const db = host.reactorModule!.database;
    await post(host, id, "small");
    await host.read.queryIndex(activity, { cut });
    const receipt = () =>
      db
        .selectFrom("IndexHistoryStream")
        .select(["position", "through", "receipt"])
        .executeTakeFirstOrThrow();
    const before = await receipt();
    await post(host, id, "\u{1F600}".repeat(350));
    await expect(host.read.queryIndex(activity, { cut })).rejects.toMatchObject(
      { code: "INDEX_LIMIT" },
    );
    expect(await receipt()).toEqual(before);
    expect(
      await db.selectFrom("IndexHistoryEvent").select("position").execute(),
    ).toEqual([{ position: 0 }]);
  });

  it("discloses events individually and rechecks release using the continuation signal", async () => {
    let forbidden = 1;
    const history = policyFor([activity], {
      authorize: (request) => ({
        ...permitted(request),
        entitlement: request.position.index === forbidden ? "deny" : "allow",
      }),
    });
    host = await fixture([activity], history);
    const id = await create(host);
    await post(host, id, "A");
    await post(host, id, "B");
    const initial = new AbortController();
    const read = await readDirect(host, activity, { cut }, initial.signal);
    expect(read.rows.e.map((row) => row.columns.label)).toEqual(["A"]);
    initial.abort();
    expect(await read.revalidate(new AbortController().signal)).toBe(true);
    forbidden = 0;
    expect(await read.revalidate(new AbortController().signal)).toBe(false);
    expect(
      (await readDirect(host, activity)).rows.e.map((row) => row.columns.label),
    ).toEqual(["B"]);
  });
});
