import type { DocumentNode } from "graphql";
import { gql } from "graphql-tag";

export const schema: DocumentNode = gql`
  type LibraryBook {
    title: String!
    author: String!
  }

  type Query {
    books(documentId: String!): [LibraryBook!]!
  }
`;
