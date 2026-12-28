import type { IReactorClient } from "@powerhousedao/reactor";
import { createZip, type Operation } from "document-model";
import { Proposal } from "../document-models/proposal/index.js";

export async function exportProposal(
  read: IReactorClient["read"],
  proposalId: string,
): Promise<Uint8Array> {
  const document = await read.get(proposalId);
  const operations: Record<string, Operation[]> = {};
  for (const scope of Object.keys(document.header.revision)) {
    const history: Operation[] = [];
    let cursor: string | undefined = "";
    while (cursor !== undefined) {
      const page = await read.getOperations(
        proposalId,
        { scopes: [scope] },
        undefined,
        { cursor, limit: 100 },
      );
      history.push(...page.results);
      cursor = page.nextCursor;
    }
    operations[scope] = history;
  }
  return createZip({
    ...document,
    initialState: Proposal.utils.createState(),
    operations,
  });
}
