import { createZip } from "document-model";
import { expect, it } from "vitest";
import { Proposal } from "../document-models/proposal/index.js";
import { viewer } from "../scripts/viewer.js";

it("reopens two independent positions and shares just the title edit", async () => {
  const { actions, reducer, utils } = Proposal;
  expect(actions.setLastSection).toBeTypeOf("function");
  expect(actions.clearLastSection).toBeTypeOf("function");
  const controls = viewer(actions);
  const fresh = utils.createDocument();
  expect(fresh.state.local.lastSection).toBeNull();
  expect(fresh.state.global.sections).toEqual(["summary", "impact", "costs"]);
  const first = reducer(fresh, controls.open("impact"));
  const second = reducer(structuredClone(fresh), controls.open("summary"));

  for (const doc of [first, second]) {
    expect(doc.state.global).toEqual(fresh.state.global);
    expect(doc.header.revision.global).toBe(fresh.header.revision.global);
    expect(doc.operations.global).toEqual(fresh.operations.global);
    expect(doc.header.revision.local).toBe(1);
    expect(doc.operations.local.map((op) => op.action.type)).toEqual([
      "SET_LAST_SECTION",
    ]);
  }

  const firstStore = await createZip(first);
  const secondStore = await createZip(second);
  const reopened = await utils.loadFromInput(firstStore);
  expect(reopened.state.local.lastSection).toBe("impact");
  const rename = actions.setTitle({ title: "Community workshops" });
  const mine = reducer(reopened, rename);
  const theirs = reducer(await utils.loadFromInput(secondStore), rename);
  expect(mine.state.local.lastSection).toBe("impact");
  expect(theirs.state.local.lastSection).toBe("summary");
  expect(mine.state.global).toEqual({
    ...fresh.state.global,
    title: "Community workshops",
  });
  expect(theirs.state.global).toEqual(mine.state.global);

  const cleared = await utils.loadFromInput(
    await createZip(reducer(mine, controls.clear())),
  );
  expect(cleared.state.local.lastSection).toBeNull();
  expect(cleared.header.revision.local).toBe(2);
  expect(cleared.operations.local.map((op) => op.action.type)).toEqual([
    "SET_LAST_SECTION",
    "CLEAR_LAST_SECTION",
  ]);
  expect(cleared.state.global).toEqual(theirs.state.global);
  expect(cleared.header.revision.global).toBe(1);
  expect(cleared.operations.global.map((op) => op.action.id)).toEqual([
    rename.id,
  ]);
  expect(theirs.state.local.lastSection).toBe("summary");
  expect(theirs.header.revision.local).toBe(1);
});
