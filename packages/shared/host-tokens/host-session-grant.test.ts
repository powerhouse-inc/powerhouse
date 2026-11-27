import { describe, expect, it } from "vitest";
import {
  hostSessionDaysProblem,
  hostSessionGrantProblem,
  hostSessionLabelProblem,
} from "./host-session-grant.js";

/* What every signer of a host session's credential checks before it signs
   (F3e part 2): the lifetime and the label, whatever the switchboard said. */

describe("a host session's days", () => {
  it("are a whole number from 1 to 30", () => {
    for (const days of [1, 7, 30]) {
      expect(hostSessionDaysProblem(days), String(days)).toBeUndefined();
    }
    for (const days of [0, 31, 36500, 1.5, -1, Number.NaN, "30", undefined]) {
      expect(hostSessionDaysProblem(days), String(days)).toMatch(
        /a whole number of days from 1 to 30/,
      );
    }
  });
});

describe("a host session's label", () => {
  it("is short and printable, without spaces around it, and no did", () => {
    for (const label of ["billing", "ci script", "x".repeat(64)]) {
      expect(hostSessionLabelProblem(label), label).toBeUndefined();
    }
    for (const label of [
      "",
      " billing",
      "billing ",
      "x".repeat(65),
      "did:key:zX",
      "bill\ning",
      "bill\u0000ing",
      42,
      undefined,
    ]) {
      expect(hostSessionLabelProblem(label), String(label)).toMatch(
        /breaks the label rules/,
      );
    }
  });
});

describe("a grant a signer signs", () => {
  it("has both in the rules", () => {
    expect(hostSessionGrantProblem({ label: "ci", days: 30 })).toBeUndefined();
    expect(hostSessionGrantProblem({ label: "ci", days: 36500 })).toMatch(
      /36500 days/,
    );
    expect(hostSessionGrantProblem({ label: "did:x", days: 7 })).toMatch(
      /label rules/,
    );
  });
});
