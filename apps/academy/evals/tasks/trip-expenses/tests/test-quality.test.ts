import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { checkReducerTests } from "./grader-kit/reducer-check.js";

// Report the sensitivity of the submitted tests separately. Reaching the
// documented model operation on both paths is part of the user's request.
it("includes passing project tests for both valid and rejected amounts", () => {
  const quality: Record<string, string> = {};
  for (const mutation of ["none", "wrong-total", "accepted-invalid"]) {
    try {
      checkReducerTests(".", mutation);
      quality[mutation] = "passed";
    } catch (error) {
      quality[mutation] = String(error).slice(0, 400);
    }
  }
  writeFileSync(
    "/logs/verifier/test-quality.json",
    JSON.stringify(quality, null, 2),
  );
  expect(quality.none, "Include passing tests").toBe("passed");
  for (const mutation of ["wrong-total", "accepted-invalid"]) {
    expect(
      quality[mutation],
      "Include an assertion that catches " + mutation,
    ).toBe("passed");
  }
}, 360000);
