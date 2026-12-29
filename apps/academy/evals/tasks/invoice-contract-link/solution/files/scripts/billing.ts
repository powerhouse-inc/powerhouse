import type { IReactorClient } from "@powerhousedao/reactor";

const citation = "billed-under";

export function billing(client: IReactorClient) {
  return {
    contracts: (invoiceId: string) =>
      client.read.getOutgoingRelationshipEdges(invoiceId, citation),
    relatedInvoices: (contractId: string) =>
      client.read.getIncomingRelationshipEdges(contractId, citation),

    async correctClause(invoiceId: string, contractId: string, clause: string) {
      const change = await client.write.updateRelationship(
        invoiceId,
        contractId,
        citation,
        { clause },
      );
      await change.readable;
    },

    async transferCitation(
      invoiceId: string,
      replacementId: string,
      contractId: string,
    ) {
      const { added } = await client.write.moveRelationship(
        invoiceId,
        replacementId,
        contractId,
        citation,
      );
      await added.readable;
    },
  };
}
