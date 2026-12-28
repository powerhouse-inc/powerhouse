import { expect, it } from "vitest";
import { Timesheet } from "../document-models/timesheet/index.js";
import { toolbar } from "../scripts/toolbar.js";
import { startDriveReactor } from "./grader-kit/drive-fixture.js";

it("persists scoped undo and redo and disables redo after another edit", async () => {
  const { client, reactor } = await startDriveReactor();
  try {
    const timesheet = await client.write.createEmpty("project/timesheet", {
      name: "This week",
    });
    await timesheet.readable;
    const id = timesheet.documentId;
    const tools = toolbar(client, id);
    const reload = () => client.read.get(id);
    expect((await reload()).header.protocolVersions?.["base-reducer"]).toBe(3);
    expect(await tools.availability()).toEqual({
      canUndo: false,
      canRedo: false,
    });
    const edit = async (minutes: number) => {
      const change = await client.write.execute(id, "main", [
        Timesheet.actions.setMinutes({ minutes }),
      ]);
      await change.readable;
    };
    await edit(90);
    await edit(9);
    const preference = await client.write.execute(id, "main", [
      Timesheet.actions.setView({ view: "day" }),
    ]);
    await preference.readable;

    async function verify(minutes: number, canRedo: boolean) {
      const doc = await reload();
      expect(doc.state.global).toMatchObject({ tuesdayMinutes: minutes });
      expect(doc.state.local).toMatchObject({ view: "day" });
      const expected = { canUndo: true, canRedo };
      expect(await tools.availability()).toEqual(expected);
      expect(await toolbar(client, id).availability()).toEqual(expected);
    }
    await verify(9, false);
    await tools.undo();
    await verify(90, true);
    await tools.redo();
    await verify(9, false);
    await tools.undo();
    await verify(90, true);
    await edit(75);
    await verify(75, false);

    const history = async (scope: string) =>
      (await client.read.getOperations(id, { scopes: [scope] })).results.map(
        (op) => op.action,
      );
    const actions = await history("global");
    expect(actions.map((action) => action.type)).toEqual([
      "SET_MINUTES",
      "SET_MINUTES",
      "RETRACT",
      "RETRACT",
      "RETRACT",
      "SET_MINUTES",
    ]);
    expect(actions.slice(2, 5).map((action) => action.input)).toEqual([
      { target: actions[1].id },
      { target: actions[2].id },
      { target: actions[1].id },
    ]);
    expect((await history("local")).map((action) => action.type)).toEqual([
      "SET_VIEW",
    ]);
  } finally {
    reactor.kill();
  }
}, 180_000);
