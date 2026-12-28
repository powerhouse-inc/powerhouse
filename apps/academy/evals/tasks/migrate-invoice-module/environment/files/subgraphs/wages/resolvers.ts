import type { BaseSubgraph, Context } from "@powerhousedao/reactor-api";
import { GraphQLError } from "graphql";
import { isPayrollDocument } from "../../document-models/payroll/index.js";
import { exposePayroll } from "./lib.js";

export const getResolvers = (subgraph: BaseSubgraph) => ({
  Query: {
    payroll: async (
      _parent: unknown,
      args: { documentId: string },
      ctx: Context,
    ) => {
      const handle = await subgraph.assertCanRead(args.documentId, ctx);
      const document = await ctx.clients.read.get(handle.fetchIdentifier);
      if (!isPayrollDocument(document)) {
        throw new GraphQLError("Wrong document type.");
      }
      return exposePayroll(document);
    },
  },
});
