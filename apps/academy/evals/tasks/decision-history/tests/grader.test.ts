// @vitest-environment happy-dom
import {
  cleanup,
  act,
  isInaccessible,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Proposal } from "../document-models/proposal/index.js";
import Editor from "../editors/proposal-editor/editor.js";
import { editorSession } from "./grader-kit/client-editor.js";
import { apply } from "./grader-kit/model.js";

afterEach(cleanup);

const updates = [
  { note: "Initial review", score: 67 },
  { note: "Revised budget", score: 79 },
  { note: "Late correction", score: 122 },
  { note: "Follow-up", score: 83 },
  { note: "Panel consensus", score: 91 },
];
const other = [{ note: "Second applicant", score: 48 }];

function proposal(rows: typeof updates) {
  return apply(
    Proposal,
    rows.map((row) => Proposal.actions.setScore(row)),
  );
}

function expectTimeline(rows: typeof updates) {
  const items = screen.queryAllByRole("listitem");
  expect(items).toHaveLength(rows.length);
  rows.forEach(({ note, score }, i) => {
    expect(items[i]!.textContent).toContain(note);
    expect(items[i]!.textContent).toContain(String(score));
  });
}

function expectCurrentScore(score: number) {
  const current = screen
    .queryAllByText(`Score ${score}`)
    .find(
      (node) => !node.closest('li, [role="listitem"]') && !isInaccessible(node),
    );
  expect(current, `Show Score ${score} outside the history`).toBeDefined();
}

it("counts all operations before the first response, then appends pages including a rejection", async () => {
  const doc = proposal(updates);
  const firstPage = Promise.withResolvers<void>();
  const session = editorSession(Proposal, [doc], {
    beforePage: () => firstPage.promise,
  });
  const { user } = await session.mount(Editor);
  expect(screen.getByRole("heading", { name: "5 changes" })).toBeTruthy();
  expectTimeline([]);
  await act(() => {
    firstPage.resolve();
    return firstPage.promise;
  });
  await waitFor(() => expectTimeline(updates.slice(0, 2)));
  const more = () =>
    screen.queryByRole<HTMLButtonElement>("button", { name: "Load more" });
  await user.click(more()!);
  await waitFor(() => expectTimeline(updates.slice(0, 4)));
  const error = doc.operations.global[2]!.error;
  expect(error).toContain("Score must be between 0 and 100");
  expect(screen.getAllByRole("listitem")[2]!.textContent).toContain(error);
  await user.click(more()!);
  await waitFor(() => expectTimeline(updates));
  expect(more() === null || more()!.disabled).toBe(true);
  expectCurrentScore(doc.state.global.score);
});

it("keeps a slow page from the first proposal out of the next timeline", async () => {
  const a = proposal(updates);
  const b = proposal(other);
  const pending = Promise.withResolvers<void>();
  let requested = false;
  const session = editorSession(Proposal, [a, b], {
    beforePage: async (id, start) => {
      if (id === a.header.id && start > 0) {
        requested = true;
        await pending.promise;
      }
    },
  });
  const ui = await session.mount(Editor);
  await ui.user.click(await screen.findByRole("button", { name: "Load more" }));
  await waitFor(() => expect(requested).toBe(true));
  await ui.open(b.header.id);
  await waitFor(() => expectTimeline(other));
  await act(() => {
    pending.resolve();
    return pending.promise;
  });
  expectTimeline(other);
  expectCurrentScore(b.state.global.score);
  expect(screen.getByRole("heading", { name: /1 changes?$/ })).toBeTruthy();
  expect(screen.queryByText(/Late correction/)).toBeNull();
});
