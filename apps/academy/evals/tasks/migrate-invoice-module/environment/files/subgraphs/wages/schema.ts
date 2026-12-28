import type { DocumentNode } from "graphql";
import { gql } from "graphql-tag";

export const schema: DocumentNode = gql`
  type WagesRecord {
    id: String!
    department: String!
  }

  type Query {
    payroll(documentId: String!): WagesRecord!
  }
`;
