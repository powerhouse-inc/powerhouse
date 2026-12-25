import { describe, expect, it } from "vitest";
import { inspectDocumentModelDefinition } from "../../../../definition/index.js";
import { driveDocumentModelModule as drive } from "../../../index.js";
import { HISTORIES, VALID } from "./histories.js";
import { describeHistories, runHistory } from "./run-history.js";

// Recorded from the drive before `defineDocumentModel`. Stored drives hold
// these hashes, so a change here breaks them. Update them in packages/shared
// with `pnpm exec vitest run document-drive/src/tests/contract --update`.
it("records these operations and states", async () => {
  await expect(describeHistories(drive, HISTORIES)).toMatchFileSnapshot(
    "./goldens/histories.txt",
  );
});

it("carries its definition", () => {
  expect(inspectDocumentModelDefinition(drive).kind).toBe("structured");
});

// The guards of a definition accept both of the refused drives.
describe("the drive's own guards", () => {
  const { document } = runHistory(drive, 2, {
    name: "",
    steps: VALID.slice(0, 5),
  });
  const { global } = document.state;
  const withState = (state: object) => ({
    ...document,
    state: { ...document.state, ...state },
  });

  it.each([
    ["accept a valid drive", document, true],
    [
      "refuse a folder without parentFolder",
      withState({
        global: {
          ...global,
          nodes: [{ id: "f1", name: "Reports", kind: "folder" }],
        },
      }),
      false,
    ],
    ["refuse a missing local state", withState({ local: undefined }), false],
  ])("%s", (_, candidate, accepted) => {
    expect(drive.utils.isDocumentOfType(candidate)).toBe(accepted);
  });
});
