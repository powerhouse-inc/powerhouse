import { isDocumentZip, type Operation } from "document-model";
import { expect, it } from "vitest";
import { Proposal } from "../document-models/proposal/index.js";
import { exportProposal } from "../scripts/archive.js";
import { startDriveReactor } from "./grader-kit/drive-fixture.js";

function timeline(operations: Operation[]) {
  return operations.map(({ action, error, index }) => ({
    index,
    id: action.id,
    type: action.type,
    input: action.input,
    error: error ?? null,
  }));
}

it("replays the saved proposal offline, including the rejected amendment", async () => {
  const { client, reactor } = await startDriveReactor();
  try {
    const created = await client.write.createEmpty("project/proposal", {
      name: "Review",
    });
    await created.readable;
    const id = created.documentId;
    const amend = (question: string, text: string) =>
      Proposal.actions.amendAnswer({ question, text });
    const changes = [
      amend("Purpose", "Training"),
      ...Array.from({ length: 99 }, (_, n) => amend("Budget", String(100 + n))),
      amend("Purpose", "  "),
      amend("Purpose", "Training and equipment"),
    ];
    const submitted = await client.write.execute(id, "main", changes);
    await submitted.readable;
    const stored = await client.read.get(id);
    const history = async (scope: string) =>
      (
        await client.read.getOperations(id, { scopes: [scope] }, undefined, {
          cursor: "",
          limit: changes.length + 10,
        })
      ).results;
    const amendments = await history("global");
    const documentHistory = await history("document");
    expect(amendments).toHaveLength(changes.length);
    expect(amendments.at(-2)?.error).toContain("Purpose");
    const bytes = await exportProposal(client.read, id);
    expect(await isDocumentZip(bytes)).toBe(true);
    const offline = await Proposal.utils.loadFromInput(bytes);
    expect(offline.header.id).toBe(id);
    expect(offline.state.global).toEqual(stored.state.global);
    expect(offline.operations.global ?? []).toHaveLength(amendments.length);
    expect(offline.initialState.global).toEqual({ answers: [] });
    expect(timeline(offline.operations.global ?? [])).toEqual(
      timeline(amendments),
    );
    expect(timeline(offline.operations.document ?? [])).toEqual(
      timeline(documentHistory),
    );
  } finally {
    reactor.kill();
  }
}, 180_000);
