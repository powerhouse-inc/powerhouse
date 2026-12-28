import { prepareFixture } from "./grader-kit/workflow-fixture.js";
import { CORE_PIECE_VERSION } from "@powerhousedao/reactor-workflow";
import { afterAll, expect, it, vi } from "vitest";
import { BoardRegister, Proposal } from "../document-models/index.js";
import { registerActions } from "../grants/workflow.js";
import { workflowHost } from "./grader-kit/workflow-host.js";

let host: Awaited<ReturnType<typeof workflowHost>>;
let registerId: string;
let workflowId: string;

prepareFixture(async () => {
  host = await workflowHost("proposal", "board-register");
  expect(
    host.server.modelManifest().map((entry) => entry.documentType),
  ).toEqual(
    expect.arrayContaining(["grants/proposal", "grants/board-register"]),
  );
  registerId = await host.create("grants/board-register");
  const actions = registerActions({
    registerId,
    reactorConnectionId: await host.localConnection(),
    pieceVersion: CORE_PIECE_VERSION,
  });
  workflowId = await host.create("powerhouse/workflow", actions);
}, 180_000);

afterAll(async () => {
  await host?.close();
}, 60_000);

it("records the original proposal submissions and no other edits or register writes", async () => {
  expect((await host.client.get(workflowId)).state.global).toMatchObject({
    status: "ENABLED",
  });
  const expected = [];
  const actions = Proposal.actions;
  for (const number of ["P-741", "R-004"]) {
    const proposalId = await host.create("grants/proposal", [
      actions.editDraft({ title: `Draft ${number}` }),
    ]);
    await host.apply(proposalId, [actions.setName(`Grant ${number}`)]);
    await host.apply(proposalId, [actions.bookmark({ section: "budget" })]);
    await host.apply(registerId, [
      BoardRegister.actions.submit({ number: `agenda-${number}` }),
    ]);
    const submit = actions.submit({ number });
    await host.apply(proposalId, [submit]);
    const history = await host.client.getOperations(proposalId);
    const operation = history.results.find((op) => op.action.type === "SUBMIT");
    expect(operation).toBeDefined();
    const submittedAt = operation!.timestampUtcMs;
    expected.push({ proposalId, number, submittedAt });
    await vi.waitFor(
      async () => {
        const runs = await host.runs(workflowId);
        expect(
          runs.some(
            (run) =>
              run.status === "SUCCEEDED" &&
              (run.triggerPayload as { documentId: string }).documentId ===
                proposalId,
          ),
        ).toBe(true);
      },
      { timeout: 25_000, interval: 150 },
    );
  }
  const register = await host.client.get(registerId);
  expect(register.state.global).toEqual({
    entries: expected,
    lastAgenda: "agenda-R-004",
  });
  const runs = await host.runs(workflowId);
  expect(runs).toHaveLength(2);
  for (const { proposalId, number, submittedAt } of expected) {
    expect(runs).toContainEqual(
      expect.objectContaining({
        status: "SUCCEEDED",
        triggerKind: "document-event",
        triggerPayload: expect.objectContaining({
          documentId: proposalId,
          action: { type: "SUBMIT", input: { number } },
          operation: expect.objectContaining({ timestampUtcMs: submittedAt }),
        }),
      }),
    );
  }
}, 100_000);
