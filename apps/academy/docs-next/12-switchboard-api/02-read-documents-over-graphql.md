---
title: Read documents over GraphQL
description: Find and read documents, their operations, their relationships and a drive's nodes through Switchboard's reactor subgraph at `/graphql/r`. Read it when a client outside the project reads documents.
---

# Read documents over GraphQL

The reactor subgraph at `/graphql/r` reads and writes documents of every document model. This page covers reads. To create and change documents, see [Write documents over GraphQL](06-write-documents-over-graphql.md). It is also part of the supergraph at `/graphql`. Send each request as a `POST` with a JSON body of `query` and `variables`. See [Switchboard endpoints](01-switchboard-endpoints.md).

A document field takes the document's id or its slug, in an argument such as `idOrSlug` or `documentIdOrSlug`. Each field checks the caller with Switchboard's authorization policy. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).

## Find documents

`findDocuments` lists the documents of a type, the children of a parent, or both:

```graphql
query FindInvoices($type: String, $paging: PagingInput) {
  findDocuments(search: { type: $type }, paging: $paging) {
    items {
      id
      name
      documentType
      lastModifiedAtUtcIso
    }
    hasNextPage
    cursor
  }
}
```

With the variables `{ "type": "acme/invoice", "paging": { "limit": 20 } }`, it returns the first 20 invoices. Pass the returned `cursor` in `paging` for the next page. `search.parentId` lists the documents under a parent, such as a drive.

## Read a document

`document` returns the document and the ids of its children. `state` is a JSON object with a key per scope:

```graphql
query ReadDocument($id: String!) {
  document(idOrSlug: $id) {
    document {
      id
      name
      documentType
      state
      revisionsList {
        scope
        revision
      }
    }
    childIds
  }
}
```

`view: { scopes: ["global"] }` limits the state to the scopes you name.

`documentOperations` reads the operations of a document, filtered by `scopes`, `actionTypes`, `sinceRevision` or a time range:

```graphql
query ReadOperations($id: String!) {
  documentOperations(filter: { documentIdOrSlug: $id, scopes: ["global"] }, paging: { limit: 50 }) {
    items {
      index
      timestampUtcMs
      error
      action {
        type
        input
      }
    }
    hasNextPage
    cursor
  }
}
```

An operation whose reducer threw has an `error`. See [Operation errors](../02-document-models/05-operation-errors.md).

## List a drive's folders and files

`driveNodes` lists the nodes of a drive by the drive's id. Without `parentFolder`, it lists every node. With `parentFolder: null`, it lists the root level:

```graphql
query DriveFiles($driveId: ID!) {
  driveNodes(driveId: $driveId, kind: FILE) {
    results {
      ... on DriveFileNode {
        id
        name
        documentType
        parentFolder
      }
    }
    hasMore
    nextCursor
  }
}
```

`driveNode` reads one node. `driveDescendants` reads a node and every node under it.

## Read relationships

`documentOutgoingRelationships` returns the documents a source document links to by one `relationshipType`, and `documentIncomingRelationships` the documents that link to a target. Their `…Edges` forms return the edges themselves, with `metadata`, `createdAt` and `updatedAt`, and take every type when you leave out `relationshipType`. A drive links to its documents with the type `child`. See [Relate documents](../03-documents-and-drives/04-relate-documents.md).
