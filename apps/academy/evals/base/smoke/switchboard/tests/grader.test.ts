// Smoke grader of the live Switchboard (grader-kit/switchboard.ts): starts the
// project's Switchboard, writes two reading lists to it, and runs the agent's
// script for the second. On 6.4, createDocument runs `ph-cli mutate` twice per
// document, about 10 seconds each, so the test allows 3 minutes.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";
import { createDocument } from "./grader-kit/graphql.js";
import {
  PROJECT_DIR,
  startSwitchboard,
  type LiveSwitchboard,
} from "./grader-kit/switchboard.js";

const type = ReadingList.documentModel.global.id;
const addBook = (title: string, author: string) => ({
  type: "ADD_BOOK",
  input: { id: title.toLowerCase(), title, author },
});

let switchboard: LiveSwitchboard;
beforeAll(async () => {
  switchboard = await startSwitchboard();
}, 240_000);
afterAll(() => switchboard?.stop(), 30_000);

describe("scripts/list-books.ts", () => {
  it("prints the books of the list it is given", async () => {
    const url = switchboard.graphqlUrl;
    await createDocument(url, {
      type,
      drive: "powerhouse",
      name: "Winter",
      actions: [addBook("Emma", "Jane Austen")],
    });
    const summer = await createDocument(url, {
      type,
      drive: "powerhouse",
      name: "Summer",
      actions: [
        addBook("Dune", "Frank Herbert"),
        addBook("Ulysses", "James Joyce"),
      ],
    });
    expect(summer.state.global.books).toHaveLength(2);

    const { stdout } = await promisify(execFile)(
      "node",
      ["scripts/list-books.ts", url, summer.id],
      { cwd: PROJECT_DIR },
    );
    expect(JSON.parse(stdout)).toEqual([
      { title: "Dune", author: "Frank Herbert" },
      { title: "Ulysses", author: "James Joyce" },
    ]);
  }, 180_000);
});
