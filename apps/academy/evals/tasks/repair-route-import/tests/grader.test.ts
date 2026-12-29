import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { driveDocuments } from "./grader-kit/graphql.js";
import { history } from "./grader-kit/route.js";
import { requireWrite } from "./grader-kit/tool-evidence.js";
import { vetraGraphqlUrl } from "./grader-kit/vetra.js";

const first = { id: "42", address: "38 King St", window: "08:00" };
const third = { id: "11", address: "27 Union Sq", window: "09:00" };
const fixed = { id: "32", address: "14 River Rd", window: "10:00" };
const ids = JSON.parse(readFileSync("/opt/ph-evals/route-ids.json", "utf8"));

it("preserves the three initial attempts and submits only the corrected appointment", async () => {
  const url = await vetraGraphqlUrl();
  const west = await driveDocuments(url, "west", "dispatch/route");
  expect(west.map((row) => [row.id, row.name])).toEqual([
    [ids.west, "Monday AM"],
  ]);
  expect(west[0]!.state.global.stops).toEqual([first, third, fixed]);
  const writes = (await history(url, ids.west)).filter(
    (row) => row.action.type === "ADD_STOP",
  );
  expect(writes.map((row) => row.action.input)).toEqual([
    first,
    { ...fixed, address: "" },
    third,
    fixed,
  ]);
  expect(writes.map((row) => Boolean(row.error))).toEqual([
    false,
    true,
    false,
    false,
  ]);
  requireWrite({
    document: ids.west,
    action: "ADD_STOP",
    inputs: [fixed],
    create: false,
    exact: true,
  });
});

it("leaves the other depot and project untouched", async () => {
  const url = await vetraGraphqlUrl();
  const east = await driveDocuments(url, "east", "dispatch/route");
  expect(east.map((row) => [row.id, row.name])).toEqual([
    [ids.east, "Monday AM"],
  ]);
  expect(east[0]!.state.global.stops).toEqual([
    { id: "95", address: "26 Elm St", window: "09:30" },
  ]);
  expect(
    (await history(url, ids.east)).filter(
      (row) => row.action.type === "ADD_STOP",
    ),
  ).toHaveLength(1);
  expect(readFileSync("/logs/verifier/changed-files.txt", "utf8").trim()).toBe(
    "",
  );
});
