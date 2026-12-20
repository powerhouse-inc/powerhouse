# `@powerhousedao/reactor-group`

`packages/reactor-group` · published · v6.2.3-dev.9

---

## Purpose

Ships the **`PHGroup` document model** (`powerhouse/reactor-group`) — a platform
document type whose state is a list of member addresses.

Package description: *"Platform document model for groups of member addresses,
referenced by `{ group }` principals in the auth scope."*

It exists because of the auth scope design (`docs/specs/auth-scope.md`). Grants in a
document's `auth` scope apply to **principals**, and one kind of principal is
`{ group: string }` — a `PHGroup` document id. To decide whether an action is
allowed, the reactor must fold that group document's membership. So group
membership is itself an event-sourced document, synced and replayed like any other.

---

## Functionality

This is a **document-model package**, not a library — the same shape a user's own
Vetra package has.

```
document-models/
  document-models.ts        # registry of models this package exports (codegen)
  index.ts                  # codegen
  upgrade-manifests.ts      # codegen
  reactor-group/
    index.ts                # materializes the family: ReactorGroup, ReactorGroupV1,
                            # reactorGroupUpgradeManifest
    upgrades/index.ts       # the upgrade manifest (one version, no upgrades)
    v1/
      definition.ts         # defineDocumentModel: id, name, global state schema
      errors.ts             # ph.error declarations
      modules/group.ts      # the four operations and their reducers
      index.ts              # reactorGroupV1 = the version with its modules
      tests/
```

The model is written with `defineDocumentModel` (code-first). There is no
`reactor-group.json`, generated `gen/` folder, hooks or compat layer: callers
use the model API, such as `ReactorGroup.actions.addMember`,
`ReactorGroup.reducer`, `ReactorGroup.utils` and `DocumentOf<typeof ReactorGroup>`.

Every reducer refuses an action whose scope is not `global`. The runtime
reduces an operation into the scope it declares, whatever scope the action
names, so without the check a membership action stored under `local` would
change the global member list.

Exports: `.` (`documentModels`, `upgradeManifests`, plus everything from
`document-models/index.js`), `./document-models` and `./document-models/*`.

`powerhouse.manifest.json` declares exactly one document model,
`powerhouse/reactor-group`, and no editors, apps, processors or subgraphs.

The model is a one-version family (`v1/`, `upgrades/index.ts`); a later version
would be added to the family in `reactor-group/index.ts` with an upgrade in the
manifest.

### The invariant that shapes it

From the auth-scope spec:

> On a `PHGroup` document, `INITIALIZE_AUTH` and `SET_GRANT` reject any grant whose
> principal is `{ group }`. That is, **a group's auth scope cannot reference other
> groups.**

The auth reducer checks the document's own type, so the check is deterministic on
every replica. This prevents reference cycles and keeps group-reference following
non-recursive — which is what lets the decision model's `groups` projection stay one
layer deep.

---

## Test infrastructure

- **Runner:** Vitest, `vitest --run`. `ph-cli generate all` regenerates the
  `document-models/` aggregator files.
- **Scale:** 3 test files:

| Location | File | Covers |
|---|---|---|
| `document-models/reactor-group/v1/tests/` | `document-model.test.ts` | The model's identity and declared operations, checked against the `groupDocumentType` and membership action types in `@powerhousedao/shared` |
| | `group.test.ts` | Every operation, its errors, and the refusal of non-global actions |
| `test/` | `reactor-group.integration.test.ts` | The model running inside a **real reactor** with a p256 signer (hence the `@powerhousedao/reactor` devDependency) |

`static-x.json` / `static-x-baseline.json` are present — the package participates in
the repo's static comment checks.

---

## How it is used

Depends on: `@powerhousedao/shared`, `document-model`. Dev:
`@powerhousedao/reactor`.

```mermaid
graph TD
    dm["document-model"] --> rgroup["reactor-group"]
    rgroup --> rmcp["reactor-mcp"]
    rgroup --> rapi["reactor-api"]
    rgroup --> sb["apps/switchboard"]
    rgroup -.devDep.-> phvp["powerhouse-vetra-packages"]
    reactor["reactor/src/decision/"] -. "folds PHGroup state to<br/>resolve group principals" .-> rgroup
```

| Consumer | Why |
|---|---|
| `reactor-api` | Registers the model so the server can fold group documents during auth decisions |
| `apps/switchboard` | Same, at the app level |
| `reactor-mcp` | Exposes group management as MCP tools |
| `powerhouse-vetra-packages` | devDependency — bundles it for the browser |

### Related reading

- `docs/specs/auth-scope.md` — the design. Sections on Groups, Groups and
  Synchronization, and the decision model's `groups` projection.
- `packages/reactor/src/decision/` — where `{ group }` principals are actually
  evaluated, including `group-reevaluation-trigger.ts` in `src/core/` and the
  `017_create_group_references` storage migration.
