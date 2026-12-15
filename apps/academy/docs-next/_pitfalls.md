# Pitfalls

False claims these pages have made, with the correct fact and where to check it. The writer reads this file before it drafts a page, and the verifier proposes new entries. ph-cli skips files whose names start with `_`, so this file doesn't ship.

A false claim with a fixed form, such as a code pattern, a quoted message or a flag value, is a check instead: a rule in `apps/academy/verify/checks/pitfalls.ts`, or a rule of the command check in `verify/checks/cli.ts`. `pnpm verify` then fails any page that repeats it. This file keeps the claims no pattern can catch.

Each entry gives the claim, the fact, and the source at the time the entry was written. Check the source again before you rely on an entry, because the code may have changed since. When a fix lands and the claim becomes true, delete the entry.

## Get started

- **Claim:** `reactor.port`, `studio.port` and `vetra.connectPort` default to values derived from the project name.
  **Fact:** only `ph init` derives them, when it writes `powerhouse.config.json`. A key that is missing later falls back to `4001`, `3000` or `3001`. `PH_SWITCHBOARD_PORT` and `PH_VETRA_CONNECT_PORT` override the file.
  **Source:** `packages/shared/clis/args/vetra.ts:23-41`, `packages/shared/clis/constants.ts:33-45`.

## Document models

- **Claim:** `errorName` and `errorCode` are never stored; a document read back keeps only `error`.
  **Fact:** that holds for the reactor's operation store, so for `client.get`, `getOperations`, GraphQL and sync. On a base-reducer 2 document, such as one from `utils.createDocument()`, the reducer's in-memory document and a `.phd` export keep all three. A base-reducer 3 document records only `error`, even in memory.
  **Source:** `packages/reactor/src/storage/kysely/types.ts:23`, the stored operation row, which has `error` and no `errorName` or `errorCode`; `packages/shared/document-model/reducer.ts:740`, the base-reducer 3 path, which records only `error`.

## Documents and drives

- **Claim:** the sync page tells the reader how to handle failed operations, but stops at "they move to the dead letter and the status becomes `ERROR`".
  **Fact:** recovery exists. `requeueDeadLetter` and `clearDeadLetter` are on the sync manager, the browser proxy and the admin Inspector ops. No GraphQL mutation requeues or clears a dead letter.
  **Source:** `packages/reactor/src/sync/interfaces.ts:364`, `:370`.
- **Claim:** an action the document's policy denies is stored, its job reaches `READ_READY`, and the caller gets an outcome of kind `denied`.
  **Fact:** a submitted action that the policy denies fails its whole job with `AuthorizationDeniedError`, and nothing is stored. `dispatch` gives `onErrors` a `JobFailedError`. Only an operation that arrives by sync, or one already stored, is stored as denied.
  **Source:** `packages/reactor/src/executor/simple-job-executor.ts:2081-2092`, `:3070-3087`.

## Subgraphs

- **Claim:** `ph generate subgraph --name todo-list` refuses the kebab name of a project document model.
  **Fact:** the name check reads only legacy `<dir>/<dir>.json` models, so for a `defineDocumentModel` model it exits 0 and writes the subgraph. Switchboard refuses the clash at startup. This is a code bug; until it is fixed, don't promise the generator's refusal.
  **Source:** `packages/vetra/codegen/subgraph-type-lint.ts:95-98`, `packages/codegen/src/utils/syntax-getters.ts:124`.

## Connect

- **Claim:** `navigate({ to: "/orders" })` in a route example.
  **Fact:** Connect's route types are generated from the routes the project defines. A route no page creates fails `tsc` with TS2322. Navigate to a route the same page or an earlier one creates.
  **Source:** in a `ph init` project, add the example to an editor, then run `pnpm tsc`.

## Hosts

- **Claim:** every Switchboard boolean environment variable is on only when `true`.
  **Fact:** `PH_WORKFLOWS_ENABLED` also takes `1` and `0`.
  **Source:** `apps/switchboard/src/config/from-env.ts:494`.
- **Claim:** a Switchboard plugin can count drives in `onDrivesReady`.
  **Fact:** under `ph run`, declared drives were seeded after that hook, so a fresh host logged `Serving 0 drive(s)`. Check the seeding order in the runner before an example depends on it.
  **Source:** `packages/host-core/src/drives.ts:11`, `clis/ph-run/src/runners/switchboard.ts:560`.

## Switchboard API

- **Claim:** `executeAsync` returns the job at once and leaves `result` empty.
  **Fact:** the resolver reads the job status again after it submits, so a fast job comes back `WRITE_READY` with `result` filled in. Follow it with `jobStatus(jobId:)` until `status` is `READ_READY` or `FAILED`.
  **Source:** `packages/reactor-api/src/graphql/reactor/resolvers.ts:1242-1249`.

## Legacy and migration

- **Claim:** `ph migrate --document-models` prints one of three results per model.
  **Fact:** it crashed with `Cannot read properties of undefined (reading 'members')` when the project had a `.ph-generation/` folder, which `SKIPPED_DIRS` doesn't list. This is a code bug.
  **Source:** `clis/ph-cli/src/services/project-files.ts:15`.
