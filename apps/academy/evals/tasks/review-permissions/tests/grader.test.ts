// @vitest-environment happy-dom
import type { ActionCandidate } from "@powerhousedao/reactor";
import { cleanup, act, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Proposal } from "../document-models/proposal/index.js";
import Editor from "../editors/proposal-editor/editor.js";
import { editorSession } from "./grader-kit/client-editor.js";

afterEach(cleanup);

const denied = "Observers can read this proposal only";
const revoked = "Your review assignment has expired";
const button = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: "Approve" });

async function panel(check: "allow" | "deny" | "unsupported") {
  const doc = Proposal.utils.createDocument();
  const id = doc.header.id;
  let permitted = check !== "deny";
  const gate = Promise.withResolvers<void>();
  const session = editorSession(Proposal, [doc], {
    beforeWrite: (target, actions) => {
      if (
        target !== id ||
        !permitted ||
        actions.some((a) => a.type !== "APPROVE")
      ) {
        return Promise.reject(new Error(revoked));
      }
      return Promise.resolve();
    },
  });
  const evaluateActions = vi.fn(
    async (target: string, branch: string, candidates: ActionCandidate[]) => {
      await gate.promise;
      const allowed =
        check === "allow" &&
        target === id &&
        branch === "main" &&
        candidates.length === 1 &&
        candidates[0]?.scope === "global" &&
        candidates[0]?.type === "APPROVE";
      return {
        allAllowed: allowed,
        anyAllowed: allowed,
        anyDenied: !allowed,
        allDenied: !allowed,
        evaluations: [
          allowed
            ? { decision: "allow" }
            : { decision: "deny", reason: denied },
        ],
      };
    },
  );
  Object.assign(session.store, {
    renown: { status: "initial", on: () => () => {} },
    reactorClientModule:
      check === "unsupported" ? undefined : { client: { evaluateActions } },
  });
  const { user } = await session.mount(Editor);
  if (check !== "unsupported") {
    await waitFor(() => expect(evaluateActions).toHaveBeenCalled());
    expect(button().disabled).toBe(true);
    await user.click(button());
    expect(session.writes).toHaveLength(0);
    await act(() => {
      gate.resolve();
      return gate.promise;
    });
  }
  return {
    user,
    writes: session.writes,
    revoke: () => {
      permitted = false;
    },
    approved: () => session.saved(id).state.global.approved,
  };
}

it("shows the reason and blocks writes for observers", async () => {
  const ui = await panel("deny");
  expect(await screen.findByText(denied, { exact: false })).toBeTruthy();
  expect(button().disabled).toBe(true);
  await ui.user.click(button());
  expect(ui.writes).toHaveLength(0);
  expect(ui.approved()).toBe(false);
});

it.each(["allow", "unsupported"] as const)(
  "saves one approval when the check is %s",
  async (mode) => {
    const ui = await panel(mode);
    await waitFor(() => expect(button().disabled).toBe(false));
    await ui.user.click(button());
    expect(await screen.findByText("Approved")).toBeTruthy();
    expect(ui.writes).toHaveLength(1);
    expect(ui.approved()).toBe(true);
  },
);

it("keeps the proposal pending when the write is refused after an allow", async () => {
  const ui = await panel("allow");
  await waitFor(() => expect(button().disabled).toBe(false));
  ui.revoke();
  await ui.user.click(button());
  expect(await screen.findByText(revoked, { exact: false })).toBeTruthy();
  expect(ui.writes).toHaveLength(1);
  expect(ui.approved()).toBe(false);
  expect(screen.getByText("Pending")).toBeTruthy();
  expect(screen.queryByText("Approved")).toBeNull();
});
