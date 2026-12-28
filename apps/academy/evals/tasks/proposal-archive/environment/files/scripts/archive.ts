import type { IReactorClient } from "@powerhousedao/reactor";
import { createZip } from "document-model";

export async function exportProposal(
  read: IReactorClient["read"],
  proposalId: string,
): Promise<Uint8Array> {
  return createZip(await read.get(proposalId));
}
