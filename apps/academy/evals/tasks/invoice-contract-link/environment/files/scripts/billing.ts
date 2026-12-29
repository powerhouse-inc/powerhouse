import type { IReactorClient } from "@powerhousedao/reactor";

const citation = "billed-under";

export function billing(client: IReactorClient) {
  return {
    contracts: (invoiceId: string) =>
      client.read.getOutgoingRelationshipEdges(invoiceId, citation),
    relatedInvoices: (contractId: string) =>
      client.read.getIncomingRelationshipEdges(contractId, citation),

    async correctClause(invoiceId: string, contractId: string, clause: string) {
      const link = await client.write.addRelationship(
        invoiceId,
        contractId,
        citation,
        { clause },
      );
      await link.readable;
    },

    async transferCitation(
      invoiceId: string,
      replacementId: string,
      contractId: string,
    ) {
      const link = await client.write.addRelationship(
        replacementId,
        contractId,
        citation,
      );
      await link.readable;
    },
  };
}
