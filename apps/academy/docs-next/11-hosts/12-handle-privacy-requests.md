---
title: Handle privacy requests
description: Turn on Switchboard's privacy plugin with `PH_PRIVACY_ENABLED` and `PH_PRIVACY_DEPLOYMENT_SECRET`, list the documents an address appears in with `disclose`, and erase documents with `requestErasure`. Read it to answer a GDPR access or erasure request.
---

# Handle privacy requests

Switchboard's privacy plugin answers access and erasure requests. An access request lists the documents an address or key appears in. An erasure removes whole documents: the reactor deletes what it holds about each one and leaves a signed `PURGE_DOCUMENT` operation in its place, which syncs to every peer that holds the document.

Erasure works on documents, not on people. To erase a person, erase the documents that hold them.

## Turn on the plugin

1. Add the plugin to `runner.plugins` in `hosts/switchboard/host.js`. The scaffold doesn't list it:

   ```js
   plugins: [
     "@powerhousedao/switchboard/plugins/mcp",
     "@powerhousedao/switchboard/plugins/attachments",
     "@powerhousedao/switchboard/plugins/workflows",
     "@powerhousedao/switchboard/plugins/privacy",
   ],
   ```

2. Set the environment:

   ```bash
   PH_PRIVACY_ENABLED=true
   # At least 32 bytes. It keys the hashes in the subject index and the audit log.
   PH_PRIVACY_DEPLOYMENT_SECRET=<random string of 32 or more bytes>
   ```

3. Start Switchboard. It logs `Privacy add-on started: subject index, erasure scheduler`.

A Switchboard without a host file, such as the Docker image, runs the privacy plugin whenever `PH_PRIVACY_ENABLED=true`.

Switchboard refuses to start with privacy on when:

- `PH_PRIVACY_DEPLOYMENT_SECRET` is missing or shorter than 32 bytes.
- Authentication is off. Every caller would administer erasure. Turn on `AUTH_ENABLED` with `ADMINS`.
- The reactor has no signer. Every peer refuses an unsigned purge.

Keep the deployment secret. The index and the audit log store a keyed hash of each address, never the address. Rotating the secret means rebuilding the index.

Run one Switchboard process per database: the erasure scheduler runs in the process.

## Answer an access request

The plugin adds queries and a mutation to `/graphql`. Every field requires a caller whose address is one of Switchboard's admins, and answers `FORBIDDEN` with `Admin access required` to anyone else. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).

```graphql
query {
  disclose(identifier: "0xabc...") {
    subjectHash
    documents { documentId role firstOrdinal lastOrdinal }
    boundSyncRemotes { name collectionId channelType }
    peerManifests { remoteName appKey }
    permissions { table column documentId detail }
    notCovered
  }
}
```

`disclose` matches addresses without regard to case. `notCovered` lists what the answer can't see, such as personal data inside a document's state.

## Erase documents

1. Delete the documents first. `requestErasure` refuses the whole request if any document is still live.
2. Check the plan. It reads only:

   ```graphql
   query {
     erasurePlan(ids: ["<drive-or-document-id>"]) {
       maxPurgeOperations
       items { documentId expandedFrom live operationCount groupReferencers }
     }
   }
   ```

   A drive expands to the documents that were in it and are in no other drive.

3. Request the erasure:

   ```graphql
   mutation {
     requestErasure(ids: ["<drive-or-document-id>"]) {
       requestId
       status
       deadline
       items { documentId status }
     }
   }
   ```

   `deadline` is an optional ISO 8601 timestamp. `allowLarge` names documents with more operations than `maxPurgeOperations` that you accept to purge anyway: a purge is one transaction, and the read models wait for it.

4. Follow it with `erasureRequest(requestId: "...")`. Each item moves from `waiting` to `purging`, `purged` and `erased`, or to `failed`. The request is `complete` when every item is `erased`.

An item waits until every remote that holds the document has acknowledged its deletion, or until the deadline.

## Tune the timings

| Variable | Default | Meaning |
| --- | --- | --- |
| `PH_PRIVACY_DEADLINE_DAYS` | `30` | Days after the request when a purge runs, whether or not peers have caught up. |
| `PH_PRIVACY_MARKER_GRACE_DAYS` | `7` | Days after a purge that Switchboard keeps the remotes and permission rows, while peers receive the purge. |
| `PH_PRIVACY_INTERVAL_MS` | `60000` | How often the scheduler runs. |
| `PH_PRIVACY_PURGE_TIMEOUT_MINUTES` | `15` | Minutes a purge may run without committing before it is queued again. |

## What erasure doesn't reach

- Database backups and point-in-time recovery archives.
- Connect's copies in browsers.
- Attachment bytes that another document still references.
- Processors that ignore deletions.
