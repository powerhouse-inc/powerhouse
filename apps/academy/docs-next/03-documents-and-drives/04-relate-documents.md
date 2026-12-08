---
title: Relate documents
description: Link one document to another with a typed relationship, change or move the link, and read the documents or edges on either side. Read it when documents need to point at each other outside a drive's folders.
---

# Relate documents

A relationship is a directed link from a source document to a target document. It has a type and optional metadata. The reactor stores it as an operation in the source document's `document` scope, and the `document-indexer` read model keeps the graph of all links. Use relationships for links such as an invoice that references a contract.

Drives use the type `"child"` for the link from a drive to each of its files. A cascading delete follows `"child"` links. Pick another type for your own links, such as `"references"`, unless the target belongs to the source the way a file belongs to its drive.

The examples run in a subgraph mutation. A relationship write changes the source, so check write access on the source. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).

## Add a relationship

`write.addRelationship(sourceIdentifier, targetIdentifier, relationshipType, metadata?, branch?, signal?)` adds the link:

```ts
const linked = await request.clients.write.addRelationship(
  invoice.fetchIdentifier,
  contract.fetchIdentifier,
  "references",
  { section: "4.2" },
);
await linked.readable;
```

Adding a link that already exists changes nothing, metadata included. The handle's document is the source.

## Change the metadata

`write.updateRelationship(sourceIdentifier, targetIdentifier, relationshipType, metadata, branch?, signal?)` replaces the link's metadata. Pass `null` to clear it. The link keeps its creation time. The call throws `RelationshipNotFoundError` before it submits anything when the link doesn't exist.

## Remove or move a relationship

- `write.removeRelationship(sourceIdentifier, targetIdentifier, relationshipType, branch?, signal?)` removes the link.
- `write.moveRelationship(oldSourceIdentifier, newSourceIdentifier, targetIdentifier, relationshipType, branch?, signal?)` moves a link to a new source. It removes the link from the old source and adds it to the new one. It returns `{ removed, added }`, one write handle each. The removal has finished when the call returns. The addition has only been accepted, so wait for `added.readable`.

Deleting a document also removes the links that point at it. See [Delete a document](05-delete-a-document.md).

## Read relationships

The read client answers from either side of a link. Each read returns a page, takes `view`, `paging` and `signal`, and takes a `consistencyToken` last.

| Method | Returns |
| --- | --- |
| `getOutgoingRelationships(sourceIdentifier, relationshipType, ...)` | The target documents of the source's links of that type. |
| `getIncomingRelationships(targetIdentifier, relationshipType, ...)` | The source documents of the links of that type that point at the target. |
| `getOutgoingRelationshipEdges(sourceIdentifier, relationshipType?, ...)` | The source's links, of every type when you omit the type. |
| `getIncomingRelationshipEdges(targetIdentifier, relationshipType?, ...)` | The links that point at the target. |

The document reads return documents. The edge reads return the links themselves, each with `sourceId`, `targetId`, `relationshipType`, `metadata`, `createdAt` and `updatedAt`. Use the edges when you need the metadata.

```ts
const edges = await request.clients.read.getOutgoingRelationshipEdges(
  handle.fetchIdentifier,
  "references",
);
const sections = edges.results.map((edge) => edge.metadata?.section);
```

`getIncomingRelationships(documentId, "child")` returns the documents that hold the document as a child, such as the drive it is in.

## Where else relationships are available

- In Connect, the client from `useReactorClient()` has no relationship methods. `getFullReactorClient()` from `@powerhousedao/reactor-browser` has them.
- A processor reads them through `module.read`, or walks the graph through `module.getReadModel("document-indexer")`, which also finds paths and ancestors. See [Create a processor](../07-processors/02-create-a-processor.md).
- Switchboard serves them over GraphQL. See [Write documents over GraphQL](../12-switchboard-api/06-write-documents-over-graphql.md) and [Read documents over GraphQL](../12-switchboard-api/02-read-documents-over-graphql.md).
