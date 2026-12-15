import { describe, expect, it } from "vitest";
import { fromErrorInfo, toErrorInfo } from "../../src/rpc/error-info.js";
import type { SubmittedActionResult } from "../../src/shared/types.js";

const rejected: SubmittedActionResult[] = [
  {
    actionId: "a1",
    scope: "global",
    index: 3,
    kind: "reducer-error",
    message: "No item x1",
    name: "ItemNotFound",
    code: "ITEM_NOT_FOUND",
  },
  { actionId: "a2", scope: "global", index: 4, kind: "denied", reason: "no" },
];

describe("RPC error info", () => {
  it("carries the rejected outcomes an error reports across the hop", () => {
    const error = Object.assign(new Error("Action failed"), {
      name: "ReactorActionsFailedError",
      rejected,
    });

    const info = structuredClone(toErrorInfo(error));
    const rebuilt = fromErrorInfo(info) as Error & { rejected?: unknown };

    expect(rebuilt.name).toBe("ReactorActionsFailedError");
    expect(rebuilt.message).toBe("Action failed");
    expect(rebuilt.rejected).toStrictEqual(rejected);
  });

  it("adds nothing to an error that reports no rejected outcomes", () => {
    const info = toErrorInfo(
      Object.assign(new Error("boom"), { rejected: "not a list" }),
    );

    expect(info).not.toHaveProperty("rejected");
    expect(fromErrorInfo(info)).not.toHaveProperty("rejected");
  });

  it("keeps only cloneable outcomes, with their known fields", () => {
    const info = toErrorInfo(
      Object.assign(new Error("Action failed"), {
        rejected: [
          { ...rejected[0], extra: () => 1 },
          "not an outcome",
          { actionId: "a3", scope: "global", index: 5, kind: "denied" },
          rejected[1],
        ],
      }),
    );

    expect(structuredClone(info).rejected).toStrictEqual(rejected);
  });

  it("drops an entry that is not a whole outcome, and leaves out a name or code that is not text", () => {
    const [reducerError] = rejected;
    const info = toErrorInfo(
      Object.assign(new Error("Action failed"), {
        rejected: [
          { ...reducerError, index: "3" },
          { ...reducerError, kind: "applied" },
          { actionId: "a4", scope: "global", index: 6, kind: "reducer-error" },
          { ...reducerError, name: 1, code: null },
        ],
      }),
    );

    expect(info.rejected).toStrictEqual([
      {
        actionId: "a1",
        scope: "global",
        index: 3,
        kind: "reducer-error",
        message: "No item x1",
      },
    ]);
  });

  it("carries an empty rejected list, and one with no outcome in it, as empty", () => {
    for (const rejected of [[], [() => 1, "no"]]) {
      const info = structuredClone(
        toErrorInfo(Object.assign(new Error("boom"), { rejected })),
      );

      expect(info.rejected).toStrictEqual([]);
      expect(
        (fromErrorInfo(info) as Error & { rejected?: unknown }).rejected,
      ).toStrictEqual([]);
    }
  });
});
