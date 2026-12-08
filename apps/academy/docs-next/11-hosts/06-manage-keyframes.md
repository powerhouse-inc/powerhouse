---
title: Manage keyframes
description: Set how often the reactor writes a keyframe and how many it keeps per document with `reactor.keyframes` or `PH_KEYFRAMES`, and preview, clean up and reclaim the space of old keyframes on a running Switchboard with `ph keyframes`. Read it when Switchboard's store grows, or before you change the keep rules.
---

# Manage keyframes

A keyframe is a stored copy of a document's state at one revision. The reactor reads a document from its latest keyframe and replays only the operations after it. Without configuration, the reactor writes a keyframe every 10 revisions and keeps them all, so a long-lived document's keyframes can outgrow its operations.

## Set the keep rules

Add `reactor.keyframes` to `powerhouse.config.json`:

```json
{
  "reactor": {
    "keyframes": {
      "default": { "interval": 10, "keep": 3 },
      "types": {
        "acme/invoice": { "keep": 10 },
        "acme/log": { "interval": 50, "keep": 1 }
      }
    }
  }
}
```

| Field | Meaning |
| --- | --- |
| `default` | The rule for every document type that `types` doesn't name. |
| `types` | Rules by exact document type, over `default`. |
| `interval` | Write a keyframe every `interval` revisions. A whole number from 1 up. Default 10. |
| `keep` | Keyframes kept per document stream, newest first. A whole number from 1 up, or `null` to keep all. Default `null`. |

A rule takes the fields it leaves out from the level below it. The reactor reads the rules when it starts, so restart Switchboard after a change.

## Override the rules for a deployment

`PH_KEYFRAMES` holds the same object as JSON and replaces `reactor.keyframes` whole:

```bash
PH_KEYFRAMES='{"default":{"keep":2}}' ph run switchboard
```

A host file can set the same object as `config.switchboard.storage.keyframes`. Switchboard refuses to start on malformed JSON or an unknown key, and names the problem.

## Clean up old keyframes

New rules apply to keyframes the reactor writes from then on. `ph keyframes` removes the keyframes that already exceed the rules, on a running Switchboard. It needs:

- Switchboard started with `INSPECTION_ADMIN_ENABLED=true`, which serves the `inspection-admin` subgraph.
- An admin's bearer token, passed with `--token`. The token's address must be one of Switchboard's admins. See [Check the caller in a subgraph](../06-subgraphs/04-authorization.md).

The steps:

1. Preview what a clean-up removes. It only reads:

   ```bash
   ph keyframes preview --token <token>
   ```

   The report lists the keyframes, what a clean-up would remove, and the totals by reason, by document type, and for the largest streams.

2. Run the clean-up. It removes the keyframes past each type's `keep`, and every keyframe of a deleted document:

   ```bash
   ph keyframes clean --yes --token <token>
   ```

   It works in small statements beside live traffic and prints its progress. Running it again is safe.

3. Give the space back to the disk. The table only shrinks after a reclaim, which rewrites it:

   ```bash
   ph keyframes reclaim --yes --token <token>
   ```

   On PGlite, the store answers nothing while the reclaim runs. On Postgres, the command prints what to run by hand.

A clean-up never changes a document. A later read that misses a keyframe replays from the operations, so it costs time on cold reads.

## Follow or stop a run

- `ph keyframes status` shows the latest run and reclaim since Switchboard started.
- `ph keyframes cancel` stops a running clean-up after its current statement.

`ph keyframes` talks to `http://localhost:<reactor.port>/graphql` by default. For another Switchboard, pass its GraphQL endpoint with `--url`, such as `--url https://switchboard.example.com/graphql`. `--json` prints the result as JSON.
