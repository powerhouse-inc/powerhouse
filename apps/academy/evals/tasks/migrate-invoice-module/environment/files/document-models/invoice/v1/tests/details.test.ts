import { expect, it } from "vitest";
import { actions, reducer, utils } from "../index.js";

it("sets the reference", () => {
  const action = actions.setReference({ reference: "Operations" });
  const saved = reducer(utils.createDocument(), action);
  expect(saved.state.global.reference).toBe("Operations");
});
