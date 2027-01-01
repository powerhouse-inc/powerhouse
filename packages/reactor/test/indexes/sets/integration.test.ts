import { defineIndex } from "document-model";
import { expect, it } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { Assignment, build } from "../fixture.js";

function counts(name: string, execution: "materialized" | "query") {
  return defineIndex({
    name,
    execution,
    sources: { low: Assignment, high: Assignment },
    query: ({ db }) =>
      db
        .selectFrom("low")
        .where("low.priority", "<", 2)
        .select("low.label")
        .groupBy("low.label")
        .select((eb) => eb.fn.countAll().as("n"))
        .union(
          db
            .selectFrom("high")
            .where("high.priority", ">=", 2)
            .select("high.label")
            .groupBy("high.label")
            .select((eb) => eb.fn.countAll().as("n")),
        ),
    key: ["label", "n"],
  });
}

it("pages distinct counts after grouping each arm and retains earlier cuts across edits", async ({
  onTestFinished,
}) => {
  const live = counts("live", "query");
  const stored = counts("stored", "materialized");
  const labels = defineIndex({
    name: "labels",
    sources: { tasks: Assignment },
    query: ({ db }) => db.selectFrom("tasks").select("tasks.label").distinct(),
    key: ["label"],
  });
  const host = await build(
    new ReactorBuilder().withModelIndexes({
      packageName: "@test/counts",
      indexes: { live, stored, labels },
    }),
  );
  onTestFinished(() => host.reactorModule!.shutdown());
  const { read, write } = host;
  const store = modelIndexStore(host.documentView)!;
  async function update(id: string, label: string, priority: number) {
    return (
      await write.execute(id, "main", [
        Assignment.actions.updateTask({ label, priority }),
      ])
    ).readable;
  }
  async function add(label: string, priority: number) {
    const { documentId } = await (
      await write.create(Assignment.utils.createDocument())
    ).readable;
    await update(documentId, label, priority);
    return documentId;
  }
  await add("A", 1);
  await add("A", 2);
  const moving = await add("B", 1);
  const removing = await add("B", 2);
  await add("B", 2);
  async function walk(handle: typeof live, direction: "asc" | "desc" = "asc") {
    let page = await read.queryIndex(handle, {
      limit: 1,
      snapshot: true,
      direction,
    });
    const hits = [...page.results];
    while (page.next) {
      page = await page.next();
      hits.push(...page.results);
      expect(hits.length).toBeLessThan(6);
    }
    return hits;
  }
  const before = [
    { key: ["A", "1"] },
    { key: ["B", "1"] },
    { key: ["B", "2"] },
  ];
  await store.flush();
  expect((await read.queryIndex(labels, { snapshot: true })).results).toEqual([
    { key: ["A"] },
    { key: ["B"] },
  ]);
  for (const handle of [live, stored]) {
    expect(await walk(handle)).toEqual(before);
    expect(await walk(handle, "desc")).toEqual([...before].reverse());
    expect(
      (await read.queryIndex(handle, { prefix: ["B"], range: { gte: "2" } }))
        .results,
    ).toEqual([before[2]]);
  }
  const start = await read.queryIndex(stored, { limit: 1, snapshot: true });
  const edit = await update(moving, "A", 1);
  const after = [{ key: ["A", "1"] }, { key: ["A", "2"] }, { key: ["B", "2"] }];
  expect(
    (await read.queryIndex(stored, { consistencyToken: edit.token })).results,
  ).toEqual(after);
  expect((await start.next!()).results).toEqual([before[1]]);
  await store.flush();
  expect(await walk(stored)).toEqual(after);
  await (
    await write.deleteDocument(removing)
  ).readable;
  await store.flush();
  const remaining = [after[0], after[1], before[1]];
  expect(await walk(live)).toEqual(remaining);
  expect(await walk(stored)).toEqual(remaining);
}, 30000);
