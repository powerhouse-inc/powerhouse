import type { DocumentNode } from "graphql";
import { gql } from "graphql-tag";

export const schema: DocumentNode = gql`
  type BillingRecord {
    id: String!
    reference: String!
  }

  type Query {
    invoice(documentId: String!): BillingRecord!
  }
`;
