import { expect, it } from "vitest";
import { GrantRecord } from "../document-models/grant-record/index.js";
import { discardRound } from "../scripts/rounds.js";
import { startDriveReactor } from "./grader-kit/drive-fixture.js";

it("deletes the cancelled round and only its exclusive descendants", async () => {
  const { client, reactor } = await startDriveReactor();
  try {
    const { read, write } = client;
    const type = "project/grant-record";
    const create = async (name: string) => {
      const record = await write.createEmpty(type, { name });
      await record.readable;
      return record.documentId;
    };
    const draft = await create("Cancelled draft");
    const next = await create("Next round");
    const packet = await create("Panel packet");
    const note = await create("Panel notes");
    const privateDraft = await create("Working budget");
    const guide = await create("Scoring guide");
    const rubric = await create("Rubric");
    const manual = await create("Policy manual");
    const link = async (from: string, to: string, kind = "child") => {
      const edge = await write.addRelationship(from, to, kind);
      await edge.readable;
    };
    await link(draft, packet);
    await link(packet, note);
    await link(draft, privateDraft);
    await link(draft, guide);
    await link(next, guide);
    await link(guide, rubric);
    await link(draft, manual, "cites");
    await link(next, manual, "cites");
    const saved = new Map();
    for (const id of [next, guide, rubric, manual]) {
      const edit = await write.execute(id, "main", [
        GrantRecord.actions.addItem({
          id: crypto.randomUUID(),
          label: "Retain " + id,
        }),
      ]);
      await edit.readable;
      saved.set(id, (await read.get(id)).state.global);
    }

    const search = async () =>
      (await read.find({ type })).results.map((doc) => doc.header.id).sort();
    const deleted = [draft, packet, note, privateDraft];
    await expect
      .poll(search, { timeout: 10_000 })
      .toEqual([...saved.keys(), ...deleted].sort());
    await discardRound(client, draft);
    await expect
      .poll(search, { timeout: 10_000 })
      .toEqual([...saved.keys()].sort());

    for (const id of deleted) {
      expect(await read.isServed(id)).toBe(false);
      expect(await write.isDocumentIdTaken(id)).toBe(true);
    }
    for (const [id, state] of saved) {
      expect((await read.get(id)).state.global).toEqual(state);
    }
    const targets = async (source: string, kind: string) =>
      (await read.getOutgoingRelationshipEdges(source, kind)).results.map(
        (edge) => edge.targetId,
      );
    expect(await targets(next, "child")).toEqual([guide]);
    expect(await targets(guide, "child")).toEqual([rubric]);
    expect(await targets(next, "cites")).toEqual([manual]);
  } finally {
    reactor.kill();
  }
}, 180_000);
