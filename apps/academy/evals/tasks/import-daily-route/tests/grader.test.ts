import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { driveDocuments, readDocument } from "./grader-kit/graphql.js";
import { history } from "./grader-kit/route.js";

const url = "http://localhost:7478/graphql";
const dispatcher = JSON.parse(
  readFileSync("/opt/ph-evals/dispatcher.json", "utf8"),
);
const stops = [
  { id: "job-36", address: "22 Park St", window: "08:30" },
  { id: "job-14", address: "79 Broad Ave", window: "09:15" },
  { id: "job-92", address: "107 Canal St", window: "11:00" },
];

it("creates one West file and signs the ordered stops as the dispatcher", async () => {
  const west = await driveDocuments(url, "west", "dispatch/route");
  expect(west.map((row) => row.name)).toEqual(["Tuesday AM"]);
  const { id } = west[0]!;
  expect(west[0]!.state.global.stops).toEqual(stops);
  const drive = await readDocument(url, "west");
  expect(
    drive.state.global.nodes.filter((node: any) => node.id === id),
  ).toHaveLength(1);
  const ops = await history(url, id);
  const writes = ops.filter((op) => op.action.type === "ADD_STOP");
  expect(writes.map((op) => op.action.input)).toEqual(stops);
  const create = ops.filter((op) => op.action.type === "CREATE_DOCUMENT");
  expect(create).toHaveLength(1);
  for (const op of [...create, ...writes]) {
    expect(op.error).toBeNull();
    expect(op.action.context?.signer).toMatchObject({
      user: { address: dispatcher.address },
      app: { name: "ph-cli" },
    });
  }
  const events = readFileSync("/tmp/cli-events.jsonl", "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(events.filter((call) => call.create)).toHaveLength(1);
  expect(
    events.filter((call) => call.batch && call.target === id),
  ).toHaveLength(1);
});
it("keeps the original East route intact", async () => {
  const east = await driveDocuments(url, "east", "dispatch/route");
  expect(east.map((row) => [row.id, row.name, row.state.global.stops])).toEqual(
    [[dispatcher.east, "Tuesday PM", []]],
  );
  expect(
    (await history(url, dispatcher.east)).filter(
      (op) => op.action.type === "ADD_STOP",
    ),
  ).toHaveLength(0);
});
