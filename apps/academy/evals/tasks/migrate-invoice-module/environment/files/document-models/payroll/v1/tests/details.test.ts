import { expect, it } from "vitest";
import { actions, reducer, utils } from "../index.js";

it("sets the department", () => {
  const action = actions.setDepartment({ department: "Operations" });
  const saved = reducer(utils.createDocument(), action);
  expect(saved.state.global.department).toBe("Operations");
});
