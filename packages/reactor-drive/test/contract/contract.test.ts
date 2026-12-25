import { expect, it } from "vitest";
import { reactorDriveDocumentModelModule as drive } from "../../src/index.js";
import { HISTORIES } from "./histories.js";
import { describeHistories, runHistory } from "./run-history.js";

// Recorded from the drive before `defineDocumentModel`. Stored drives hold
// these hashes, so a change here breaks them. Update them in this package with
// `pnpm exec vitest run test/contract --update`.
it("records these operations and states", async () => {
  await expect(describeHistories(drive, HISTORIES)).toMatchFileSnapshot(
    "./goldens/histories.txt",
  );
});

// The drive stored these before `defineDocumentModel`.
it.each([
  ["SET_DRIVE_NAME", "global", {}],
  ["SET_DRIVE_ICON", "global", { icon: 5 }],
  ["SET_SHARING_TYPE", "local", { type: "PUBLIC" }],
  ["SET_AVAILABLE_OFFLINE", "local", {}],
])("refuses %s in %s with %j", (type, scope, input) => {
  const { document } = runHistory(drive, 2, {
    steps: [{ type, scope, input }],
  });
  expect(document.operations[scope].at(-1)?.error).toBeDefined();
  expect(document.state).toStrictEqual(drive.utils.createDocument().state);
});
