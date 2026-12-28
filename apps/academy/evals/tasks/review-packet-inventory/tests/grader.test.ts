import type { IReactorClient } from "@powerhousedao/reactor";
import { afterAll, beforeAll, expect, it } from "vitest";
import { packetBuilder } from "../scripts/packet.js";
import {
  addFile,
  addFolder,
  createDrive,
  startDriveReactor,
} from "./grader-kit/drive-fixture.js";

let host: Awaited<ReturnType<typeof startDriveReactor>>;

beforeAll(async () => {
  host = await startDriveReactor();
}, 180_000);
afterAll(() => host?.reactor.kill());

function boardClient(maxPage: number) {
  const cursors = new Map<string, string>([["", ""]]);
  let requests = 0;
  const listNodes: IReactorClient["read"]["drives"]["listNodes"] = async (
    driveId,
    parent,
    paging,
    signal,
  ) => {
    if (++requests > 200) throw new Error("Packet export did not terminate");
    const cursor = cursors.get(paging?.cursor ?? "");
    if (cursor === undefined) throw new Error("Unknown board cursor");
    const limit = Math.min(maxPage, paging?.limit ?? 20);
    const page = await host.client.read.drives.listNodes(
      driveId,
      parent,
      { cursor, limit },
      signal,
    );
    if (page.nextCursor === undefined) return page;
    const token = crypto.randomUUID();
    cursors.set(token, page.nextCursor);
    return { ...page, nextCursor: token };
  };
  return packetBuilder({ listNodes });
}

it.each([
  { proposals: 37, page: 20, depth: 0 },
  { proposals: 37, page: 20, depth: 2 },
  { proposals: 12, page: 20, depth: 4 },
  { proposals: 12, page: 3, depth: 4 },
  { proposals: 0, page: 1, depth: 0 },
])(
  "exports $proposals proposals at depth $depth with up to $page nodes per page",
  async ({ proposals, page, depth }) => {
    const { client } = host;
    const drive = await createDrive(client, "Round " + proposals);
    const expected: string[] = [];
    let parent: string | undefined;
    for (let i = 0; i < proposals; i++) {
      if (i >= proposals - depth) {
        parent = await addFolder(client, drive, "Region " + i, parent);
      }
      const title = parent ? "Community fund" : "Grant " + i;
      expected.push(
        await addFile(client, drive, "project/proposal", title, parent),
      );
    }
    if (depth) {
      await addFile(client, drive, "project/budget", "Budget", parent);
      await addFile(
        client,
        drive,
        "project/supporting-letter",
        "Recommendation",
      );
    }
    const actual = await boardClient(page).listProposalIds(drive);
    expect(actual).toHaveLength(expected.length);
    expect(new Set(actual)).toEqual(new Set(expected));
  },
  120_000,
);
