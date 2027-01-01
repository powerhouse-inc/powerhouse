# Release Changelog

## Unreleased breaking change — document model indexes replace `defineIndexSubgraph`

Declare [an index on a document model](apps/academy/docs-next/02-document-models/10-add-an-index.md) to maintain a lookup as documents change. Use `defineIndex` for queries across models and `schema.indexQueries` in a `Subgraph` class to [publish an approved field](apps/academy/docs-next/06-subgraphs/07-publish-an-index.md). Check the declaration with `ph model check --json`.

This build removes `defineIndexSubgraph`, `assertIndexAccessComplete` and their helper types from `@powerhousedao/reactor-api`. An old package importing them will fail to load. Keep that package on its previous host while you [migrate its fields](apps/academy/docs-next/13-legacy-and-migration/05-migrate-index-subgraphs.md).

1. Run `ph migrate --subgraphs --dry-run --json` at the package root. Save the previous schema, operations and expected responses for each caller.
2. Supply the replacement and fixtures with `--index-mappings`. Review the diff and both parity checks in a fresh preview. Apply that plan with `--expect-plan` and the reviewed digest. Resolve any `PH-INDEX-MIGRATION-REQUIRED` result before cutover.
3. [Upgrade writers and validate the new projection](docs/specs/document-model-indexes/implementation.md#deployment-checklist). Approve each remote route and check access with the intended callers before switching traffic.

Before upgrading, run `ph migrate --dry-run`. [Migration checks model and index paths](docs/document-model-discovery.md#rules) before installing dependencies or writing files. Move relative runtime imports into the package or import the dependency by its installed name. Use `import type` or `export type` for dependencies needed only at compile time. Keep generated legacy folders separate from authored models.

**Release order.** Publish this removal only after a [compatibility release](docs/specs/document-model-indexes/graphql.md#deployment-sequence) has shipped the deprecation warning and migration path. Earlier versions of `ph migrate` skipped these packages.

## 🚀 **Unreleased** — `ph generate` no longer writes legacy document models and legacy subgraphs

Codegen now only scaffolds. You write a document model with `defineDocumentModel`, a subgraph as a class that extends `Subgraph`, and a new model version in code. `ph generate` creates the first files with `--name`, and keeps the exports and the manifest up to date.

### ⚠️ `ph generate` refuses legacy input

A legacy document model has a `<name>.json` specification or a `gen/` folder. A legacy subgraph extends `BaseSubgraph` but not `Subgraph`. When a command needs one, it changes no file, exits with 1 and names it:

```
ph generate no longer supports legacy document models and subgraphs, so nothing was written. This project has: document-models/todo, subgraphs/search.
Convert them with `ph migrate --document-models --subgraphs`, then run this command again.
```

- `ph generate document-model` and `ph generate subgraph`, with `--dir` for a legacy directory or with `--all` in a project that has one
- `ph generate subgraph --name`, for the name of a legacy subgraph. It used to restore the subgraph's missing files
- `ph generate editor`, for the document type of a legacy document model

You can still create a new document model, editor, subgraph, processor or app beside legacy code.

✅ **What to do:** commit your work, run `ph migrate` to upgrade the project, then `ph migrate --document-models --subgraphs` (add `--dry-run` to see the changes first). The converter still reads the `<name>.json` specification, or the generated code when that file is gone. Until you convert them, installed and local legacy document models and subgraphs load and run as before.

### ⚠️ `ph migrate` leaves legacy code as it is

`ph migrate` without flags regenerated `gen/`. It now updates the packages, the project files, the exports and the manifest, leaves legacy document models and subgraphs unconverted, and prints a warning that names them. In their `tests/` folders it only changes old imports of `generateMock` to `document-model/mock`. The entries below that say `ph generate` or `ph migrate` regenerates a legacy document model describe 6.3.

### ⚠️ `ph generate all` is removed

It regenerated every module at once, and codegen now only scaffolds. `--name` registers what it creates.

✅ **What to do:** after you delete, rename or copy a module's directory, run `ph generate <kind> --all` for that kind, such as `ph generate editor --all`. For the files in `hosts/`, run `ph generate hosts`. After you add `ai/tools.ts`, export it from the project's `index.ts` yourself: `export { aiTools } from "./ai/tools.js";`. `ph migrate` still does all of this in one run, except for the files of an existing `hosts/`. Remove `ph generate all` from your scripts and CI.

### ⚡ `--dir` and `--all` update exports

For current document models, subgraphs, editors, processors and apps, these options work as before, and their help text now says what they do. `ph generate document-model --dir <name>` now also takes a model written with `defineDocumentModel`. It refused one before.

### ⚠️ Removed exports of `@powerhousedao/codegen`

A tool that generated models or subgraphs from a specification has no replacement here. Scaffold with `modelGeneration.scaffoldDocumentModel` and `generateSubgraph`, and convert with `ph migrate`.

- `@powerhousedao/codegen`: `CodeGeneratorOptions`, `CodegenOperation`, `CommonMakeEditorComponentArgs`, `DeclarationManager`, `DirectoryManager`, `DocumentModelDocumentTypeMetadata`, `DocumentModelFileMakerArgs`, `DocumentModelModuleFileMakerArgs`, `DocumentModelStateValidationResult`, `DocumentModelVariableNames`, `EditorVariableNames`, `GenerateDocumentModelArgs`, `GenerateSubgraphOptions`, `GenerationContext`, `ImportManager`, `ImportSpec`, `PHProjectDirectories`, `ReducerGenerator`, `TSMorphCodeGenerator`, `assertNoReservedOperationNames`, `generateAll`, `generateDocumentModel`, `generateDocumentModelZodSchemas`, `generateFromFile`, `generateTypesAndZodSchemasFromGraphql`, `getDateLikeFieldNames`, `getInputFieldNames`, `getMockOverrideFieldNames`, `loadDocumentModel`, `scalars`, `scalarsValidation`, `validateDocumentModelState`
- `/file-builders`: `CommonMakeEditorComponentArgs`, `DocumentModelDocumentTypeMetadata`, `DocumentModelFileMakerArgs`, `DocumentModelModuleFileMakerArgs`, `DocumentModelVariableNames`, `EditorVariableNames`, `GenerateDocumentModelArgs`, `MigrationPlan`, `ScopeFill`, `buildMigrationPlan`, `fillToTsLiteral`, `operationHasEmptyInput`, `operationHasInput`, `tsMorphGenerateDocumentEditor`, `tsMorphGenerateDocumentModel`, `tsMorphGenerateSubgraph`
- `/name-builders`: `getActionInputName`, `getActionInputTypeNames`, `getActionType`, `getActionTypeName`, `getDocumentModelDirName`, `getDocumentModelSpecByVersionNumber`, `getDocumentModelVariableNames`, `getEditorVariableNames`, `getLatestDocumentModelSpec`, `getLatestDocumentModelSpecVersionNumber`
- `/templates`: `ModuleError`, `customSubgraphResolversTemplate`, `customSubgraphSchemaTemplate`, `documentEditorEditorFileTemplate`, `documentModelDocumentSchemaFileTemplate`, `documentModelDocumentTypeTemplate`, `documentModelGenActionsFileTemplate`, `documentModelGenControllerFileTemplate`, `documentModelGenCreatorsFileTemplate`, `documentModelGenIndexFileTemplate`, `documentModelGenReducerFileTemplate`, `documentModelGenTypesTemplate`, `documentModelGenUtilsTemplate`, `documentModelHooksFileTemplate`, `documentModelIndexTemplate`, `documentModelModuleFileTemplate`, `documentModelOperationModuleActionsFileTemplate`, `documentModelOperationsModuleCreatorsFileTemplate`, `documentModelOperationsModuleErrorFileTemplate`, `documentModelOperationsModuleOperationsFileTemplate`, `documentModelOperationsModuleTestFileTemplate`, `documentModelPhFactoriesFileTemplate`, `documentModelRootActionsFileTemplate`, `documentModelSchemaIndexTemplate`, `documentModelSrcIndexFileTemplate`, `documentModelSrcUtilsTemplate`, `documentModelTestFileTemplate`, `documentModelUtilsTemplate`, `getModuleExportType`, `makeOperationImportNames`, `makeOperationsImports`, `makeTestCaseForOperation`, `resolveModuleErrors`, `subgraphIndexFileTemplate`, `subgraphLibFileTemplate`, `upgradeManifestTemplate`, `upgradeTransitionTemplate`
- `/utils`: `DocumentModelStateValidationResult`, `GENERATE_MOCK_MODULE_SPECIFIER`, `GENERATE_MOCK_NAME`, `assertNoReservedOperationNames`, `buildObjectLiteral`, `buildStringLiteral`, `documentModelDocumentTypeMetadata`, `getAllImportModuleSpecifiers`, `getDocumentTypeMetadata`, `getInitialStates`, `getObjectLiteral`, `getObjectProperty`, `getPreviousVersionSourceFile`, `hasGenerateMockImport`, `previousVersionPath`, `updateVersionedImports`, `validateDocumentModelState`

Some exports stay but changed. `modelGeneration.generateDocumentModel` and `modelGeneration.generateAll` are gone. `modelGeneration.generateAllDocumentModels` now returns the current document models as `{ id, name }` in `documentModels`, and no longer returns `declaredDocumentModels`. `generateSubgraph` no longer takes options. `documentEditorModuleFileTemplate` and `makeEditorModuleFile` write only a drive app's `module.ts` and take no document types.

`document-model/tooling` no longer exports `modelDeclarationFiles`, which only the generator used.

The packages `@graphql-codegen/*`, `@graphql-tools/merge` and `graphql-codegen-typescript-validation-schema` are no longer dependencies of codegen.

---

## 🚀 **Unreleased** — operations without `input`, and stricter model types

### ✨ An operation that takes no input leaves `input` out

In a `defineDocumentModel` model:

```typescript
clearItems: global({
  reduce(state) {
    state.items = [];
  },
}),
```

`actions.clearItems()` creates the action, with `{}` as its input. The model is stored and served exactly as with `input: ph.input({ fields: {} })`, which still works.

**Packages for 6.3 and 6.4.** A 6.3 host refuses a whole package that holds such an operation. A package that must run on both writes `ph.input({ fields: {} })` and gives `document-model` a peer range that covers both. A package that leaves `input` out raises that peer to 6.4.

### ✨ GraphQL callers can leave out an input that needs no values

A model's own mutations now take `input: X! = {}` when `{}` is a valid input: when no field is required, or each required one has a default. Calls that send `input`, and clients that declare `$input: X!`, work as before. Leaving `input` out is the same as sending `{}`, so the fields' defaults apply. `null` is refused, as before. A 6.3 host still requires the argument, so a client of both sends `input: {}`.

### ⚠️ State fields and `initialValue` no longer take `undefined`

An optional state field is now `T | null`, at every depth. It was `T | null | undefined`, so a reducer could store `undefined` where every host serves `null`. Only the types change: stored documents and reducers run as before. Code that puts `undefined` into the state stops compiling. Add `?? null`:

| Stops compiling | Write |
| --- | --- |
| `state.name = input.name`, when `name` is optional or has a default | `state.name = input.name ?? null` |
| `state.items.push({ id: input.id, label: input.label })` | `label: input.label ?? null` |
| `state.current = { ...item, label: input.label }` | `label: input.label ?? null` |
| `state.city = input.address?.city` | `input.address?.city ?? null` |
| `state.current = state.items.find(...)`, or the result of `pop()`, `at(-1)` or `Map.get()` | `state.items.find(...) ?? null` |
| `state.tags = input.tags`, when the list's items are optional | `state.tags = input.tags?.map((tag) => tag ?? null) ?? null` |
| `if (input.name !== null) state.name = input.name` | `if (input.name != null) state.name = input.name` |
| `state.name = undefined`, `delete state.name` | `state.name = null` |
| `const name: typeof state.name = input.name` | `input.name ?? null` |
| `let found: typeof state.current;`, read before it is set | `let found: typeof state.current = null;` |
| A state built with `undefined`, for example in an `upgradeReducer`, or from a type whose fields are optional or `Maybe` | `name: value ?? null` |
| A hand-written state type with `name: string \| null \| undefined`, passed as the model's state | `name: string \| null` |

A document saved before a field existed can still lack it, and so can one whose model left the field out of `initialValue`. An editor or a reducer that reads such a field keeps comparing with `!= null`.

### ⚠️ The creator of an operation without fields takes no argument

`actions.clearItems` accepted any object, so `onClick={actions.clearItems}` recorded the click event as the input. It is now a type error, for operations that leave `input` out and for those with `input: {}`. Write `onClick={() => dispatch(actions.clearItems())}`. The same goes for `ids.map(actions.clearItems)`.

### ⚠️ `setSlug` and `noop` are reserved operation names

`SET_SLUG` and `NOOP` are actions of the platform. An operation named `setSlug` never ran its reducer, and one named `noop` ran it only in documents on base-reducer 1 and 2. `defineDocumentModel` now refuses both names, and a package that holds one stops loading. Rename the operation. A `NOOP` action that a document already stores then no longer changes its state, so send the renamed action to a document that needs the change. `ph model check` reports both names in a legacy model too.

### ⚡ `reduce` gets the exact action

Inside `addItem`, `action.type` is `"ADD_ITEM"` and `action.scope` is the operation's scope. Both were `string`.

---

## 🚀 **Unreleased** — the drive models use `defineDocumentModel`, and an action must name its operation's scope

`powerhouse/document-drive` and `powerhouse/reactor-drive` are now written with `defineDocumentModel`. Stored drives, their history and the served GraphQL schemas keep working. Upgrade Connect and its Switchboard together, so that both apply the rules below.

### ⚠️ An action that names another scope than its operation is refused

Each operation belongs to one scope. An action that named another one could change the state of the scope it named.

- `execute`, `executeAsync`, `executeBatch`, `mutateDocument` and `mutateDocumentAsync` refuse it with `BAD_USER_INPUT`, for every document model, and store nothing. They can't check the scope while the document is still being created, before its model is loaded, or when the same batch upgrades the document. The reactor then decides, by the next rule.
- A model written with `defineDocumentModel` stores it with an error and doesn't change its state. This covers actions that reach the reactor another way, such as sync, and actions a document already stores.

`ph mutate` sends `global` unless told otherwise, so an operation of the local scope needs `--scope local`. In a workflow, an entry of a document step's action list also defaults to `global`, so give it `"scope": "local"`. The folder operations of `reactor-drive` (`ADD_FOLDER`, `UPDATE_FOLDER` and `REMOVE_FOLDER`) still take any scope.

### ⚠️ `reactor-drive` validates its inputs

`powerhouse/reactor-drive` accepted any input. Its action creators now throw on an invalid one, and an invalid action is stored with an error and doesn't change the drive.

The rule also applies to the actions a drive already stores. Connect's sharing dialog wrote such an action: it sent `{ type }`, where `reactor-drive` takes `{ sharingType }`, so the drive lost its sharing type. The dialog and `setDriveSharingType` now send the right field. An affected drive shows its previous sharing type again once its state is computed again, usually at the next change in that scope. If ten or more changes in that scope followed the action, the drive can stay without a sharing type. To repair a drive, set the value again:

```bash
ph mutate <drive> SET_SHARING_TYPE --scope local --input '{"sharingType":"LOCAL"}'
```

The sharing type is only shown in the interface. It doesn't decide who can open a drive.

### ⚠️ `reactorDriveStateReducer` is removed

`@powerhousedao/reactor-drive` no longer exports it. Use `reactorDriveDocumentReducer`, which takes the document and an action.

### 🐛 Drive files with folders or child documents open

Loading or importing the file of a drive with folders or child documents failed. It now works, and an imported `reactor-drive` keeps its folders. The child documents aren't inside a drive file, so an import doesn't restore them.

### ⚡ Smaller changes in the drives

- A new drive starts at document version 1. It was 0. Both use version 1 of the model.
- `loadFromInput` of a drive refuses a file written by a later version of the model.
- `isStateOfType` and `isDocumentOfType` of the `reactor-drive` module refuse a state whose `name` is missing or isn't a string.
- In the stored models of both drives, an operation without a description, reducer or template holds `null`. It held `""`.
- `@powerhousedao/reactor-mcp` no longer exports `latestSpecification`. Use `moduleSpecification` from `@powerhousedao/shared/document-model`, which returns the specification of the module's own version.
- An app that uses the drives, the reactor, `reactor-browser` or the design system, and doesn't use `document-model` itself, grows by 30 to 45 KB (gzip). Connect doesn't grow.

---

## 🚀 **Unreleased** — `ph generate agent`, the agent scaffolder

`ph generate agent --name <name>` writes the stub of one agent into a project: the files a `Cli` host needs to run a Mastra agent, with placeholders where the spec-driven generator later fills in the real content from an Agent document. The agent id is the kebab-case name (`^[a-z][a-z0-9-]*$`, refused otherwise with the pattern shown). It writes the agent's factory `agents/<name>.agent.ts` (refused when it exists), its instruction stub `agents/agent-profiles/<name>.md`, an entry in `agents/profiles.json` (merged by name; a taken name is refused) and in the manifest's new `agents` list; and, once per project, the Cli `cli/index.ts` (its `prompts.agents` come from `profiles.json`, the one profile list), the assembly `agents/agent.ts` (where hand code lives: memory, workspace, logging, extra tools) and the host `hosts/agent/host.js` (`@powerhousedao/clint/cli-runner` over the running switchboard). `--role sub` writes a sub-agent without memory or workspace of its own, and `--parent <agent>` adds it to the parent's `agents` record by key, or says what to paste when the record is not found and writes nothing. `--all` re-syncs `profiles.json` and the manifest from the `agents/*.agent.ts` files and rewrites no agent file. The new `agent` feature adds the Mastra peers (`@mastra/core`, `@mastra/memory`, `@mastra/libsql`, `@mastra/mcp`) to package.json beside the `cli` feature's `@powerhousedao/clint`, and installs them unless `--skip-install`. `ph build` builds the Cli; `ph run agent` runs it in the terminal, `ph run agent build` compiles the profiles. The factory reads its model from `PH_AGENT_MODEL` (default `openrouter/anthropic/claude-sonnet-4.6`, an OpenRouter router id like the other hosts') and the key from `OPENROUTER_API_KEY`; `ph migrate` re-syncs the agents too.

✨ **New:** `@powerhousedao/codegen` exports the agent templates (`agentCliTemplate`, `agentAssemblyTemplate`, `agentFactoryTemplate`, `agentProfileTemplate`, `agentHostTemplate` over `AgentTemplateArgs`, a superset of the Agent document's state) and the builders `generateAgent` and `generateAllAgents`, so the spec-driven generator writes the same files. `@powerhousedao/clint/mastra` exports `mastraModelConfig`. The manifest schema takes an optional `agents: [{ id, name }]` list.

✅ **What to try:** in a project, `ph generate agent --name main`, then `ph generate agent --name helper --role sub --parent main`; read `agents/main.agent.ts`; `pnpm build`; with a switchboard running, `ph run agent build` and `ph run agent`.

---

## 🚀 **Unreleased** — agent specifications in Vetra Studio

A sixth Specify kind: an **Agent** document (`powerhouse/agent`) describes one agent a package will run: who it is (name, agent id `^[a-z][a-z0-9-]*$`, role, description, image), which model it uses (id, provider, API-key variable), what it is told (ordered markdown instruction sections), which tools and skills it may use (tool patterns, skill ids), which sub-agents it delegates to, and how it runs (memory, workspace, max steps). A sub-agent is its own Agent document with the role **Sub-agent**; a main agent's Sub-agents section picks them from the drive and gives each a key, the delegation tool `agent-<key>`. **Confirm** checks completeness (a name, a valid agent id, an instruction section, a description for a sub-agent) and says what is missing; **Reopen** sets Draft again. Nothing is generated from the document yet: when the code generation resumes it is the source for a `Cli` host's `prompts.agents`, `agents/agent-profiles/*.md` and `agents/agent.ts`, or a `mastra-runner` host. The reference page is [Agent specifications](https://academy.vetra.io/academy/Reference/HostsAndRunners/AgentSpecifications).

✨ **New:** `@powerhousedao/vetra` ships the model (`document-models/agent-module`, the package's first model declared with `defineDocumentModel`, beside its legacy document models) and the editor `agent-editor`. The Specify stage of the explorer gets the row **Agent**, filed under `specify/agents`, and Connect's generic drive hides the type from its create list like the other builder kinds. The Studio agent and the `spec-*` commands learn the type with the next `vetra-cli` release.

🐛 **Fixed:** a `Cli` one-shot command (`ph run <host> -- read-doc <id>`) now takes an id that starts with `-` as its positional argument, as the Cli's shell already did; one base64url document id in 64 starts so, and the one-shot parser refused it as an unknown option.

✅ **What to try:** in Vetra Studio, open Specify, click **+**, pick **Agent**, fill it in, add a second Agent with the role Sub-agent, reference it from the first, and **Confirm** both.

---

## 🚀 **Unreleased** — access tokens in Connect's settings

Connect's **Settings, Access Tokens** lists, makes and withdraws your access tokens (host session tokens) at a switchboard Connect is configured for, where that switchboard issues them. A new token runs the switchboard's device grant (`client_id=connect`), shows what you allow, and is approved in place: by this browser's pseudonym, by the server that serves the page for a page signed in by link (`ph dev`, `ph vetra`), or on the switchboard's own page with Renown, with a Renown that signs the token's label (below). The token is shown once, with a `curl` example. Connect takes a switchboard only when the issuer its OAuth metadata names is a plain http(s) URL on the origin Connect reaches it at (RFC 8414 3.3; one that is not is left out, with a warning in the console), and a token only in the `phs_<id>_<secret>` form; the `curl` example single-quotes the URL and the token, and is not shown for anything else.

✨ **New:** the server that serves Connect on your computer answers `POST __ph/approve { hostUrl, userCode, sessionDid, label, days }` with the page's bearer, as `__ph/renew` does: it reads the grant from the switchboard, approves only for a switchboard the served config names, and signs the session's credential with your pseudonym. It takes only grants whose client says it is Connect (`client_id=connect`), but that is hygiene, not protection: any client may say so. What binds a token to its switchboard is the label (below). While it runs, any code on Connect's origin can ask it for a token, so it prints a line as it signs, `Signing access token "<label>" for <switchboard> (<n> days)`, before the switchboard has the credential, then the outcome (`Approved access token …`, or `Not approved: …` with the switchboard's answer): the sign outside the page, also for a switchboard that keeps the credential and answers an error. Signed out on a hosted Connect, the tab shows the consent before this browser's pseudonym is made, enrolled or signed in, which now happens at Approve. The endpoint reads the grant outside the identity's queue (a slow switchboard holds no sign-in, renewal or unlock), follows no redirect, and reads no switchboard answer past 64 KB. On `__ph/renew`, `__ph/unlock` and `__ph/approve` wrong passwords are counted per page session: each slows the next try (429 `slow-down`), and five refuse more (429 `too-many-tries`) until the page signs in again by a link. Tries still running count too, so of many sent at once at most five reach the key; a sign-in code's password tries count the same way. A page signs in only by a credential recorded as a page's (`source: "browser"`): a host session labelled `connect`, which a local switchboard records in the same data folder, does not pass as one. A switchboard takes `device/deny` from the client that started the grant, from any origin, with its `device_code`: Connect's Cancel now drops a pending grant, and withdraws an approved one whose token it never collected. The signer decides what it signs: every signer of a host session's credential (this endpoint, a browser's pseudonym, `ph token approve`) refuses days outside 1 to 30 and a label outside the label rules, whatever the switchboard says, and so does a pseudonym's own `issueSessionCredential` (`@renown/sdk/identity`), whoever calls it, and `__ph/approve` refuses (`grant-changed`) when the switchboard now describes the grant otherwise than the page showed it (`sessionDid`, `label`, `days`). The tab shows a grant only as the switchboard's issuer it found, and refuses one whose `host` names another (`other-host`), as `__ph/approve` does. `ph token approve` prints a host's fields, and `ph token list --url` its rows, without control or format characters. A host builds its issuer from `PUBLIC_URL` as a URL writes it (lower case, no default port or trailing slash), so a switchboard whose `PUBLIC_URL` is written `HTTPS://SB.example.com:443` is no longer left out of the tab. `ph mcp` keeps an MCP client's session label within the label rules. reactor-browser exports the page's side (`discoverAccessTokenHosts`, `createAccessTokenService`, `useAccessTokens`), and `connectConfigSwitchboards` (`@powerhousedao/shared/host-tokens`) names the switchboards a Connect config is set up for.

⚠️ **Changed (6.4 dev channel): a host session's label names its host.** A host appends its own authority (`host[:port]` of its issuer) to the label of every grant it makes: `<label> · <authority>`, such as `billing · sb.example.com`. That full label is what the person signs, what `ph_label`, `oauth/sessions`, `ph token list` and the operations' `app.name` carry, and what Renown's console is sent. A label a client asks for may not hold `·` (`invalid_request`). A host refuses a credential whose label does not end in its own authority. Every pseudonym signer (`__ph/approve`, a browser's pseudonym, `ph token approve`) refuses a label naming another host than the one it read the grant from, naming both, so a configured switchboard that relays another host's grant gets nothing from a pseudonym. That binding covers the pseudonym signers only: with a Renown login, Renown signs and the switchboard builds the console link, so the person must check that Renown's console names the switchboard they meant and the token's label. A switchboard's name in a label is `host[:port]`, without the scheme or a path: one origin is one trust domain (two switchboards under path prefixes of one origin share a name; give each its own host name, as Vetra Cloud does per tenant). Without `PUBLIC_URL` a host names itself by a loopback request's `Host`, so a process on the same computer can choose the port a label names: set `PUBLIC_URL` on a host others reach. Connect opens a switchboard's consent page (`verification_uri_complete`) only on that switchboard's origin, and so does `ph token create`. `ph token withdraw` and `--replace` take a label as asked (`billing`) as well as whole. A session approved before this keeps its label. `LocalSignInHostGrant` carries the switchboard's `authority`, and `BrowserIdentity.credentialFor` takes the switchboard's `host`.

⚠️ **Changed (6.4 dev channel): a Renown login approves a host session only with a Renown that signs the token's label.** A host no longer takes Renown's own `renown-app` label, from any path. Anyone with the user code can drive the console poll a host starts at `device/renown` (`device/pending` hands out the nonce, and a server sends any `Origin`), and renown.id before its console change signs `renown-app` without a click: another host could get a token for a grant it started itself. Such a credential is now refused and the grant denied with the reason: the token endpoint answers `access_denied` with `ph_refused: true` and the reason, and the consent page shows it. Until the Renown a switchboard uses signs the asked label (renown.id's console change), a Renown login approves with a pseudonym instead; Connect's tab, the consent page, `ph token create`, `ph token approve` and the `/mcp` sign-in say so.

⚠️ **Changed (6.4 dev channel): the label rules match Renown's console.** A grant's whole label, `<label> · <host>`, is at most 64 characters, what Renown's console shows: a host refuses a longer `ph_label`, naming how many characters fit on it, and cuts a default label (the client id, a registered client's name) to fit. A label holds no control, format or line-break character (`\p{Cc}`, `\p{Cf}`, `\p{Zl}`, `\p{Zp}`: C1 controls, zero-width and bidi characters included) and no character that looks like the separator `·` (U+0387, U+2022, U+2219, U+22C5, U+30FB, U+FF65), and every signer checks the same rules. A host refuses control and format characters in `client_id`, and drops them from a registered client's name.

✨ **New: a host re-checks its credential records at Renown in the background.** A host answers a recorded credential (`.ph/credentials/`, a login's, an enrolled session's or a host session's) from the record, with no call to Renown at the door; now it also asks the Renown that holds each credential, about every minute (`PH_CREDENTIAL_REFRESH_INTERVAL`, milliseconds or `30s`/`5m`/`1h`; `0` turns it off), whether it is still held, at most 25 records a pass. A credential Renown's switchboard read model lists, by its id, as revoked is withdrawn here, as `ph credentials withdraw` withdraws one, and refused from the next request (`withdrawn-at-renown`); a Renown that does not answer, or has no read model (REST only), leaves the record as it is until the next pass. No request is delayed or refused because the refresh has not run or Renown is unreachable. A record names its Renown when its writer knew it (a `ph login` that recorded its Renown, a host session Renown's console approved); a record no Renown can hold (a pseudonym's, a page's, the desktop's, an enrolled one, a host session a pseudonym approved) is never asked about; a `ph-cli` login's record from before its Renown was recorded is asked at the host's own Renown and `www.renown.id`, and when neither holds it, again only after ten passes, doubling, a day at most. The boot says `Recorded credentials are re-checked at their Renown every <interval>.`

⚠️ **Changed (6.4 dev channel):** `LocalSignInIssuer` (`@powerhousedao/shared/clis/local-sign-in`) has a new method, `hostSessionCredential`; an issuer of your own must add it. A pseudonym's `issueSessionCredential` throws for days outside 1 to 30 (unset is still 7) and for a label outside the rules; code that signed longer or already ended credentials with it (a test's expired one) signs with `buildAndSignCredential` instead. A settings tab's `enabled` may read the router's store: Connect's settings read the tabs again when the store changes.

✅ **What to try:** `ph vetra`, open Connect by its sign-in link, Settings, Access Tokens, New token. Then `curl` the token against the switchboard's `/graphql`, withdraw it in the tab, and the next request answers 401.

---

## 🚀 **Unreleased** — a bearer names the host it is for

A bearer a 6.4 client sends names its host: `aud` is the authority of the URL it goes to, and the claim `phAud` marks it. A host refuses a bearer that names another host (`audience-mismatch`) or, marked, none (`audience-missing`), and says why in `WWW-Authenticate`, the body's `reason` and the GraphQL error's `extensions.reason`; an enrolment signs the host's `origin`, and a host refuses one signed for another. So a host you send a bearer or an enrolment to cannot use it at another host. A host knows its name from `PUBLIC_URL`: set it on any host reached over a network or through a proxy. Without `PUBLIC_URL`, Switchboard takes `PH_SWITCHBOARD_PUBLIC_URL` (its attachment service's URL) as the name bearers and enrolments must give, and nothing more. What else `PUBLIC_URL` turns on stays keyed on `PUBLIC_URL` alone, as before: host sessions for a network host (the OAuth issuer with its client registration, device and code grants and `/mcp` sign-in challenge, which without it answer over loopback only), the origin of webhook URLs, and `X-Forwarded-For` for the credential and OAuth routes' limits. So a switchboard that sets only `PH_SWITCHBOARD_PUBLIC_URL` binds bearers to that name and opens nothing new; set `PUBLIC_URL` to issue host sessions on a network. A host without `PUBLIC_URL` says at boot what it runs without, at `warn` when it listens beyond loopback. A host that answers under more names (`www` and the apex, a second domain) lists them in `PUBLIC_URL_ALIASES`, comma-separated origins. Renown's switchboard is a host too: the SDK's profile writes and login withdrawals name it, with the same one retry for a Renown older than this.

⚠️ **Breaking (6.4 dev channel):** an enrolment without `origin` is refused. Clients on 6.4.0-next.7 or older cannot enrol at a host of this release: vetra-cli must bump with next.8. It runs the other way too: a host on 6.4.0-next.7 or older refuses an enrolment from a client of this release as signed by someone else, and the client now says the host may be older and must be updated. `ph access-token` needs `--audience <url>` (or `--no-audience`, for a host older than 6.4).

⚠️ **Breaking (no compile-time sign):** a custom `BearerTokenProvider` must pass `target.aud` on (`(target) => renown.getBearerToken({ expiresIn, aud: target?.aud })`, or `session.bearer({ aud: target?.aud })`). Its parameter is optional, so a provider that takes none still type-checks, and a bare `renown.getBearerToken({ expiresIn })` names no host: every 6.4 host refuses it (`audience-missing`). The GraphQL client, its subscriptions and `fetchWithBearer` warn once in the console when they see such a bearer for a target that named a host.

✅ **Compatible:** a 6.3 client's bearer (no marker, no `aud`) is accepted as before. A host older than this refuses any `aud`; a 6.4 client then sends the request once more without it, with a bearer that lives a minute at most. A client that keeps such a bearer for a while (`ph keyframes` following a run, a command forwarded to clint) mints a new one shortly before it ends. The package registry and every 6.4 host refuse that bearer, also when a host verifies without a request (`AuthService.verifyBearer(header)`).

⚠️ **Changed:** with `PUBLIC_URL` set, a host takes a loopback name (`localhost`, `127.0.0.1`, `[::1]`) only at its own port, and only from a request that names no proxy: a proxy or tunnel on the host's computer must add `X-Forwarded-For`, or its callers count as local. A WebSocket whose bearer is refused for anything but the host it names closes `bearer-refused`, no longer `bearer-rejected` (a pre-6.4 host's answer, on which a client retries without `aud`); a client older than this reads `bearer-refused` as a passing close and uses up its few default reconnects. Connect opened under a name its backend takes no bearers for says where to open it instead of asking to sign in again: an `audience-mismatch` refusal now names what the host takes (`publicUrl`, its `PUBLIC_URL`, else `expected`, its `PH_SWITCHBOARD_PUBLIC_URL`; a host with neither names nothing, so no proxy's upstream or cluster service name is handed out), and Connect names `PUBLIC_URL` only for a backend that has one, else tells the operator that a proxy in front must forward the host or the server set `PUBLIC_URL`. A `PUBLIC_URL_ALIASES` entry with a wildcard or a path, or one that does not parse as an origin, stops the boot, naming it.

✅ **What to try:** `TOKEN=$(ph access-token --audience other.example)`, then send it to your switchboard (`curl -i -H "Authorization: Bearer $TOKEN" http://localhost:4001/graphql`): it answers 401 with `error_description="audience-mismatch"`. With `--audience http://localhost:4001` it is taken.

---

## 🚀 **Unreleased** — shortcuts for an operation's `ph.input`

### ✨ Pass the fields of an operation's input directly

In a `defineDocumentModel` model, an operation's `input` can be the fields alone, written as an object or taken from a type:

```typescript
addItem: global({
  input: { id: ph.OID({ required: true }), label: ph.String() },
  // ...
}),
replaceItem: global({
  input: Item.fields,
  // ...
}),
```

Both are shortcuts for `ph.input({ fields: ... })`. `global` and `local` build the `ph.input` from the fields, so the model is the same and existing models need no change. An input that has a description or a name still needs `ph.input`.

---

## 🚀 **Unreleased** — `drives.listNodes` returns one page of nodes on Switchboard

### ⚠️ `drives.listNodes` returns 100 nodes by default on Switchboard

In 6.2, `drives.listNodes(driveId)` returned every node of the drive. On the reactor client that a 6.3 Switchboard gives its subgraphs and processors, it returns the first 100, and `nextCursor` is set while there are more. Code that reads only `results` misses the rest without an error.

Three things changed:

- **Page size:** 100 nodes when you pass no `paging`. For another size, pass `{ cursor: "", limit: 500 }`.
- **First page:** leave `paging` out, or pass `cursor: ""`. Cursor `"0"`, which 6.2 accepted, and other numbers are refused with `Invalid paging cursor`.
- **Order:** 6.2 sorted the nodes by id. 6.3 returns them in the order Switchboard indexed them. Nodes that were indexed together are sorted by id, and so are the nodes a drive already had when you upgraded. Sort the result if your code depends on the order.

✅ **What to do:** to read every node, follow `nextCursor`:

```typescript
const nodes = [];
let cursor: string | undefined = "";
while (cursor !== undefined) {
  const page = await reactorClient.drives.listNodes(driveId, undefined, {
    cursor,
    limit: 100,
  });
  nodes.push(...page.results);
  cursor = page.nextCursor;
}
```

Treat `nextCursor` as an opaque value: pass it back unchanged. The page has no `next()`.

---

## 🚀 **Unreleased** — operation errors are declared once with `ph.error`

### ✨ Declare an error in `errors.ts` and list it on the operations that throw it

A `defineDocumentModel` model declares each operation error once, and every operation that throws it lists it:

```typescript
// document-models/todo/v1/errors.ts
import { ph } from "document-model";

export const ItemNotFound = ph.error("ItemNotFound", {
  description: "No item has the given id.",
});

// document-models/todo/v1/modules/items.ts, inside operations
removeItem: global({
  input: ph.input({ fields: { id: ph.OID({ required: true }) } }),
  errors: [ItemNotFound],
  reduce(state, input, { errors }) {
    const index = state.items.findIndex((item) => item.id === input.id);
    if (index === -1) throw new errors.ItemNotFound(`No item has id ${input.id}.`);
    state.items.splice(index, 1);
  },
}),
```

- The code is derived from the name: `ItemNotFound` has the code `ITEM_NOT_FOUND`. Pass `code` for another one. A code must be SCREAMING_SNAKE_CASE, and one that isn't fails to compile and to load.
- One name is one error in a model version. To word an error for one operation, list `ItemNotFound.describe("…")`.
- `ItemNotFound.is(value)` tells whether a thrown error, a recorded operation, a job outcome or a GraphQL error reports that error. A rejection on a base-reducer 3 document, the default for documents a 6.3 reactor creates, carries only its message, so `is` returns `false` for it.

`ph generate document-model --name` writes a `v1/errors.ts` like the one above.

### ⚠️ Breaking (6.3 dev channel only): the record form is gone

The dev releases declared errors as a record in each operation: `errors: { ItemNotFound: { code: "ITEM_NOT_FOUND" } }`. That form no longer compiles, and a model that uses it doesn't load. The load error names the fix.

✅ **What to do:** run `ph migrate --document-models` (add `--dry-run` to see the changes first). It writes a `ph.error` declaration for each error in the `errors.ts` beside the version's definition, turns the plain error classes there into declarations, and lists each operation's errors on it. A class that no operation declared isn't listed, and `ph migrate` prints a note for it. Then it loads each model and keeps the change only when every version has the same definition and the same error ids. If `ph migrate` stopped at "Re-generating code..." because of such a model, run `ph migrate --document-models` and then `ph migrate` again. A package published from a dev release with this form has to be migrated, built and published again, and a project that installs it needs that new version. A 6.2 project doesn't have this form.

### ⚡ What `ph migrate --document-models` refuses

A legacy document model and a record-form model convert by the same rules. `ph migrate` never changes an error's name, code or description, so it refuses a model whose errors `ph.error` can't express, before it writes any file. The output names the version, the operations, the error and its codes.

- **One error name with several codes in a model version.** Give the error one code in every operation, or split it into errors with their own names.
- **A code that isn't SCREAMING_SNAKE_CASE**, such as `DuplicateItem` or `duplicate-item`. An error without a code has its name as the code, so it is refused too. Set a code such as `DUPLICATE_ITEM` on the error.
- **A name that isn't PascalCase**, such as `duplicateItem`, or `InvalidDID` with its run of capitals. Rename the error to the name in the message, such as `InvalidDid`.
- **One error name with several templates in a model version.** Give the error one template.

`ph model check` warns about such a code in a legacy document model (`PH-DM-ERROR-CODE-FORMAT`), so you can find them before you migrate. The warning doesn't change the exit status, and the model keeps working.

### ⚡ A migrated model can report other error codes

A migrated model throws the errors it declares, so a rejection reports the declared code. Before, the code came from the class the reducer threw, and a class that a 6.2 project generated, or that an earlier `ph migrate --document-models` kept in `errors.ts`, reports its own name. For example, an error declared with the code `INVALID_APP_DID` and thrown as a plain `InvalidAppDidError` class reported `"InvalidAppDidError"`, and reports `"INVALID_APP_DID"` after the migration. `ph migrate` prints a note with each code that changes.

✅ **What to do:** where your code compares `errorCode` with one of the names in that note, compare it with the declared code, or use `InvalidAppDidError.is(error)`.

---

## 🚀 **Unreleased** — a rejected action is an error for GraphQL clients, editors and workflows

### ⚠️ Per-model GraphQL mutations return an error when the action is rejected

A mutation generated for one operation of a document model, such as `mutation { Todo { removeItem(...) } }`, used to answer with the document and no error when the reducer threw. It now returns a GraphQL error with the message the reducer gave. `extensions.code` is:

- the declared code, with the error's name in `extensions.errorName`
- `OPERATION_REJECTED` when the rejection has no declared code: the reducer threw a plain `Error`, or the document is on base-reducer 3, whose rejections carry only a message

`execute` and `mutateDocument` take several actions, so they still return the document. The `…Async` mutations still return a job id. Read the outcome of each action from `executeBatch` or from `jobStatus { result }`.

✅ **What to do:** handle `errors` in the response of these mutations. A client that ignored a rejected action now gets an error for it.

### ✨ Rejections carry the declared error

- `OperationRejectedError`, which `dispatch` gives an editor, has `errorName` and `errorCode`, so `ItemNotFound.is(error)` matches on a base-reducer 2 document.
- The error `assertActionsApplied` throws in a workflow piece lists the rejected actions in `rejected`.
- A subgraph can forward a rejected outcome with `rejectionGraphQLError` from `@powerhousedao/reactor-api`, which sets the same codes, or throw the model's own error: a client gets its code and name in `extensions`.

⚠️ **Breaking (6.3 dev channel only):** `OperationRejectedError.fromOperation` is replaced by `OperationRejectedError.fromResult(documentId, actionType, result)`, which takes an action's result from a job instead of a stored operation.

---

## 🚀 **Unreleased** — `ph build` no longer builds subgraphs for the browser

### ⚠️ A 6.2 project's `./subgraphs` export names a file the build doesn't write

Subgraphs run only on a server, so `ph build` now builds them for Node only and no longer writes `dist/browser/subgraphs/index.js`. A project created by 6.2 declares that file in the `"browser"` condition of its `./subgraphs` export. If you change the Powerhouse versions and rebuild without running `ph migrate`, the export points to a missing file, and a browser bundler that imports `<package>/subgraphs` fails to resolve it. Connect doesn't import that path, so only browser code that imports it directly breaks.

✅ **What to do:** run `ph migrate`, which removes the line, or delete the `"browser"` line from the `./subgraphs` export in `package.json` yourself. Keep `types` and `node`:

```json
"./subgraphs": {
  "types": "./dist/types/subgraphs/index.d.ts",
  "node": "./dist/node/subgraphs/index.mjs"
}
```

---

## 🚀 **Unreleased** — `ph generate` stops in a project with 5.x-layout document models

### ⚠️ Move the models to `v1/` with the 6.2 `ph migrate`

A document model generated by 5.x keeps its code in `document-models/<model>/src/` and `gen/`, with no `v1/` folder. Such a model still works after you change the Powerhouse versions to 6.3. The generators no longer read that layout, so in a project that has one of these models, these commands stop before they write anything and list the models:

- `ph generate document-model`, `ph generate editor` and `ph generate all`, also for another model or editor
- `ph migrate`, with or without `--document-models` or `--document-model`
- a save in Vetra Studio that generates a document model or an editor

In 6.2, `ph generate editor` worked in such a project.

In the 6.3 dev releases up to `6.3.0-dev.27`, only `ph migrate` without those options stopped. The other commands wrote a `v1/` whose reducers throw `Reducer for '…' not implemented.` and exported that version, or left the model out of the package's exports. Your reducers are still in `src/`. Restore the project from git before you move the models.

✅ **What to do:** commit your work and run the 6.2 migration, which moves the files into `v1/` and keeps the reducers. It sets the project to 6.2.4. Commit again, then migrate to 6.3:

```bash
pnpm dlx @powerhousedao/ph-cli@6.2.4 migrate 6.2.4
git add -A && git commit -m "Move the document models to v1"
ph migrate 6.3.0
```

Without pnpm, use `npx` or `bunx` in place of `pnpm dlx`.

If the project also has a document model created with 6.3, the first command can stop with `Failed to get document type metadata`. It has moved the 5.x models by then, so go on with the commit and the last command, which restores the exports.

The 6.2 migration skips a model whose `<model>.json` is missing. Restore that file first.

---

## 🚀 **Unreleased** — a regenerated legacy document model reports the error codes its spec declares

### ⚡ `errorCode` is the declared `code`, not the class name

An error that an operation declares in a document model spec has a `name` and a `code`, such as `DuplicateItemError` and `DUPLICATE_ITEM`. Codegen in 6.2 ignored the `code` and set each generated error class's `errorCode` to the class name. Codegen in 6.3 uses the declared `code`, as `defineDocumentModel` models do, and falls back to the name when the spec gives no code.

A legacy model that 6.2 generated keeps its error classes until it is regenerated. `ph generate document-model` with `--document`, `--dir` or `--all`, `ph generate all`, a bare `ph migrate` and a save in Vetra Studio all regenerate it. For the error above, `gen/<module>/error.ts` changes from `errorCode = "DuplicateItemError"` to `errorCode = "DUPLICATE_ITEM"`, and the `ErrorCode` type changes to match. Class names, imports and default messages stay the same. `ph migrate --document-models` makes a converted model report the declared code, too.

Nothing stored changes. The reactor stores only a failed operation's `error` message, so documents read from a store, through GraphQL or by sync are the same before and after. The new code shows only where a caller reads it:

- the `errorCode` of the thrown error
- on a base-reducer 2 document only: the `errorCode` of a failed operation in the document that `reducer` returns and in a `.phd` file exported from it, and the `code` of a reducer error in a job result

A document that 6.2 created, or that `utils.createDocument()` makes in a test, is base-reducer 2. A document that a 6.3 reactor creates is base-reducer 3 by default, and its failed operations carry no code. A `reactor-mcp` `addActions` reply takes the code from the model's spec, so it gave the declared code before you regenerate, too.

✅ **What to do:** after you regenerate, compare `errorCode` with the declared code, such as `"DUPLICATE_ITEM"`, not with the name. Where the value is typed as `ErrorCode`, `tsc` reports a comparison with the old name. To keep the name as an error's code, set its `code` in the spec to the name, or leave it empty, and regenerate.

⚠️ **One error name with several codes in a module:** 6.2 generated one class for the name and ignored the codes. Codegen in 6.3 refuses the model, because that class can report only one code. `ph generate` stops before it writes the model. `ph migrate` stops at "Re-generating code...", after it has updated `package.json` and installed the dependencies. The message names only the first two operations that disagree, so run `ph model check`, which lists every conflict in the project as `PH-DM-ERROR-CLASS-CONFLICT`. Then give the error one code in every operation that declares it, such as `ITEM_NOT_FOUND` for `ItemNotFoundError`, or split it into errors with their own names. Make the change in the model's `<name>.json`, or in the model document if you edit it in Vetra Studio. If `ph migrate` stopped, commit the files it changed before you run it again.

---

## 🚀 **Unreleased** — a Connect build can skip the type check

### 🐛 `--ignore-type-errors` works where the build suggests it

`ph connect build` and `ph run <connect host> build` build the project's package before they build Connect, and `ph run <switchboard host> build` builds only the package, as `ph build` does. When tsc reports type errors and the build can't ask, as in CI, it stops with a hint to pass `--ignore-type-errors`. Only `ph build` took that flag: `ph connect build` failed with `Unknown arguments`, and `ph run` refused it. All four take it now, and `ph connect build` no longer warns that the flag stops working in 6.4. A compound host hands it to each member that builds, as in `ph run vetra build --ignore-type-errors`. Other verbs, such as `ph run connect dev`, refuse it.

✅ **What to do:** nothing. To build despite type errors where the build can't ask, add `--ignore-type-errors`. A build made that way can load and still fail at runtime, so fix the errors before you deploy it.

---

## 🚀 **Unreleased** — a 6.2 project upgrades without changing its zod

### 🐛 The packages accept the zod a 6.2 project has

The Powerhouse packages now depend on `zod` `^4.3.6`. The 6.3 dev releases asked for `^4.5.4`, and a project created by 6.2 pins zod `4.3.6`. Changing the Powerhouse versions in that project's `package.json` installed a second zod for the packages, so `pnpm tsc`, `pnpm lint` and `ph build` failed with errors such as `TS2883 The inferred type of 'TodoListDocumentSchema' cannot be named without a reference to 'ZodObject'`. The project and the packages now share one zod, and the upgrade needs no zod change. A new project still starts on zod `4.6.5`.

✅ **What to do:** nothing for a project that is still on 6.2. If you upgraded with a 6.3 dev release and see those errors, your lockfile holds two zod versions. Delete `pnpm-lock.yaml` and `tsconfig.tsbuildinfo`, then run `pnpm install`. The 6.2 `tsconfig.json` builds incrementally, and a stale `tsconfig.tsbuildinfo` keeps reporting the errors after the install is fixed.

---

## 🚀 **Unreleased** — Powerhouse no longer installs agent skills

### 🧹 The docs replace the skills

`ph init` no longer copies the skills `powerhouse-document-models`, `powerhouse-editors`, `powerhouse-processors-subgraphs` and `customize-connect` into a project. `@powerhousedao/codegen` and `@powerhousedao/connect` don't ship them any more. Coding agents read the docs installed with `@powerhousedao/ph-cli` instead.

No `ph` command adds, changes or removes skills now. `ph migrate`, `ph install --local` and `ph uninstall` used to copy skills from installed packages into `.agents/skills/` and `.claude/skills/`, and to remove them when a package went. They leave both folders alone, so the skills in them are yours. `ph migrate` also drops the `skills` list from `.agents/powerhouse-managed.json`.

✅ **What to do:** if your project has those four skills in `.agents/skills/` or `.claude/skills/`, delete them and commit. They are no longer updated, and they can contradict the docs.

---

## 🚀 **Unreleased** — the Powerhouse docs ship with ph-cli, and AGENTS.md points at them

### ✨ Docs that match the installed version

`@powerhousedao/ph-cli` carries the Powerhouse docs in `dist/docs/`: getting started, document models, documents and drives, editors, drive apps, subgraphs, processors, Connect, attachments, workflows, hosts, Switchboard's API, legacy code and migration, and every `ph` command. A project reads them at `node_modules/@powerhousedao/ph-cli/dist/docs/README.md`, so they change when the project upgrades. Their source is `apps/academy/docs-next/`, which the Academy site doesn't serve yet.

### ⚡ A short AGENTS.md block that stays current

The Powerhouse block of a project's `AGENTS.md` now only points coding agents at those docs. `ph vetra` and `ph run vetra` rewrite the block when the installed version changes its text, print one line when they do, and keep everything outside the markers. To turn that off, set `"agentsMd": { "autoUpdate": false }` in `powerhouse.config.json`. `ph migrate` still rewrites the block.

✅ **What to do:** run `ph migrate` or `ph vetra` to get the new block, then commit `AGENTS.md`.

---

## 🚀 **Unreleased** — a project run in development warns about its legacy document models and legacy subgraphs

### ⚠️ One warning in development, in the terminal and in the browser console

A host that runs your project in development (`ph vetra`, `ph run vetra`, `ph switchboard --dev`, `ph run switchboard dev`) logs one warning when the project has legacy document models or legacy subgraphs, and names them:

```
Warning: This project has legacy document models (powerhouse/todo) and legacy subgraphs (SearchSubgraph). 6.4 removes support for them. Run `ph migrate --document-models --subgraphs` to convert them, or write document models with defineDocumentModel (`ph generate document-model --name <name>`) and subgraphs with the Subgraph class (`ph generate subgraph --name <name>`).
```

Connect's development server prints the same warning once per page load in the browser console, for the project's legacy document models.

Nothing else changes in 6.3: legacy document models and legacy subgraphs load and run as before. A production host, a production build of Connect, an installed package and the CLI commands print no such warning, and neither does a subgraph made with `defineIndexSubgraph`. A host built on `@powerhousedao/reactor-api` turns the warning on with the new `devProject` option.

✅ **What to do:** write new document models and subgraphs with `ph generate document-model --name <name>` and `ph generate subgraph --name <name>`. To move to 6.4, upgrade with `ph migrate`, then convert the ones the warning names with `ph migrate --document-models` and `ph migrate --subgraphs` (add `--dry-run` to see the changes first), or rewrite them. `ph migrate` converts a legacy document model even when its `<name>.json` is gone, by reading the specification from its generated code. A model written by hand has no generated code to convert from, so `ph migrate` names it and leaves it to you to rewrite with `defineDocumentModel`. `ph migrate --subgraphs` leaves a subgraph made with `defineIndexSubgraph` as it is.

---

## 🚀 **Unreleased** — the authoring API is no longer experimental

### ✨ `defineDocumentModel` and the `Subgraph` class lose the `@experimental` tag

What you import to write a document model or a subgraph is no longer marked `@experimental`: `defineDocumentModel`, `defineDocumentModelFamily`, `materialize`, `ph`, `hostScalars` and `DefinitionError` from `document-model`, the `Subgraph` class, `SchemaBuilder` and `SubgraphSchemaEntry` from `@powerhousedao/reactor-api`, and the types they expose. The tag is also gone from the generation API of `@powerhousedao/codegen` (the converter aside), from the constants of `@powerhousedao/shared/clis/definition-sources`, and from `resolveOperation` in `@powerhousedao/reactor-mcp`. `ph model`, the release approval of `ph build --release` and the `document-model/tooling` entry stay experimental.

⚠️ **Needs a 6.3 host:** a package whose document models use `defineDocumentModel`, or whose subgraphs extend `Subgraph`, does not load on 6.2.3. A 6.2.3 Switchboard starts without the package's document models if any of them uses `defineDocumentModel`, and without its subgraphs if any of them extends `Subgraph`. Its log gives no version hint. For a package installed in `node_modules`, the line for document models reads:

```
All package loaders failed to load document models from <package>:
  [ImportPackageLoader] The requested module 'document-model' does not provide an export named 'defineDocumentModel'
```

A package from the registry shows `[HttpPackageLoader]` instead. For subgraphs, the line says `subgraphs` and names `Subgraph` from `@powerhousedao/reactor-api`, or `ph` from `document-model` when the package manager installed a 6.3 `reactor-api` beside the package. The package's `peerDependencies` pin the platform version it was built with. npm refuses to install it next to 6.2.3 (`ERESOLVE`), pnpm only warns, and `ph install` without `--local` only records the package in `powerhouse.config.json`, so nothing checks. A package built with 6.3 that has only legacy document models and legacy subgraphs still loads on 6.2.3.

---

## 🚀 **Unreleased** — `ph generate subgraph --name` writes a `Subgraph` class

### ✨ `--name` creates a document model or a subgraph

`ph generate document-model --name <name>` creates a document model declared with `defineDocumentModel`, with its editor. `ph generate subgraph --name <name>` creates a class that extends `Subgraph`, in `index.ts` and `schema.ts` under `subgraphs/<kebab-case name>/`. Neither command needs a flag.

⚠️ **Changed from 6.2.3:** for a new subgraph, `ph generate subgraph --name` wrote a legacy subgraph: a class that extends `BaseSubgraph`, in `index.ts`, `lib.ts`, `resolvers.ts` and `schema.ts`. It now writes the `Subgraph` class. The manifest lists that class under its kebab-case name. `--name "Stock Ledger"` gives `"id": "stock-ledger", "name": "stock-ledger"`, where the legacy subgraph was listed with `"name": "Stock Ledger"`. A subgraph that already exists keeps its form, and `ph generate subgraph --document` still writes a legacy subgraph. The spec-driven modes (`--document`, `--dir`, `--all`, `--extract`, `ph generate all`) and Vetra Studio do not change.

⚠️ **Coverage in a project upgraded without `ph migrate`:** `ph generate document-model --name` writes a model's reducers under `document-models/<name>/v<n>/modules/`. The `vitest.config.ts` that `ph init` wrote on 6.2.3 lists only `"document-models/**/src/reducers/**"` in `test.coverage.include`, so `pnpm test:coverage` leaves those reducers out. Add `"document-models/**/v*/modules/**"` to that list. `ph migrate` without flags adds it for you.

✅ **What to try:** in a project made by `ph init`, run `ph generate document-model --name Invoice` and `ph generate subgraph --name Search`, then `ph build`.

---

## 🚀 **Unreleased** — undo v3: new documents undo by retraction

### ✨ Highlights

1. **New documents are base-reducer 3** — `undoV3` is on by default. On a version 3 document an undo is a `RETRACT { target }` that names the undone action by id and is signed by its author, so replicas that hold the same operations derive the same state whatever order they arrived in
2. **Base-reducer 1 and 2 documents behave exactly as before** — an existing document keeps its version and is never upgraded; its undo, redo, admission and sync do not change
3. **Upgrade the Switchboard first** — a peer below this release cannot hold base-reducer 3 documents

---

### NEW FEATURES

#### ↩️ Undo and redo through the client

- `write.undo` and `write.redo` (in-process client, `GraphQLReactorClient` and the router) submit `UNDO`/`REDO` on base-reducer 1 and 2. On 3 they resolve the target and submit a `RETRACT` signed by the client.
- `undoRedoTargets` and `undoRedoAvailability` report what an undo or redo would retract now; the Switchboard serves the targets as the `undoRedoTargets` query, and `IReactor.resolveUndoRedo` resolves them in the reactor.
- `RemoteDocumentController.undo(count, scope)` and `redo(count, scope)` keep their signature; on 3 each step applies a `RETRACT` resolved from the controller's own log.
- The design-system undo controls (`ToolbarUndoButton`, `ToolbarRedoButton`) and Connect's document toolbar undo a version 3 document through the reactor client, and keep dispatching `UNDO`/`REDO` for every other document.
- The workflow editors undo a version 3 document by retracting the last edit; their undo-group and redo ids on 3 are UUIDv7 (`<id>~ug:<group>`).
- reactor-mcp `addActions` turns each `UNDO`/`REDO` step on a version 3 document into one `RETRACT`.

✅ **What to try:** create a document with `client.read.newDocument` and `client.write.create`, edit it, call `client.write.undo(id)`: the stored operation is a `RETRACT` whose `input.target` is the edit's action id.

---

### BREAKING CHANGES

#### Older peers are held from base-reducer 3 documents

A peer below this release does not list base-reducer 3 in its sync manifest, so this release holds every version 3 document, and every operation on it, from that peer until it upgrades. A peer below this release that receives one anyway refuses it as `UNSUPPORTED_PROTOCOL`. Until the Switchboard is upgraded, documents created on an upgraded Connect or light client stay there.

A hold covers a document, not the drive it was added to. The drive's `ADD_FILE` and `ADD_RELATIONSHIP` for a held document still reach the peer, so the peer lists a file it can't open until it runs base-reducer 3. An older Connect shows "Document not found" for it. So a Switchboard below this release lists the documents an upgraded Connect creates in a shared drive, and once the Switchboard upgrades, a Connect below this release lists the documents the Switchboard creates. A drive created on this release is held whole, including the default `powerhouse` drive of a Switchboard started on an empty store. A Switchboard upgraded over an existing store keeps its existing `powerhouse` drive, at base-reducer 1 or 2. A held document reaches the peer whole once the peer announces base-reducer 3. The Switchboard's `syncHolds` query lists what it holds from each remote.

#### A submitted `UNDO` or `REDO` is refused on base-reducer 3

On a version 3 document the reactor refuses a write that carries an `UNDO` or `REDO` action with `SubmittedUndoRefusedError`: `UNDO cannot be submitted to document <id>: its base reducer undoes by RETRACT of a target, which IReactorClient.undo and redo resolve and sign` (`REDO` for a redo). Nothing is stored and the job isn't retried. This covers GraphQL `execute`, `mutateDocument`, their `Async` forms and `executeBatch`, `write.execute` on any reactor client, and an editor's `dispatch(undo())` or `dispatch(redo())`. The model's reducer refuses it the same way: `reducer(document, undo())` on a version 3 document throws. Undo with `write.undo` and `write.redo`, `useBaseReducer3UndoRedo`, `ToolbarUndoButton` and `ToolbarRedoButton`, or Connect's document toolbar, which submit a `RETRACT` signed by the client. `addActions` in `reactor-mcp` converts `UNDO` and `REDO` itself. Documents created before the upgrade are base-reducer 1 or 2 and still take `UNDO` and `REDO`. `undoV3=false` changes only documents created after it is set (see the next entry).

An editor with its own undo and redo buttons that call `dispatch(undo())` and `dispatch(redo())` stops undoing documents created after the upgrade, and the user sees nothing. `dispatch` doesn't throw. It logs `Failed to dispatch actions: JobFailedError: UNDO cannot be submitted to document <id>: …` to the console, and passes the error to an `onErrors` callback only if the editor gave one. Documents created before the upgrade still undo, so the buttons fail only on new documents.

**Before (v6.2.3):**

```tsx
<button onClick={() => dispatch(undo())}>Undo</button>
```

**After:**

```tsx
import { useBaseReducer3UndoRedo } from "@powerhousedao/design-system/connect";

const undoRedo = useBaseReducer3UndoRedo(document);
<button
  disabled={undoRedo?.canUndo === false}
  onClick={undoRedo?.undo ?? (() => dispatch(undo()))}
>
  Undo
</button>
```

**Migration:** undo through `useBaseReducer3UndoRedo(document)`. On a version 3 document it returns `{ canUndo, canRedo, undo, redo }`, which call the reactor client. Below version 3 it returns `undefined`, and the editor keeps dispatching. Redo is the same with `canRedo`, `redo` and `redo()`. `ToolbarUndoButton` and `ToolbarRedoButton` with `document={document}` handle both versions themselves.

#### `undoV3=false` refuses to boot over stored base-reducer 3 documents

`undoV3=false` makes new documents base-reducer 2. `REACTOR_UNDO_V3` is on for any value except the literal `false`. Set it with `REACTOR_UNDO_V3=false` or `protocol.featureFlags.undoV3: false` (Switchboard), `reactor.protocol.featureFlags.undoV3: false` (ph-cli host file), `connect.reactor.featureFlags.undoV3: false` (Connect) or `withExecutorConfig({ featureFlags: { undoV3: false } })`. A host with it off that stores a base-reducer 3 document refuses to boot with `UnsupportedStoredProtocolError`, naming the version and how many stored documents need it: `N stored document(s) require base-reducer 3, which this reactor does not run`. `REACTOR_UNSUPPORTED_STORED_DOCUMENTS=read-only` (or `withUnsupportedStoredDocuments("read-only")`) boots it and serves those documents read-only.

#### Defaults that now follow the feature flags

A caller that passes nothing now gets the reactor's default flags, so it announces, creates and accepts base-reducer 3: `SyncManager`'s `localPeer.flags`, `ReactorClient`'s `protocolSelection.flags` and `DocumentIntegrityService`'s `protocolSupport` default to `resolveFeatureFlags()` instead of no flags.

#### `RETRACT` is a reserved operation name

`ph generate`, Vetra and the document model editor refuse an operation named `RETRACT` (in any case) on every model. A model that defines one must rename it.

#### Base-reducer numbers this build does not know

A document whose base-reducer number this build does not know is read, derived and synced as the highest version the reader runs: a reactor, and its in-process client, run it as the highest version the reactor supports; the light client and local reducers run it as 3. Before, it ran as base-reducer 2. A reactor still refuses writes to it unless its support lists the number.

#### A repeated action id is refused on base-reducer 3

On a version 3 document, outside its `document` and `auth` scopes, admission refuses an action id the stream already holds as `DUPLICATE_ACTION` under `signatureVerification: "log"` too: a mutation fails and a load drops the operation. Base-reducer 1 and 2 still only log it.

#### A job's actions are sorted by timestamp, then action id, on base-reducer 3

On a version 3 document the reactor applies a job's actions in order of `timestampUtcMs`, then action id, not list order. Actions that share a timestamp keep their list order only when their ids sort in that order, as the UUIDv7 ids from `createAction` do. Random ids, such as `crypto.randomUUID()` in a script that calls GraphQL `execute`, can reorder them.

#### `IOperationStore.findReferencing`

`IOperationStore` gains an optional `findReferencing(documentId, scope, branch, actionIds, signal?)`. A store without it still works, but the reactor then scans the whole stream on every base-reducer 3 write.

#### Migrations 030 and 031

030 adds `idx_operation_retracts`. 031 replaces 023's created-protocol-versions index with one keyed by document type, which changes the stored-protocol query every host runs at boot; results for base-reducer 1 and 2 documents are unchanged. A build that does not list a migration the database has run does not start, so going back to an older build needs a migration down first (see the migration guide).

---

### MIGRATION GUIDE

1. If any peer will still run a release below this one, decide how new documents reach it before the first host of this release starts:
   - Accept holds. New documents are base-reducer 3, and each older peer gets them when it upgrades. Until then it lists them but can't open them, and a drive created on this release doesn't reach it at all.
   - Avoid holds. Set `undoV3=false` on every reactor of this release in the fleet, Switchboards and Connect builds alike, before it first starts. A reactor with it off doesn't announce base-reducer 3, so a Connect left with it on keeps its new documents in the browser, held from its Switchboard. The GraphQL light client creates at the version its Switchboard selects and needs no setting. Turn the flag back on once every peer runs this release, Switchboards first, so that the documents Connect then creates have a Switchboard that takes them. Until a Connect turns it on, it is held from the base-reducer 3 documents its Switchboard creates. Documents created while it was off stay base-reducer 2. To get one at version 3, copy it with `copyNode` and `protocolVersions: { "base-reducer": 3 }`. The copy is a new document that starts from the source's current state without its history, and a `ReactorDriveClient` drive refuses the option.

   Once a host stores a base-reducer 3 document, turning `undoV3` off also needs `REACTOR_UNSUPPORTED_STORED_DOCUMENTS=read-only` to boot, and those documents are read-only on it.
2. Upgrade every Switchboard before Connect builds and light clients.
3. To run an older build on a database this release migrated, stop the host and migrate down with this release's packages, which carry the `down()` of the newer migrations:

   ```typescript
   import { REACTOR_SCHEMA, runMigrations } from "@powerhousedao/reactor";
   import { runReactorDriveMigrations } from "@powerhousedao/reactor-drive";
   import type { Kysely } from "kysely";

   // The release before undo v3: drops the 030 and 031 indexes.
   export async function revertToPreviousRelease(db: Kysely<any>): Promise<void> {
     const reactor = await runMigrations(db, REACTOR_SCHEMA, "029_create_permission_tables");
     if (!reactor.success) throw reactor.error;
   }

   // 6.2.3: also reverts 024 to 029 and drops their tables (document purges, sync markers,
   // purge refusals, remote persistence, write identity, permissions).
   export async function revertTo623(db: Kysely<any>): Promise<void> {
     const reactor = await runMigrations(db, REACTOR_SCHEMA, "023_index_created_protocol_versions");
     if (!reactor.success) throw reactor.error;
     const drive = await runReactorDriveMigrations(db, REACTOR_SCHEMA, "0002_document_name");
     if (!drive.success) throw drive.error;
   }
   ```

   On Postgres, pass a Kysely `PostgresDialect` over the reactor database URL (`PH_REACTOR_DATABASE_URL`). On an embedded PGlite store, pass `new PGliteDialect(new PGlite(".ph/reactor-storage"))` (`kysely-pglite-dialect`); a store whose `PG_VERSION` is 16 needs PGlite 0.2 (`pglite-legacy-02`). The drive tables live in the same database. Then start the older build, with `REACTOR_UNSUPPORTED_STORED_DOCUMENTS=read-only` if any base-reducer 3 document is stored. No CLI migrates down, and Connect's in-browser store has no rollback path.
4. Store implementers outside this repository: implement `findReferencing` over an index of `actionReferences(row.action)`.

---

## 🚀 **Unreleased** — `ph host check` warns about members on one port

### ⚡ Two compound members that declare one port are a warning

Under `ph run`, a Connect or switchboard whose port is taken moves to the next free port, so a compound with two members on one port still runs. A moved Connect is a new browser origin, though, and comes up without its drives, sign-in and local data. `ph host check` now prints a warning for such a pair, for example `warning  children.connect.runner.port: cli-connect and connect both use port 6347. One will move to the next free port and lose its browser data.` Warnings never change the exit code. `checkHost()` returns them as `warnings`, beside `issues`.

✅ **What to try:** add `connect: { host: "connect" }` to `hosts/cli/host.js` in a scaffolded project and run `FEATURE_UNIFORM_RUNNERS_ENABLED=true ph host check cli`.

---

## 🚀 **Unreleased** — router settings in the host config

### ✨ Host config sets where new drives go, and the router's timeouts and breaker

A Connect host's `reactor.placement.newDrives` names the backend new drives are created on. A switchboard there means the drive is created on it with no copy in this browser; drives the host declares locally are still created in the browser. When that switchboard isn't answering, Connect shows "<sb> isn't answering, so the drive wasn't created."; when it refuses, Connect names it and its reason, or opens the sign-in prompt. The drive is not created in the browser instead, and a Connect that can't build the router for that switchboard fails to start. Without `newDrives`, new drives are created in the browser as before, or on the only switchboard when there is no browser reactor. A Connect with no browser reactor and several switchboards must set it.

`reactor.router` takes `probeTimeoutMs` (default 3 s) and `provisionalRouteMs` (default 30 s). A remote backend's `remote` block takes `requestTimeoutMs` (default 30 s), `breaker` (`{ failures, openMs }`, default 3 failures then 30 s; `false` never stops trying) and `realtime` (default true); a local backend refuses them. Connect serves these as `instance.router` and on each `instance.remoteBackends[]` entry, and builds its router and switchboard backends from them.

⚠️ **Breaking (unreleased host config):** a Connect host refuses `placement.primary` with "Connect doesn't use placement.primary. To choose where new drives go, use placement.newDrives." Switchboard hosts keep it. Connect's `instance.reactorWorker` now follows the browser reactor's own kind, so a remote listed first no longer turns a `worker` backend in-process.

`RoutingOptions.defaultBackend` (`@powerhousedao/reactor-router`) names the backend a new collection goes to when nothing places it; a create it refuses fails rather than landing elsewhere. A parentless create asks for its defaults from the backend its id is placed on, else the default backend. `createSwitchboardBackend`'s `breaker` (`@powerhousedao/reactor-browser`) takes partial settings or `false`.

✅ **What to try:** give a Connect host with a switchboard backend `sb` `placement: { newDrives: "sb" }`, run it and add a drive: it appears on the switchboard and `syncManager.list()` in the tab has no remote for it. Stop the switchboard and add another: Connect shows that sb isn't answering.

---
## 🚀 **Unreleased** — move a drive in Connect, attachments by drive

### ✨ Move a drive between its switchboard and this browser

For each drive the host keeps on a switchboard, Connect's drive settings now say where it opens and offer one action: **Keep a copy in this browser** for a drive that opens on the switchboard, or **Open on <switchboard> only** for one this browser keeps a copy of. Keeping a copy, or resetting to a config that keeps one, adds the drive's sync remote and waits until the copy holds what the switchboard holds before reads move to it, in every tab; if the copy never arrives, the drive stays on the switchboard and the sync remote is removed again. Opening on the switchboard only removes the sync remote and routes the drive there; the copy already in the browser is left in place, unread, so keeping a copy again later picks up from it.

The choice applies to this browser only. It is stored in IndexedDB, every open tab follows it, and it survives a reload. Drive settings mark a moved drive "Moved in this browser. Host config: …", with **Reset to config**. A move is dropped once the host config changes the placement it replaced. A Connect with no reactor in the browser opens every drive on its switchboard and offers no move.

Placements now reach the router after boot, once each drive is read from its switchboard, so a switchboard that does not answer no longer delays startup. A drive a plugin serves under a hashed slug (`projectHash: true`) is found among its switchboard's drives, so its placement applies under its real id and slug. The drive settings modal (`DriveSettingsModal`, `@powerhousedao/design-system/connect`) takes `children`, rendered after the location settings.

### ✨ Router: config placements after construction

`RoutingReactorClient.setConfiguredPlacement(key, backend | undefined)` (`@powerhousedao/reactor-router`) sets the config layer for one collection after the client is built, as an entry of `collections` would. A runtime placement still wins, and `describeRouting()` reports the row with `origin: "config"`.

### ✨ Attachments go to the switchboard that holds their document

`RoutingAttachmentService` (`@powerhousedao/reactor-attachments/client`) sends each call to the attachment service of the backend that serves its `documentId`, found through a resolver such as `RoutingReactorClient.locate`. A call without a document, or for a backend with no service of its own, uses the fallback service. `reserve` takes an optional `documentId` (it is not sent to the server), and so do `preprocess(file, { documentId })`, `upload({ file, documentId })` and `useAttachmentUpload().preprocess(file, { documentId })` (`@powerhousedao/reactor-browser`). A Connect linked to more than one switchboard installs this service, with the first switchboard's attachments as the fallback.

✅ **What to try:** in a host whose Connect places drive `b` on switchboard `sb`, open Connect, then `?modal=drive-settings&driveId=<b's id>`, and choose **Keep a copy in this browser**: `b` now syncs into the browser, and a second tab shows the same.

---
## 🚀 **Unreleased** — Connect opens drives on its switchboards

### ⚡ A drive placed on a switchboard keeps no copy in the browser

Connect now applies a host's `reactor.placement.drives`. A drive placed on its switchboard's remote backend opens there: Connect adds no sync remote for it, removes one an earlier boot added, and routes every read, listing and write to that switchboard. Its local data, if any, stays in the browser unread. A drive placed on a local backend, or not listed, keeps a synced copy as before. New drives are still created in the browser.

A Connect can link to several switchboards: the router gets one backend per switchboard, named by its key in `reactor.backends`, and a sign-in or sign-out reaches every one of them. A Connect with only a remote backend (no reactor in the browser) opens every drive on its switchboard, and its attachments go there.

### ⚡ The router lists a duplicated document from where it is routed

`RoutingReactorClient.read.find` (`@powerhousedao/reactor-router`) used to keep the first backend's copy of a document several backends return. It now keeps the copy from the backend the router already routes that id to: a drive's correction, runtime or config placement or learned route, else the document's cached route. With no route, backend order decides as before, and nothing extra is probed. A drive placed on a remote is therefore listed from the remote even while a stale local copy remains.

### ⚡ What the Connect runner serves

The connect runner derives three fields of the served config from the host, which `powerhouse.config.json` refuses:

- `instance.remoteBackends: [{ name, url }]`, one per remote backend, `url` being its drive address;
- `drives.defaultDrives[].backend` (the remote backend serving a remote default drive) and `.sync` (`false` when placed on it);
- `instance.collections: { <slug>: { backend, sync } }` for drives placed on a switchboard that are not default drives, such as a plugin's `workflows` drive.

`projectReactorToConnect` (`@powerhousedao/host-core`) adds `instance.remoteBackends`, and `placeConnectDrives(reactor, defaultDrives)` computes the other two. The runner no longer forces `instance.multiReactor: true`: `reactorClient` selects the router. A `placement.drives` key may now name a drive the Connect host attaches through `config.drives.defaultDrives`.

### ✨ Tabs agree on sync remotes

A sync remote one tab adds or removes in the shared worker now reaches every tab's `syncManager.list()`: the worker announces the change after `add` and `remove`, as it does for local peers. `fetchDriveInfo(url, tokenProvider?)` takes an optional token provider (default: the signed-in Renown user's).

✅ **What to try:** in a host with a switchboard `sb` and a Connect linked to `sb.drives.b.url` with `placement: { drives: { b: "sb" } }`, run `ph run`, open Connect, and edit drive `b`: the edit lands on the switchboard, and `syncManager.list()` in the tab has no remote for `b`.

---
## 🚀 **Unreleased** — a Switchboard as a router backend (`@powerhousedao/reactor-browser`)

### ✨ `createSwitchboardBackend`

`createSwitchboardBackend({ name, url, tokenProvider, signer, documentModels, ... })` from `@powerhousedao/reactor-browser/graphql-client` returns `{ config, notifyCredentialsChanged, dispose }`. `config` is a `RoutableBackendConfig` for `RoutingReactorClient`, so a host other than Connect, such as the monitor, can route to a Switchboard. `url` is the Switchboard's GraphQL endpoint. Connect's own copy of this backend is gone, and Connect now builds its remote through this function.

- **Explicit credentials.** The descriptor names its token provider and signer. `signer: undefined` pushes unsigned and never falls back to the logged-in Renown user. A function is read on every push. Connect passes `ambientRenownTokenProvider` and the new `ambientRenownSigner`, so it still signs only while someone is logged in. A `GraphQLReactorClient` `signer` option may also be such a function.
- **Request deadline.** Each request is bounded, headers through body, at `requestTimeoutMs`, which defaults to 30 s. A request past the deadline rejects with a `TimeoutError`. `GraphQLReactorClient` takes the same option, plus `fetch` for the transport.
- **Breaker and health.** Three transport failures in a row open the breaker for 30 s (configurable through `breaker`). A transport failure is a network error, a 5xx, or a deadline: the request's own, or the router's probe deadline (`probeTimeoutMs`), so a Switchboard that hangs is marked down after three probes and local creates stop waiting on it. While the breaker is open, nothing is sent: every call throws `SwitchboardUnreachableError`, `health()` reports `"down"`, and the router stops probing the backend. A GraphQL error is an answer, so it does not count, and neither does an abort by the caller.
- **Facts.** One `SwitchboardFacts` query reads the reactor info, including `access` from the server, and the document types the Switchboard serves. The router's create pre-check uses the types only when the Switchboard's model list is closed. The new inspection field `loadsModelsOnDemand` says whether it is. When a Switchboard loads models on demand, or is too old to say, its types stay open and creates are not checked. A Switchboard that lacks `documentServed`, `createDefaults` or `inspection` fails the read, so the router holds its facts as unknown.
- **421.** A refusal forgets the drive the request named, so the next request sends no stale `Drive-Id`. Under Node, the default transport (`switchboardFetch`) sends request bodies as streams. Node's fetch resends a request that got a 421, and the resend of a buffered body can fail with a `TypeError` instead of returning the 421. Browsers keep buffered bodies.

### 🐛 Switchboard `/ready` waits for its drives

`/ready` used to answer 200 about 80 ms before the default drive existed, so a client that waited for `/ready` and then opened `/d/<slug>` could get a 404. It now turns 200 only once the default drive is served. Under `ph run`, it also waits for the drives the host declares and the drives its plugins contribute. `startSwitchboard` takes `readyAfter`, a promise that `/ready` also waits for; if it rejects, the server stays not ready. Remote drives don't hold readiness back, because they sync from another server that may be down.

✅ **What to try:** start a Switchboard with `ph run`, poll `/ready`, and open `/d/<slug>` on the first 200: the drive is there.

---

## 🚀 **Unreleased** — host config: a remote link is a switchboard drive address

### ⚡ `remote.url` names a drive, and `reactor.placement.drives` says where each drive opens

A `remote` backend in a host file now links to a switchboard by the address of one of its drives, `<switchboard>/d/<slug>`, for every host kind: Connect, the assistant agent and the reactor monitor. A GraphQL endpoint names the switchboard but not a drive, and sync needs the drive. An `endpoints.graphql` output token or a `/graphql` URL in `remote.url` now fails validation with an error that names the replacement:

```js
// before
sb: { kind: "remote", remote: { url: switchboard.endpoints.graphql } },
// after
sb: { kind: "remote", remote: { url: switchboard.drives.powerhouse.url } },
// or { $output: { host: "switchboard", path: ["drives", "powerhouse", "url"] } }
```

The generated `assistant` and `cli` hosts use the new form. A project scaffolded earlier keeps its old host files (generation never overwrites them), so edit `hosts/assistant/host.js` and `hosts/cli/host.js` as above. One switchboard is one remote backend: two backends whose drive addresses share a switchboard are refused; list the second drive under `reactor.drives` instead.

`reactor.placement.drives` maps a declared drive slug to a backend. The drive's own remote backend means "open it on the switchboard, with no copy here"; a local backend means "keep a synced copy"; an unlisted drive keeps a synced copy. The host is refused when a value names no backend, places a drive on a switchboard it is not on, names a slug linked on two switchboards (or kept here and linked on one), or (where the config names every drive, plugin `config.drive` links included) uses a key that names no drive. A `reactor.drives[]` entry's `remote.url` must be a drive address too. `placementKeyIssues(host)` (`@powerhousedao/host-core/schema`) runs the key check on a declared host whose runner and reactor are already merged, for a tool that parses `declaredHostSchemas.reactorHostSchema` itself, as the reactor monitor's import now does.

`switchboardOfDrive(url)` (`@powerhousedao/host-core/schema`, and `@powerhousedao/shared/host-tokens`) splits a drive address into `{ base, graphql, slug }`. The reactor monitor's remote descriptors take a drive address too: the provision form asks for one, `ph host export` imports read `drives.<slug>.url`, and a saved monitoring set whose remote is a GraphQL URL fails with a message naming the drive address to use.

✅ **What to try:** in a project's `hosts/cli/host.js`, set the `sb` backend's `remote.url` to `{ $output: { host: "switchboard", path: ["endpoints", "graphql"] } }` and run `FEATURE_UNIFORM_RUNNERS_ENABLED=true ph host check cli`: it reports that `remote.url` must be a switchboard drive address and names `switchboard.drives.<slug>.url`.

---

## 🚀 **Unreleased** — router placement, deadlines and document-type facts (`@powerhousedao/reactor-router`)

### ✨ Move a drive while the router runs

`RoutingReactorClient.setPlacement(key, backend | undefined)` places a collection or drive on a backend for this client only, above the `collections` the router was built with; `undefined` removes it and the config applies again. `onRoutingChange(listener)` reports each placement, learned, corrected or forgotten collection route and returns the unsubscribe. Precedence is now corrected > runtime > config > learned > placed: a refusal still corrects either kind of placement, and a later `setPlacement` for that key replaces the correction. `describeRouting()` rows gain `origin` (`"config"` or `"runtime"`) and `configured` (the config's backend), so a client can show where it differs from its config. Nothing is persisted; the caller stores its own runtime placements.

### ⚡ A hung or missing backend no longer stalls the others

- **Probe deadline.** An ownership probe that does not answer within `probeTimeoutMs` (default 3 s) answers "unknown", so a local create finishes even while a remote hangs.
- **Health.** A backend may declare `health(): "up" | "down"`. While it reports down, probes answer "unknown" without a request, and `describeRouting().health` lists each declared state.
- **Provisional routes.** A route found on a backend while an earlier one in the order did not hold the document is probed again after `provisionalRouteMs` (default 30 s), so a document read from a remote during initial sync moves to the local copy once it arrives. Corrected routes and placements never expire.
- **Routing by collection.** When several backends serve a document, it goes to its drive's corrected, placed or learned backend, so a stale local copy of a drive placed on a remote never wins.

### ✨ Document-type facts and `locate`

`RoutableBackendConfig.documentTypes?: () => Promise<readonly string[] | undefined>` is read with the facts and lands in `BackendFacts.documentTypes`. A read that answers `undefined` means the backend loads models on demand: creates are not checked, and the facts stay known. A failed read of the facts or of the types makes `known` false. A create of a type the target backend lacks (`create`, `createAsync`, a batch that creates, `drives.create`, `drives.addFile`) throws `UnsupportedByBackendError` before anything is sent. `locate(identifier, signal?)` names the backend a document routes to, for an attachment service that routes by document.

✅ **What to try:** build a router over two backends with `collections: { [driveId]: "local" }`, call `setPlacement(driveId, "remote")`, and `describeRouting()` shows the drive on `remote` with `origin: "runtime"` and `configured: "local"`.

---

## 🚀 **Unreleased** — UUIDv7 action ids and same-millisecond auth bursts

### ⚡ Action ids sort in creation order; auth bursts are admitted

Action ids are now UUIDv7 from `generateActionId` (`@powerhousedao/shared/document-model`), for every document version, including base-reducer 1 and 2 documents. Ids from one process strictly increase, so actions built in the same millisecond keep their creation order wherever the id breaks a tie. `createAction`, the genesis `CREATE_DOCUMENT`/`UPGRADE_DOCUMENT` actions, `purgeDocumentAction`, the base-reducer 1/2 undo marker, the reactor and drive action builders and the workflow piece's `plainAction` use it. Document, node and folder ids stay UUIDv4, and so do the workflow editors' undo-group and redo ids on base-reducer 1 and 2 documents (base-reducer 3 documents use UUIDv7 there; see the undo v3 entry). Code that parsed action ids as v4 should treat them as opaque strings.

Auth-scope actions are now stamped with `nextAuthTimestamp`, which strictly increases per process. A burst such as `initializeAuth` followed by `setGrant` built in one millisecond no longer fails with `AuthTimestampNotMonotonicError`. The error is still exported, and the executor still refuses an auth stamp at or below the stream's newest one, for example one set by hand or minted by another process. Every other scope keeps the wall clock. The auth clock is one per process, shared by every document, so a burst runs ahead by one millisecond per auth action built in the same millisecond, across all documents: granting 3 grants on each of 500 documents at once (`grantOnDocuments`) stamps the last grants about 1.5 s ahead. Content built before the clock catches up sorts before those grants and may be denied under `documentDecisions`; resubmit it once the clock passes the burst. If the wall clock steps back after a run-ahead, the process's auth writes are refused until the clock passes the highest stamp it sent. See ADR 0007.

✅ **What to try:** with `documentDecisions` and `authEnforcement` on, execute `[initializeAuth(...), setGrant(...), setGrant(...)]` built in one tick: the job succeeds and the three auth operations carry stamps one millisecond apart.

---

## 🚀 **Unreleased** — PGlite maintenance no longer forces a VACUUM FULL under load

### ⚡ VACUUM FULL waits for a quiet store, by default

A PGlite store whose `base/` exceeds 256 MB at open gets a one-time `VACUUM FULL`. It used to run 30 minutes after open whether or not the store had gone quiet; on a 20 GB store that held the only connection for a quarter of an hour, every processor batch, workflow tick and request hit Knex's 60 s acquire timeout, and the directory needed about twice its size in free disk meanwhile. The one-time rewrite is now off by default: on a store that is live data rather than bloat it reclaims nothing, a minute of quiet arrives naturally between jobs, and the copies it writes need about twice the store's size in free disk. The new `PH_PGLITE_VACUUM_FULL` setting chooses the policy:

```bash
PH_PGLITE_VACUUM_FULL=off       # default: never (a rewrite needs twice the store's size in free disk)
PH_PGLITE_VACUUM_FULL=quiet     # only after the quiet window, however long that takes
PH_PGLITE_VACUUM_FULL=forced    # the previous behaviour: also 30 min after open, under load
PH_PGLITE_VACUUM_FULL_ABOVE_MB=256        # the size that makes a store eligible
PH_PGLITE_VACUUM_FULL_QUIET_MS=60000      # the quiet window
PH_PGLITE_VACUUM_FULL_MAX_DEFER_MS=0      # an explicit deadline overrides the mode
```

`resolvePgliteMaintenance(env)` in `@powerhousedao/reactor-api/pglite-node` reads them, and both the switchboard's stores and `getDbClient`'s read store apply them. A finished `VACUUM FULL` now logs its duration and the `base/` size before and after; before, only a failure was logged. An unknown mode refuses to boot, since the point is never to run the forced rewrite by accident.

✅ **What to try:** boot a switchboard with `PH_PGLITE_VACUUM_FULL=quiet` on a store over 256 MB and watch the log: `VACUUM FULL waits until the store has had no writes for 60000 ms` with no `or at most ... from open` clause, then `VACUUM FULL finished in N ms; A -> B bytes` once the store has been idle a minute.

---

## 🚀 **Unreleased** — reactor fixes for base-reducer 1 and 2 documents

### 🐛 Bug fixes (`@powerhousedao/reactor`)

- **A cold read of revision 0 no longer serves a later keyframe's state.** `writeCache.getState(id, scope, branch, 0)` treated `0` as "no target", resumed from the newest keyframe and returned the head.
- **A held document reaches the peer once that peer can run it.** A document held from a peer that could not run its protocol version was released with its original ordinals, below the peer's ack, and the next ack trim dropped it unsent. Release backfills now stay in the outbox until a push succeeds. This covers GraphQL peers. A local or worker peer (`LocalChannel`) still drops a push at or below its inbox ack, so a document released toward it never loads there yet.
- **A stored refusal no longer re-holds a document after the peer restarts.** A receiver's `UNSUPPORTED_PROTOCOL` dead letter answered the reactor revision that wrote it; reloading it on restart reported it again and the sender held the document for good. Loading dead letters now drops and deletes those rows once this reactor can run the document; a refusal of a document it still cannot run is kept.
- **Re-evaluated rows reach `reactor.get`.** With `documentDecisions` on, a write or load whose backdated auth change re-evaluated the document wrote the re-appended rows but left them out of the job result and `JOB_WRITE_READY`, so the document view kept serving the state from before the pass.

✅ **What to try:** with `documentDecisions` and `authEnforcement` on, grant a writer, let it write, then remove the grant with an earlier timestamp: `reactor.get` now serves the document without the denied write.

---

## 🚀 **Unreleased** — reactor client halves

### ✨ Highlights

1. **The reactor client is split into a read half and a write half** — `IReactorReadClient` answers from read models, `IReactorWriteClient` enqueues; every write returns a `WriteHandle` with `written`, `readable` and `document()`
2. **`IReactorClient` stays as a deprecated facade** — every old method and return type keeps working for several releases; each facade write logs one deprecation warning per process
3. **Mutations no longer read the document view** — a write-side identity table resolves targets, and the permission tables move into the reactor store with a one-time backfill

---

### NEW FEATURES

#### 🔀 Read and write halves (`@powerhousedao/reactor`)

`ReactorClientModule` now carries `read` and `write` beside `client`. The read half (`get`, `getMany`, `find`, relationships, `getOperations`, `subscribe`, `waitForJob`, `getJobStatus`, `drives`) never enqueues; reads that can wait for a consistency token take it as their last parameter. The write half (`create`, `createEmpty`, `upgradeDocument`, `execute`, `executeBatch`, `rename`, `setPreferredEditor`, relationship writes, `deleteDocument(s)`, `loadBatch`, `isDocumentIdTaken`, `evaluateActions`, `describe`, `drives`) resolves when the job is accepted and returns a handle.

```typescript
const handle = await module.write.execute(invoiceId, "main", actions);
const { token } = await handle.written; // operations are in the log
const invoice = await module.read.get(invoiceId, undefined, undefined, token);
const same = await handle.document(); // readable, then the gated read-back
```

`written` and `readable` reject with `JobFailedError` only when the job itself failed; a reducer error stays on `receipt.job.result`. Over RPC the halves are `read.*` and `write.*` (protocol version 4); the router (`@powerhousedao/reactor-router`) exposes `RoutingReadClient` and `RoutingWriteClient`; `@powerhousedao/reactor-browser` and the GraphQL browser client carry `read` and `write` too, and `window.ph.reactor = { read, write }` sits beside `window.ph.reactorClient`.

✅ **What to try:** call `module.write.execute(...)` without awaiting it, then `await handle.readable` where you need the result.

#### 🧭 GraphQL resolvers get the halves on the request context

`GraphQLManager` takes `readClient` and `writeClient`. Every resolver context carries `ctx.clients.read`; `ctx.clients.write` exists only for Mutation fields, and a query that reaches for it fails with `WriteClientUnavailableError` naming the field. Package subgraphs get `subgraph.readClient`; `subgraph.reactorClient` stays as the deprecated facade. `document`, `findDocuments` and the four relationship queries accept an optional `consistency: ConsistencyTokenInput` (the shape `JobInfo.consistencyToken` reports), so a client can bound a read after its own write.

```graphql
query ($id: String!, $c: ConsistencyTokenInput!) {
  document(idOrSlug: $id, consistency: $c) {
    document {
      id
      lastModifiedAtUtcIso
    }
  }
}
```

#### 🗂️ Write-side identity (reactor migration 028)

`WriteIdentity` (documentId, branch, slug, documentType, isDeleted) is written inside the executor's transaction for every document-scope create, upgrade and delete. Write-target resolution and `write.describe` read it instead of the document view; rows missing for documents created before the migration fall back to the view once.

#### 🛡️ Permission tables in the reactor store (reactor migration 029)

`DocumentPermission`, `OperationUserPermission` and `DocumentProtection` are created in the reactor store, read through a per-process `PermissionCache` (TTL `DOCUMENT_PERMISSION_CACHE_TTL_MS`, default 30 s; 0 disables), and invalidated by the service's own writes. A purge deletes the purged document's permission rows.

#### 🧩 Processors read through `module.read`

`IProcessorHostModule` gains `read`; `dispatch` gains `createInDrive(driveId, document, parent?)` and `deleteDocument(docId, propagate?)`, so a processor never needs the write client.

### BREAKING CHANGES

None on the wire, and none at compile time for callers of `IReactorClient`. Behaviour that changed:

- Facade writes now wait for `readable` and read back through the read half with the receipt's token (a no-op wait on one store).
- `ReactorDriveClient` takes `{ read, write, readModel }`; passing `{ reactor }` still works and is deprecated.
- The RPC protocol version is 4: a tab and a worker on different versions reload instead of calling missing methods.

### MIGRATION GUIDE

1. No code change is required this release; to upgrade Switchboards on Postgres, follow step 3. Each facade write logs one `[reactor-client] IReactorClient.<method> is deprecated` line per process; set `PH_SILENCE_DEPRECATIONS=1` to silence it.
2. Move writes to `module.write.<method>(...)` and read back with `handle.document()` or `module.read.get(id, view, signal, receipt.token)`; move reads to `module.read.*`; in processors use `module.read` and `module.dispatch`; in custom subgraph resolvers use `ctx.clients.read` for queries and `ctx.clients.write` for mutations.
3. Ship `@powerhousedao/reactor`, `@powerhousedao/reactor-api` and `@powerhousedao/switchboard` together. On the first boot the switchboard copies the permission rows from the read-model store into the reactor store and renames the old tables to `*_migrated_2026_10_25`; the log reports `Permission tables backfill: copied ...` or `... nothing to copy`. A mismatched pair keeps the tables on the read-model store.

   On Postgres, stop every 6.2 Switchboard that uses the database before the first 6.3 one starts. Then start one 6.3 Switchboard, wait until its `/ready` answers 200, and start the rest. Plan for downtime: a rolling update doesn't work here, because it normally starts the new Switchboard while the old one still runs, even with one replica. A 6.2 Switchboard left running breaks:

   - With `DOCUMENT_PERMISSIONS_ENABLED=true`, anyone who isn't in `ADMINS` can't read or write any document, open ones included, and nobody can create documents or change permissions. The requests fail with errors such as `relation "DocumentProtection" does not exist`, while `/ready` keeps answering 200.
   - A grant or revoke it accepts while the 6.3 one starts can be lost, so a user whose access was revoked can keep it on 6.3.
   - Once stopped, it can't start again on that database, with or without document permissions.

### DOCUMENTATION

- `docs/adr/0006-reactor-client-halves.md` records the decision, the alternatives and the consequences.

---

## 🚀 **Unreleased** — new documents are headed with `newDocument`

### ✨ Highlights

1. **One place chooses a new document's versions** — `newDocument` heads a new, uncreated document with the protocol versions the client selects for its type and parent, and the client's create signature policy; every first-party create path goes through it
2. **The reactor core selects like a client** — `IReactor.create` gives a header without `protocolVersions` the versions the reactor selects for its type, as `newDocument` would (base-reducer 3 for a model whose reducer `createReducer` builds while `undoV3` is on, the default; otherwise 2)
3. **`RemoteDocumentController` falls back when a host has no `createDefaults`** — it creates through `createEmptyDocument`, as before. This client already needs a Switchboard that serves document `meta` and `protocolVersions`, which the released 6.2.3 does not, so the fallback does not make it work against 6.2.3

---

### NEW FEATURES

#### 🧱 `newDocument`

`IReactorReadClient.newDocument(documentType, options?, signal?)` (also on `IReactorClient`, the router client and `GraphQLReactorClient`) returns a document headed with the versions `getCreateProtocolVersions` selects and the client's create signature policy. `NewDocumentOptions` extends `CreateDocumentOptions` with `protocolVersions`, `signaturePolicy`, `initialState`, `name` and `id` (kept only under the legacy policy). Pass the result to `write.create` or `write.drives.addFile`. With `undoV3` on, the default, a new document of a model whose reducer `createReducer` builds is base-reducer 3; any other new document is base-reducer 2. See the undo v3 entry.

`Query.createDefaults` takes an optional `documentType`; the light client asks with it and caps the answer at what it runs. A Switchboard that predates the argument answers reactor-wide, and one without `createDefaults` gives the baseline.

`copyNode` takes an optional `CopyNodeOptions` whose `protocolVersions` override a copy's versions; `ReactorDriveClient` refuses the override.

The `CREATE_DOCUMENT` codec (`createDocumentAction`, `upgradeDocumentAction`, `creationActions`, `creationState`, `documentFromCreation`) is exported from `@powerhousedao/shared/document-model`; `@powerhousedao/reactor` still re-exports the two action creators.

### BREAKING CHANGES

- `getCreateProtocolVersions(parentIdentifier?, signal?)` is now `getCreateProtocolVersions({ documentType, parentIdentifier }, signal?)` on `IReactorReadClient`, `IReactorClient` and `IRoutableBackend`.
- `IReactorReadClient`, `IReactorClient` and `IReactorBrowserClient` declare `newDocument`; out-of-repo implementations must add it.
- `IReactor.create` fills a header without `protocolVersions` with the reactor's selection for the document type instead of a fixed `{ "base-reducer": 2 }`; the clients (`create`, `write.create`, `write.drives.addFile`) do the same with their selection. A `Reactor` constructed by hand, outside `ReactorBuilder`, has no selector and refuses such a header.
- `ReactorWriteClient.emptyDocument` and `RoutingWriteClient.emptyDocument` are removed; use `newDocument`.
- `RemoteControllerGraphQLClient` adds `GetCreateDefaults` and `GetCreateProtocolVersions`. `RemoteDocumentController.pull` without a `documentId` heads the document with the host's `createDefaults`, so `pull()` itself now queries the host and can reject; the first push creates the remote with `CreateDocument` from that header instead of `CreateEmptyDocument`. `undo(count)` is unchanged.
- `RemoteDocumentController.from(controller)` without a `documentId` reads the host's `createDefaults` at its first push, so that push can now reject on a failed read. It then creates the remote with `CreateDocument` from the wrapped document's id, initial state and protocol versions, under the host's signature policy, instead of `CreateEmptyDocument`. A legacy header under a v2-required host takes a new, derived id. A Switchboard without `createDefaults` still gets `CreateEmptyDocument`.
- Importing a `.phd` file keeps the file's `protocolVersions`. A file without them keeps the loader's legacy baseline, base-reducer 1 (legacy replay), as an import is not a create; before this release it was created at base-reducer 2.

### MIGRATION GUIDE

1. Replace `getCreateProtocolVersions(parentId)` with `getCreateProtocolVersions({ documentType, parentIdentifier: parentId })`.
2. Build new documents with `client.newDocument(type, options)` rather than `module.utils.createDocument()` plus `withSignaturePolicy`, and hand the result to `create` or `drives.addFile`.
3. Code that constructs a `Reactor` by hand and creates versionless headers through it should build it with `ReactorBuilder`, call `reactor.setCreateProtocol(selector)` with a `CreateVersionSelector`, or give the header `protocolVersions`.
4. A hand-built `RemoteControllerGraphQLClient` adds `GetCreateDefaults` and `GetCreateProtocolVersions`; one from the generated SDK has them.

---

## 🚀 **Unreleased** — PGlite storage on NodeFS

### ✨ Highlights

1. **Embedded PGlite stores are plain Postgres data directories** — Switchboard and `ph vetra` open `.ph/reactor-storage` and `.ph/read-storage` through PGlite's NodeFS; the single-file `snapshot.bin` layout is gone
2. **Every commit is fsynced before it is acknowledged** — on by default; `PH_PGLITE_FSYNC=0` turns power-loss durability off
3. **Existing stores convert themselves once** — the first boot extracts the snapshot, verifies the result and deletes the old directory

---

### NEW FEATURES

#### 💾 PGlite on NodeFS

Each embedded PGlite store is now a plain PGDATA directory on disk, and Postgres runs its own crash recovery on open. Writes no longer serialize the whole database into one file: at a 10 MB store a 10-row transaction commits in about 2 ms with fsync on where it took 50 ms, at 1 GB the old layout took 1.6 s per transaction, and a cold open takes about 0.1 s for stores up to 1 GB. Connect's IndexedDB storage is unchanged.

`PH_PGLITE_FSYNC` controls durability. On (the default), every commit reaches the device before the write is acknowledged. `PH_PGLITE_FSYNC=0` keeps commits in the OS page cache: a process crash loses nothing, but an OS crash or power loss can corrupt the store. Use it on test runners, not in production.

#### 🔄 One-time conversion of snapshot stores

On first boot, each store that still holds a `snapshot.bin` is extracted next to itself, opened, checked (`pg_control` system identifier plus a full read of every user table), swapped into place, and the old directory is deleted. Stale loose files beside the snapshot are ignored; the snapshot is authoritative. The conversion is idempotent across interruptions and needs free disk for one extra copy of the store while it runs. It runs before the PG major detection, so a PG16 snapshot store now migrates under `PH_MIGRATE_PGLITE=true` instead of logging "No PG_VERSION; skipping".

### BREAKING CHANGES

#### `PGLITE_FLUSH_INTERVAL_MS` removed

There is no flush to schedule. Switchboard warns once when the variable is set and ignores it.

#### A full disk aborts the store

A failed WAL write or fdatasync is a Postgres PANIC. Switchboard exits through its fatal-shutdown path, as it did on a flush error, but the signal is the PGlite abort rather than a flush callback.

#### `@powerhousedao/pglite-fs` is no longer part of this repository

The durable NodeFS subclass and the conversion live in `@powerhousedao/reactor-api`. Published `@powerhousedao/pglite-fs` versions stay on npm; a maintainer may run `npm deprecate @powerhousedao/pglite-fs`. Downstream repos that carry a `patches/@powerhousedao__pglite-fs@*.patch` drop it with the dependency.

### MIGRATION GUIDE

1. Make sure the volume holding `.ph/` has free space for one extra copy of its largest store before the first boot on this release.
2. Start Switchboard or `ph vetra`. Each store converts once; one info line per store reports the snapshot size, the converted size and the duration.
3. Remove `PGLITE_FLUSH_INTERVAL_MS` from deployments.
4. To downgrade, run the previous release on the same directory: its AtomicNodeFs imports the converted directory through its legacy path on first open and writes `snapshot.bin` beside it. Running this release again converts once more.

### BUG FIXES AND IMPROVEMENTS

- PG16 snapshot stores migrate to PG17 under `PH_MIGRATE_PGLITE=true`; the snapshot layout used to hide `PG_VERSION` from the migration.
- The "Removed stale PGLite lockfile" warning no longer fires on every boot; `postmaster.pid` and `pg_wal/xlogtemp.*` left by a clean close are removed before open.
- A periodic VACUUM and CHECKPOINT still runs inside the store; the CHECKPOINT bounds how much WAL a reopen after a crash replays.
- First boot of a new store and the one-time conversion sync the written tree once instead of after every file: a fresh store is ready in under a second instead of 8 s, and a 45 MB snapshot converts in 0.3 s instead of 5 s, with the same bytes on disk before the first write is acknowledged.

---
## 🚀 **Unreleased** — a failed action with a skip keeps the rewind

### BUG FIXES AND IMPROVEMENTS

- When an action with a skip throws, the base reducer now keeps the rewound state and the skip, for every base-reducer version. It used to restore the pre-skip state and zero the skip while the stored operation kept it, so replicas holding the same log could end with different states after a load reshuffle.
- Existing documents whose stored history has a failed operation with a skip keep their old state while a write-cache keyframe at or after that operation exists. They converge once those keyframes are rebuilt (inspector admin op `rebuildKeyframes`, then the next cold rebuild) or the document is synced fresh. The document view catches up on the next write to that scope.

---

## 🚀 **Unreleased** — with documentDecisions on, a load places a late operation by timestamp, not by the sender's index

### 🔁 Fewer permanent divergences when a late operation arrives (documentDecisions on)

When a reactor loaded operations from a peer, it treated a local operation as preceding the batch whenever its local index was below the batch's lowest index on the peer. After reshuffles the two index spaces are unrelated (a switchboard can run hundreds of indexes ahead of a spoke). So a late operation stamped before a spoke's own newer ones was appended behind them, and the spoke's document differed from everyone else's for good.

With `documentDecisions` on (`REACTOR_DOCUMENT_DECISIONS=true`; off by default, and every replica that shares a document needs it, since each must place its own writes by timestamp):

- A local operation stamped after the earliest incoming operation is now always treated as concurrent, and the load reshuffles it into timestamp order.
- Operations on that same earliest timestamp still go by index, as before. A batch delivered whole keeps the sender's order unless the load reshuffles, which orders same-millisecond operations by action id, as before this change. When a catch-up splits a same-millisecond batch across loads, the sender's order holds only while the receiver's index for the first part is below the sender's index for the rest; otherwise the rest falls back to the reshuffle's tie-break, action id, as before this change.
- An execute batch whose actions are stamped out of order (for example `[a@100, b@90]`) is now stored in timestamp order (`b, a`), the order a peer that receives it split or reshuffles it places it in. Actions with equal timestamps keep their batch order on the author; a peer whose load reshuffles them still orders them by action id, as before this change.

With `documentDecisions` off, loads decide exactly as before.

**Trade-off:** with the flag on, a peer batch whose earliest operation is stamped before local operations now reshuffles them, even when the sender's index was ahead. Where the old rule appended, such a load now costs a reshuffle. If that reshuffle moves more operations than `maxSkipThreshold` allows, for example a spoke holding over 1000 operations stamped after a long-delayed peer operation, the load fails with `EXCESSIVE_SHUFFLE` instead of appending. Same-millisecond ties between different authors are still decided by index, as before. An out-of-order execute batch now applies in timestamp order on its author too, so an action that depends on a later-stamped one in the same batch can fail there, as it already could on any peer that received the batch split or reshuffled it.

---

## 🚀 **v6.2.3** — action signature integrity (#2894)

Shipped in 6.2.3. If every switchboard and Connect build already runs 6.2.3, skip this migration guide. Setting `CREATE_SIGNATURE_POLICY=legacy` (or Connect's `createSignaturePolicy: "legacy"`) there only makes new documents legacy (random ids, no signature requirement); it does not change their base-reducer.

### ✨ Highlights

1. **v2 action signatures on every write** — a signature is bound to one action in one document and branch, attributed to one user and key, and checked by every reactor that stores it
2. **Verification is on and enforcing by default** — the executor verifies each write when it first stores it; no host wiring
3. **New documents are v2-required** — they accept only v2-signed operations and take content-addressed ids instead of random UUIDs
4. **A trust policy decides which keys may sign as which users** — under `REACTOR_AUTH_ENFORCEMENT`, switchboard checks the Renown credential that binds a key to a wallet

---

### NEW FEATURES

#### 🔏 v2 action signatures

Every signer emits a v2 tuple: element [2] is `v2:` plus the base64url SHA-256 of the canonical JSON of `["v2", documentId, branch, scope, type, id, timestampUtcMs, input, signer.user.address, signer.user.networkId, signer.user.chainId, signer.app.key]`. The signed message layout is unchanged, so an older verifier still accepts a v2 tuple. `ISigner.signAction` takes the document and branch the action is written to, and `ReactorClient` resolves slugs to ids before signing. The executor signs the NOOP an `UNDO` becomes and the action a `REDO` rebuilds with the reactor's own signer.

```typescript
signAction(action: Action, target: { documentId: string; branch: string }, signal?: AbortSignal): Promise<Signature>;
```

#### ✅ Executor-owned verification, enforcing by default

The reactor verifies every write once, at admission: actions submitted to a mutation job and incoming operations in a load job, in-process and in pooled workers. A refused mutation fails with `InvalidSignatureError` (the code is in the message and on `code`); a load drops the refused operations and stores the rest. An unsigned action that names a `signer.user.address` is refused as `UNSIGNED_IDENTITY` on every document, so a write without a key cannot be decided as someone else. `signatureVerification: "log"` on the executor config records refusals without refusing. Each refusal emits `SIGNATURE_REFUSED`, counted as `reactor_signature_refusals_total{scheme,path,code}`.

#### 📄 v2-required documents, by default

`protocolVersions.signature: 2` makes a document v2-required. It refuses unsigned actions (`UNSIGNED_REQUIRED`) and legacy tuples (`SCHEME_BELOW_POLICY`). Its id is `base64url(sha256(canonicalJson({ documentType, createdAtUtcIso, nonce, protocolVersions })))`, 43 characters, so a document's requirement cannot change without changing its id and a v2-required document cannot take an id you choose. Every model's `utils.createDocument()`, `createEmpty()`, `drives.create()`, copies of legacy documents, and the documents Connect and switchboard create are now v2-required. Existing documents stay legacy.

```typescript
import { withSignaturePolicy } from "@powerhousedao/shared/document-model";

await client.createEmpty("powerhouse/document-model"); // v2-required, derived id
await client.createEmpty("powerhouse/document-model", {
  signaturePolicy: "legacy",
});
await client.drives.create({
  global: { name: "Drive" },
  signaturePolicy: "legacy",
});
await client.create(
  withSignaturePolicy(module.utils.createDocument(), "legacy", { id: "my-id" }),
);
```

#### 🎚️ Creation default override

One host-level setting picks what new documents are created as when the caller does not say. It never changes an existing document and does not change what a reactor accepts.

| Host        | Setting                                                                     |
| ----------- | --------------------------------------------------------------------------- |
| Library     | `ReactorClientBuilder.withCreateSignaturePolicy("legacy" \| "v2-required")` |
| Switchboard | `CREATE_SIGNATURE_POLICY=legacy` or `v2-required` (default)                 |
| Connect     | `connect.reactor.createSignaturePolicy` in `powerhouse.config.json`         |

`IReactorClient.getCreateSignaturePolicy()` reports it.

#### 🪪 Signature trust policy

A `SignatureTrustPolicy` (`ReactorBuilder.withTrustPolicy`, or `SignerConfig.trustPolicy`) is asked once per signed write whether `signer.app.key` may sign as `signer.user`. Without one, a signed write is refused while `REACTOR_AUTH_ENFORCEMENT` is on and accepted otherwise, because the auth scope trusts `signer.user.address`. Under `REACTOR_AUTH_ENFORCEMENT` switchboard installs `createRenownTrustPolicy` from `@renown/sdk`, which accepts a key when a Renown credential issued by the address's `did:pkh` delegates to it. The reactor's own key signing as its own user is always accepted.

The reactor's own user is read on every ask, so a login takes effect immediately. A host policy caches on (address, key) only. `createRenownTrustPolicy` refuses a missing credential at admission immediately, so a user's first operations must not be pushed before their Renown credential is visible to the receiving switchboard. A switchboard refuses to boot with `REACTOR_WORKERS` above 0, `REACTOR_AUTH_ENFORCEMENT` on and `RENOWN_SOURCE=self`, because its pooled workers would have no trust policy. `RemoteDocumentController` resolves a slug to the document id before it signs. `withSignaturePolicy(document, "v2-required", { id })` ignores `id` and derives the id.

Connect installs the same policy in its main-thread and SharedWorker reactors when `connect.reactor.featureFlags.authEnforcement` is on, reading credentials from `connect.renown.switchboardUrl` or `connect.renown.url`; with neither set the reactor fails to build.

### BREAKING CHANGES

#### Signature verification enforces by default

A write whose signature does not verify is refused. Tampered legacy input is refused at mutation admission. Set `signatureVerification: "log"` on the executor config to observe refusals first.

#### `REQUIRE_SIGNATURES` removed

The switchboard `REQUIRE_SIGNATURES` env var and `identity.requireSignatures` no longer exist; nothing reads them. Also removed: `SignerConfig.verifier`, `ReactorBuilder.withSignatureVerifier`, `WorkerPoolOptions.verifier`, `SignatureVerifierSpec` and `getRenownSignerConfig`'s `requireSignature` parameter. A v2-required document carries its own requirement.

#### New documents are v2-required, with content-addressed ids

**Before:** `module.utils.createDocument()` returned a legacy document with a random UUID, and code could overwrite `document.header.id` before creating it.

**After:** the document is v2-required and its id is derived from its header. Setting `document.header.id` on it makes its `CREATE_DOCUMENT` fail with `ID_MISMATCH`, and writing to it unsigned fails with `UNSIGNED_REQUIRED`.

**Migration:** use the id the document carries; for a chosen id, create it legacy with `withSignaturePolicy(document, "legacy", { id })`. Give every client that creates or writes documents a signer (`ReactorClientBuilder.withSigner`), or create legacy documents with `withCreateSignaturePolicy("legacy")`. A switchboard's default drive with a fixed `id` is created legacy.

#### Hosts need a signer to undo and redo on v2-required documents

A reactor with no signer stores the operations it synthesizes from `UNDO` and `REDO` unsigned, and every peer refuses them on a v2-required document. Give the reactor a signer (`ReactorBuilder.withSigner`, which `ReactorClientBuilder.withSigner` passes on) and, for pooled workers, a `workerSigner` spec. A switchboard whose Renown identity fails to initialize has no signer, so it creates legacy documents and logs a warning.

#### `IReactorClient.getCreateSignaturePolicy()`

`IReactorClient` gains `getCreateSignaturePolicy()`. An object implementing the interface by hand must add it.

### MIGRATION GUIDE

1. Upgrade every reactor in the fleet — switchboards and Connect builds — to this release before any of them creates v2-required documents. An older reactor stores whatever it would have stored before on a v2-required document and forwards it, and upgraded peers drop those operations.
2. During the rollout, set the creation default to legacy: `CREATE_SIGNATURE_POLICY=legacy` on switchboards, `connect.reactor.createSignaturePolicy: "legacy"` in Connect's config. Browser clients update on their own schedule; watch `reactor_signature_refusals_total` for refusals.
3. Make sure every host that writes documents has a signer: switchboard needs a Renown identity (`ph login`), and a library host needs `withSigner`.
4. Remove `REQUIRE_SIGNATURES` from deployments.
5. Once the whole fleet runs this release, drop the legacy override; new documents are then v2-required.

---

## 🚀 **v6.2.2**

### ✨ Highlights

1. **Document-level authorization** — a decision model that evaluates auth as a projection, with group principals and conditional rules behind a staged flag chain, plus a preflight that answers "may I?" before an action is submitted
2. **Attachments you can actually watch** — byte-level upload and download progress, working cancellation, and retry visibility, end to end from `IAttachmentClient` to the React hooks
3. **AI assistant in Connect** — an opt-in in-browser chat that talks to your own OpenAI-compatible endpoint and acts on the reactor, with approval gating for destructive tools
4. **Document version awareness** — Connect stops handing you a broken editor for a document newer than the installed model, and offers a previewed upgrade instead

---

### NEW FEATURES

#### 🔐 Reactor — Document Decisions and the Auth Scope

Authorization is now evaluated by a decision model that walks the operation stream, rather than by a permissions check bolted onto the write path. It ships behind a chain of feature flags, each requiring the one before it, so a deployment adopts exactly as much as it has been able to verify:

```typescript
// Each flag requires the one above it; anything unset is off.
featureFlags: {
  documentDecisions: true,  // evaluate decisions from the operation stream
  authEnforcement: true,    // read the auth scope as a second projection
  authGroups: true,         // match { group } principals via PHGroup documents
  authConditions: true,     // evaluate `where` clauses and { match } principals
}
```

Asking an older reactor for a later stage's flag is an unrecognized name rather than a flag that quietly does nothing — the reactor throws instead of appearing to enforce something it cannot deliver.

`authGroups` folds referenced `PHGroup` documents as derived projections and re-evaluates referencing documents when a group's membership changes. `authConditions` evaluates conditions against the executing scope's state, the subject, and the action input.

✅ **What to try:** turn on `documentDecisions` and `authEnforcement` in a staging reactor and watch rejected actions carry an explicit rejection reason through sync.

#### 🛡️ Authorization Preflight — Ask Before You Submit

A control no longer has to submit an action to discover it was not allowed. `evaluateActions` on the reactor subgraph predicts admission verdicts without submitting, and `useCanExecute` exposes that to React so a button can be disabled before it fails.

```typescript
const { canExecute } = useCanExecute(/* ... */);
```

The preflight also names the refusal when the relevant flags are off, so "denied" and "not evaluated" are distinguishable rather than both surfacing as a failure.

#### 🔐 Switchboard — `REQUIRE_AUTHENTICATED_CALLER`

Switchboard gained the one switch that expresses "authenticated callers allowed, anonymous not" — something neither `OPEN` (whose policy answers `true` to everything) nor `ADMIN_ONLY` (which locks out every non-admin) could express on its own.

```bash
# Admit authenticated callers, reject anonymous ones with a 401
export REQUIRE_AUTHENTICATED_CALLER=true
```

It defaults to off, so nothing changes for existing deployments. When on, every GraphQL request without a resolved caller — subgraphs, the supergraph, and the SSE subscription endpoint alike — is answered with a `401` (`{"error": "Authentication required"}`) before any resolver runs. CORS preflights (`OPTIONS`) are still admitted, as they never carry a token.

It refuses to boot without `RESOLVE_CALLER_IDENTITY=true` or `AUTH_ENABLED=true`: with identity resolution off, no bearer is ever read and it would reject every caller, including authenticated ones.

#### 📎 Attachments — Byte-Level Progress, Cancellation, and Retry Visibility

Upload and download progress is real now. Every single-item method on `IAttachmentClient` takes an options bag as its second parameter carrying `onProgress` and `throttleMs`, and download bytes are instrumented at a single site so presigned, switchboard, legacy and local reads all report by construction.

Cancellation started working on the fetch path too: `AttachmentUploadInput.signal` was documented as "checked between stages" and then dropped entirely at the transfer — neither fetch call passed one. It is forwarded now, in Node as well as the browser.

A new `XMLHttpRequest` upload transport supplies the byte events that `fetch` cannot observe for its own request body, and Connect uses it.

In React, `useAttachmentUpload` routes through `client.upload({ preprocessed })` instead of reimplementing the flow, so progress, dedup reporting and cancellation are identical to the non-React path:

```typescript
const { stage, progress, cancel, reset, result } =
  useAttachmentUpload(/* ... */);
// stage: "idle" | "hashing" | "reserving" | "uploading" | "done" | "error"
// progress: { percent, loaded, total, indeterminate }
```

`useAttachmentPreview` now exposes `attempt`, `maxAttempts` and `lastError` while it is still legitimately `loading`. A preview requested right after attaching used to be an indefinite spinner with no explanation, because the server's reference index only learns the document/ref pair once the operation has synced and been projected.

✅ **What to try:** upload a large file in Connect and watch a real percentage, then cancel it mid-transfer.

#### 🤖 Connect — In-Browser AI Assistant

Connect can mount a chat assistant that talks to a user-configured OpenAI-compatible endpoint and acts on the reactor. It is **disabled by default** and opt-in per deployment:

```json
// powerhouse.config.json
{
  "connect": {
    "ai": {
      "assistantEnabled": true
    }
  }
}
```

When enabled, a chat FAB appears bottom-right. The assistant is grounded in the current document id and switchboard endpoint, can introspect the switchboard GraphQL schema, and merges any `aiTools` a loaded package declares into its tool set via `DocumentModelLib.aiTools`. Tools marked with `destructiveHint` require explicit approval before they run, and the system prompt carries a secret-handling policy. Context is managed with a result budget and history compaction so long conversations stay within the model's window.

#### 🔄 Document Version Awareness and Upgrades

Opening a document produced by a newer document model than the one installed used to mean a broken editor. Connect now detects it and blocks the editor, showing a modal on both import paths and a warning toast with an update action.

The upgrade itself is previewed before it is applied — a dry-run field diff shows what will change — and is available programmatically:

```typescript
await client.upgradeDocument(documentIdentifier, toVersion, options, signal);
```

The executor validates the action's version and revision snapshot against the state the migration actually runs on; when a concurrent edit invalidates the snapshot, the upgrade is rebuilt from a fresh read and retried before the conflict is surfaced. `useDocumentVersionStatus` exposes the status to React, and replay failures now carry a typed `UnsupportedDocumentModelVersionError` instead of a generic error.

#### 🐳 Multi-Architecture Docker Images

The `switchboard` and `connect` images are now published for **`linux/amd64` and `linux/arm64`**. On Apple Silicon they run natively — no `platform: linux/amd64` pin, no Rosetta or QEMU emulation.

```yaml
# This is no longer needed in your compose file:
#   platform: linux/amd64
services:
  switchboard:
    image: cr.vetra.io/powerhouse-inc-powerhouse/switchboard:latest
```

✅ **What to try:** drop the `platform:` pins from your compose file and confirm `uname -m` inside the container reports `aarch64` on an M-series Mac.

#### ✍️ Renown — Server-Side Sessions and Pluggable Wallets

Renown gained server-side rendering support: `@renown/sdk/node` exposes `verifyRenownSession`, `readSessionClaims` and `serializeRenownSessionCookie`, and SSR auth resolves on the first render so the address-to-name flash is gone. Wallet adapters are now pluggable (Rainbow, Privy, mock), with headless Privy email login and chain pinning for whitelabel hosts.

---

### BREAKING CHANGES

#### Reactor — a job's operations are batched by default

`batchApplies` now defaults to **on**. A batched job's writes are atomic, so a job that fails partway through leaves nothing where it used to leave the operations it had already applied.

**Migration:** a half-applied job is not a state anyone asked for, so this is the better default. If a deployment depends on the old behaviour, set `batchApplies: false` in `JobExecutorConfig`.

#### `reactor-attachments` — `IAttachmentClient` single-item methods take an options bag

Every single-item method now takes one options bag as parameter 2 carrying `onProgress` and `throttleMs`, and the trailing positional `onStage` is gone. Arity drops from 3 to 2 everywhere.

**Migration:** move `onStage` into the options bag as `onProgress`. Note that `download()` resolves with `downloading` as its last event and `loaded: 0` — byte events and the terminal `done` arrive as the caller reads the stream.

#### `reactor-attachments` — `IAttachmentUpload.send(data, options?)`

**Before (v6.2.1):**

```typescript
send(data: Blob): Promise<void>;
```

**After (v6.2.2):**

```typescript
send(data: Blob, options?: { onProgress?: ...; signal?: AbortSignal }): Promise<void>;
```

**Migration:** none required for most implementers. The options bag is optional, so TypeScript lets implementations keep their narrower signatures — `DirectAttachmentUpload`, `S3AttachmentUpload` and every existing `send(` call site need no edits.

#### `reactor-browser` — `useAttachmentUpload` returns `stage` and an object `progress`

**Before (v6.2.1):**

```typescript
const { status, progress } = useAttachmentUpload(/* ... */);
// status: UploadStatus enum
// progress: number, 0..1 — and a lie: 0 before the await, 1 after
```

**After (v6.2.2):**

```typescript
const { stage, progress, cancel, reset, result } =
  useAttachmentUpload(/* ... */);
// stage: "idle" | "hashing" | "reserving" | "uploading" | "done" | "error"
// progress: { percent /* 0-100 */, loaded, total, indeterminate }
```

**Migration:** the `UploadStatus` enum is removed — replace it with the string union. Divide by 100 if you were feeding a 0..1 progress bar, or read `percent` directly. `cancel`, `reset` and `result` are new.

#### `reactor-browser` — `useAttachmentPreview` return value grows

**Migration:** none required. `stage`, `progress`, `attempt`, `maxAttempts` and `lastError` are added; the existing `url`, `header`, `loading` and `error` fields are unchanged.

#### `reactor-browser` — `useRenownLoginMethods` drops its first argument

**Before (v6.2.1):**

```typescript
useRenownLoginMethods(adapters, labels?)
```

**After (v6.2.2):**

```typescript
useRenownLoginMethods(labels?)
```

**Migration:** drop the first argument. The hook reads the mounted `RenownWalletProvider`'s adapters, so the provider's snapshot is now the single source of truth. A login UI no longer has to be inside the provider's subtree — and the list is empty when no provider is mounted.

#### `@renown/sdk` — `build()` no longer re-authenticates a stored user

**Migration:** the browser builder revalidates in the background (non-blocking, fail-open) and the node builder blocks. Callers relying on the old automatic re-auth must call `renown.revalidate()` explicitly.

---

### MIGRATION GUIDE

1. Update every `@powerhousedao/*` dependency and `ph-cmd` to `6.2.2`.
2. If you implement `IAttachmentClient` or call its single-item methods, move the positional `onStage` argument into the options bag as `onProgress`.
3. Replace `UploadStatus` with the `stage` string union, and read `progress.percent` (0-100) instead of a 0..1 number.
4. Drop the first argument from every `useRenownLoginMethods(adapters, ...)` call site.
5. If you relied on `BaseRenownBuilder.build()` re-authenticating a stored user, add an explicit `renown.revalidate()`.
6. If a deployment depends on a failed job leaving its already-applied operations behind, set `batchApplies: false`.
7. Remove `platform: linux/amd64` pins for `switchboard` and `connect` from your compose files.

---

### BUG FIXES AND IMPROVEMENTS

- **⚡ Batched job applies** — one advisory lock and one guarded insert per batch instead of per operation; the default issues 18 `Operation` inserts where forcing it off issues 909.
- **🔄 Sync channel binding** — a channel is adopted on the first authenticated poll and the rest are refused; the address a channel is bound to is recorded, and one remote's outbox is bounded.
- **🔍 Document id collisions** — `exists()` answers whether an id is taken, `isDocumentIdTaken` joins the client surface, and an id collision is now distinguishable from a stale-read race.
- **📦 Connect PWA** — dynamic packages can contribute to the PWA configuration, OS-level document imports are handled, and PWA overrides are configurable via runtime config.
- **🗂️ Local default drives** — Connect creates local default drives on first boot, `addDrive` accepts a configured id, and `connect.drives.defaultDrives` accepts local entries.
- **🛠️ GraphiQL** — the explorer prefills from `explorerURLState`.
- **🛠️ Reactor benchmarks** — a records CLI, JSONL benchmark and task records, and a viewer that plots runs over time and ties findings to the commits that fixed them.
- Plus a large number of reactor, reactor-api and reactor-browser fixes across sync, replay, projections and the document-model editor.

---

## 🚀 **v6.1.0** — May–Jun 2026

### ✨ Highlights

1. **Multi-worker Reactor** — Projection and job execution can now run across a pool of worker threads with sticky per-document routing, idempotent execution, and dynamic model loading
2. **Product analytics with OpenPanel** — Consent-gated OpenPanel analytics in Connect, tracking both UI events and document operations
3. **Run Connect under a path prefix** — New `PH_CONNECT_BASE_PATH` lets Connect serve from a sub-path behind a reverse proxy, plus dark-mode styling and embed-friendly rendering
4. **EIP-712 credential signing in Renown** — Verifiable, signature-checked credentials for login

---

### NEW FEATURES

#### ⚙️ Reactor — Projection Workers & Worker Pool

The reactor can now distribute document projection and job execution across a pool of worker threads instead of running everything on the main thread. This is built on a new worker protocol with a parent-side IPC wrapper, a sticky router that pins a document to a worker, idempotent execution keyed on operation id, and dynamic document-model loading inside workers.

The worker pool is configured through the reactor builder. When `workerPool` is enabled it requires the document-model specs and worker DB/signature configuration:

```typescript
// enabling the worker pool requires specs + worker config on the builder
builder
  .withDocumentModelSpecs(specs)
  .withWorkerDbConfig(dbConfig)
  .withWorkerSignatureVerifierSpec(verifierSpec)
  .withWorkerPool({ enabled: true, numWorkers: 4 });
```

The build validates this up front — enabling the pool without `withDocumentModelSpecs`, `withWorkerDbConfig`, or `withWorkerSignatureVerifierSpec` throws with an explicit message rather than failing at runtime.

✅ **What to try:** Run a heavy-write benchmark with the worker pool enabled and compare reactor throughput against single-threaded mode.

#### 📊 OpenPanel Analytics in Connect

Connect now integrates [OpenPanel](https://openpanel.dev) analytics with consent gating and user identification. It can track both UI events and document operations (via a dedicated processor), with a pre-init event buffer so nothing is lost during startup.

Configure it through environment variables:

```bash
PH_CONNECT_OPENPANEL_CLIENT_ID="your-client-id"
PH_CONNECT_OPENPANEL_API_URL="https://your-openpanel-host"
PH_CONNECT_OPENPANEL_TRACK_UI_EVENTS="true"
# Track document operations via the OpenPanel processor
PH_CONNECT_OPENPANEL_TRACK_OPERATIONS="true"
```

Analytics only mount after consent is given, and the `useOpenPanel` hook safely swallows synchronous and asynchronous tracking errors so instrumentation never breaks the app.

✅ **What to try:** Set a client id, accept the consent banner, and watch UI and operation events land in your OpenPanel dashboard.

#### 🧭 Serve Connect Under a Path Prefix

Connect can now run under a sub-path (e.g. behind a reverse proxy at `/app`) by setting `PH_CONNECT_BASE_PATH`. The value is normalized and applied to both the Vite asset base and the client router basename, so a bare `app` or `/app` becomes `/app/` consistently.

```bash
PH_CONNECT_BASE_PATH="/app" ph connect build
```

#### 🌗 Dark Mode

Connect now ships dark-mode classes across its shell and components (skeleton, banners, cookie banner, error boundary, and more), giving the app a consistent dark theme. ([#2629](https://github.com/powerhouse-inc/powerhouse/pull/2629))

#### ✍️ Renown — EIP-712 Credential Signing & Verification

A new credential module in `@renown/sdk` signs and verifies credentials using EIP-712 typed data (via viem):

```typescript
import {
  buildAndSignCredential,
  recoverCredentialSigner,
  verifyCredentialSignature,
} from "@renown/sdk";
```

`Renown.login` now rejects credentials whose EIP-712 proof doesn't match the issuer address, or whose proof domain `chainId` doesn't match the DID. Malformed proofs return `false` rather than throwing. The credential types are also re-exported from `@powerhousedao/reactor-browser`.

#### 🗂️ Registry — CDN Hardening

The package registry's CDN layer now sends explicit cache headers on responses, returns `503` on upstream errors instead of masking them, and uses a leaner warm-up path.

#### 🧰 `ph init --clone <path>`

`ph init` gained a fast-path flag for scaffolding a new project from an existing local project. It works with `--npm`, rejects yarn/bun, and throws on errors instead of failing silently.

```bash
ph init my-project --clone ./path/to/existing-project --npm
```

> Note: this flag was briefly named `--template` during the dev cycle and renamed to `--clone` so `--template` can later mean a project-type preset.

#### 🔗 Connect Remote-Drive Improvements

- **Wait for sync before URL selection** — Connect waits for a remote drive's initial sync before selecting it via URL slug, and materializes default drives before slug resolution
- **`addRemoteDrive` await-initial-sync option** — `reactor-browser` can now await the initial sync when adding a remote drive
- **Embed mode** — Connect suppresses its chrome when rendered inside an embed

---

### IMPROVEMENTS

- **Lighter installs** — `rolldown`, `fastify`/`mercurius`, and `@sentry/core` are now optional peer dependencies, so consumers only pull them when needed
- **Sentry 9 → 10 and OpenTelemetry v1 → v2** migration across switchboard, reactor-bench, and profiling
- **document-model reducer hardening** — validates operation name format, throws on missing target id, fails on duplicate ids in error/example/move reducers, lets delete recover duplicates (validating move first), and seeds document-scope operations on create
- **Attachment service** is now wired into the switchboard options
- **reactor-api** correctly loads subgraphs from registry packages and surfaces real load failures instead of swallowing them
- **codegen** dedupes `react`, `date-fns`, `vite`, and `rolldown` in generated projects

---

### BUG FIXES

- reactor-browser: fixed renown request spam that was breaking login
- reactor: `delete` no longer fails on orphaned documents
- document-drive: properly handles unicode and control characters
- switchboard: fixed fetch bindings
- builder-tools: allow `blob:` `worker-src` in the Connect CSP so document download works
- reactor-attachments: buffer the upload blob (browser limitation workaround)
- ci: bump Playwright to 1.60.0 to fix install hang on Node 24.16+ ([#2669](https://github.com/powerhouse-inc/powerhouse/pull/2669))

---

## 🚀 **v6.0.0** — Jan–May 2026

### ✨ Highlights

1. **Redesigned Reactor with sync reliability** — Complete rewrite of the write model, sync pipeline, and job system with quarantine, dead letters, paging, and FIFO batching
2. **Vetra Package Ecosystem** — Private npm-compatible registry, `ph publish/install/unpublish`, and dynamic package loading at runtime in Connect and Switchboard
3. **Reactor Attachments** — New `reactor-attachments` package for document-linked file storage with reservations, direct upload, and soft-delete
4. **Switchboard Load Balancer** — Built-in `switchboard-lb` for multi-node deployments with least-conn routing and drive-id-based pinning
5. **Full Observability** — OpenTelemetry metrics, Sentry source map uploads, Prometheus exporter, and OTel-to-Sentry span bridging

---

### NEW FEATURES

#### ⚙️ Reactor — Rewritten Write Model & Sync Engine

The reactor's core write model was fundamentally rearchitected to unify transactions with execution context. The sync pipeline gained per-document quarantine (instead of blocking entire remotes), a persistent dead-letter store, buffered batched mailboxes, abort signals on GQL channels, and cursor-based paging for large sync batches.

Key additions:

- **DocumentIntegrityService** — validates and rebuilds document keyframes/snapshots
- **Sync paging** — `getOperations` now pages across scopes
- **Job timeout** via abort signals propagated through the entire job pipeline
- **Yield utilities** for cooperative scheduling in the job executor
- **Exponential backoff + jitter** on retries
- **`test-sync-queue` CLI app** for detecting sync drift on large drives

```bash
# New profiling script for direct reactor performance testing
npx tsx profiling/reactor-direct.ts --docs 1000 --otel
```

#### 📦 Vetra Package Ecosystem

A full end-to-end package ecosystem now powers Powerhouse apps. A private npm-compatible registry (Verdaccio-backed) hosts packages, and the CLI, Connect, and Switchboard all integrate with it.

**New CLI commands:**

```bash
# Publish a built package to the Powerhouse registry
ph publish

# Install from the registry (uses Powerhouse registry by default)
ph install @your-org/your-package

# Unpublish a package and purge the CDN cache
ph unpublish @your-org/your-package@1.0.0
```

**Dynamic loading:** Connect and Switchboard load processors and subgraphs at runtime from the HTTP registry — no rebuild required when new packages are published.

**Auto-discovery:** Connect automatically finds and installs the correct package when it encounters an unknown document type.

**Version picker:** The Connect UI lets users choose specific dist-tag versions when installing packages.

```json
// powerhouse.config.json
{
  "registry": "https://your-registry-url"
}
```

#### 📎 Reactor Attachments

New `reactor-attachments` package provides document-linked file storage, integrated directly into the reactor and switchboard.

Features:

- Upload reservations + direct upload to storage
- Switchboard transport implementation
- `HEAD` support, soft-delete, and case-insensitive hash indexing
- `Attachment-Metadata` headers

#### ⚖️ Switchboard Load Balancer

New `switchboard-lb` package provides HTTP load balancing for multi-node Switchboard deployments:

- **M1:** Least-connections proxying of upstream routes
- **M2:** Request pinning across restarts
- **M3:** Rewrite to drive-id header for deterministic routing

#### 📊 OpenTelemetry & Sentry Observability

```bash
# Enable OTel metrics export from Switchboard
OTEL_EXPORTER_OTLP_ENDPOINT=http://tempo:4318 ph switchboard start

# Prometheus metrics (opt-in)
PROMETHEUS_METRICS=true ph switchboard start
```

- New `opentelemetry-instrumentation-reactor` package for distributed tracing across reactor internals
- Sentry source maps uploaded in CI and releases tagged automatically
- OTel spans bridged to Sentry for unified error correlation
- Opt-out error reporting for `ph-cli` and `ph-cmd` via config
- Lightweight Sentry SDK replaces full SDK in CLI

#### 🪝 `useDocumentSafe` Hook

```typescript
import { useDocumentSafe } from "@powerhousedao/reactor-browser";

function MyEditor({ documentId }: { documentId: string }) {
  const { document, error, isLoading } = useDocumentSafe(documentId);
  if (isLoading) return <Spinner />;
  if (error) return <ErrorBanner error={error} />;
  return <Editor document={document} />;
}
```

Replaces the pattern of calling `useDocument` and catching thrown errors — now surfaces error and loading state as first-class values.

#### 🤖 `ph code` Subcommand — AI Agent Harness

```bash
# Launch an AI-assisted code generation session
ph code
```

New subcommand that wires Mastra and ph-clint into the CLI for AI-powered code assistance scoped to your Powerhouse project.

#### 🛡️ Per-Document Authentication

- **Signature verification** on Switchboard: operations must carry a valid app-key signature
- **Per-document protection model**: configure which documents require authentication
- `ph login` / `ph logout` / `ph access-token` login flow now implemented in the Renown SDK and forwarded by the CLI

#### 🔧 Codegen Improvements

- **Versioned reducers by default** — reducers are version-stamped at generation time
- **`satisfies DocumentModelModule`** instead of type casts
- **CI/CD + Docker templates** scaffolded by `ph init` for new projects
- **Vitest coverage** scaffolded with reducer threshold checks
- **Separate `ph generate` commands** for reducers, editors, and processors
- **AGENTS.md template** with editor drag-and-drop guidance and reducer testing playbook
- **E2E codegen tests** for processor and subgraph generation

#### 🖥️ Connect Improvements

- **Processor inspector** panel showing live processor state
- **Offline preview** for locally installed packages (bundled into Connect)
- **PGlite migration banner** for DB version transitions
- **Dump & import** for local PGlite database
- **Version picker** UI for dist-tag selection
- **Git hash display** in settings/URL for build traceability
- **Drive info** shown in settings menu
- **JSON viewer** in operations tooltip
- **Retry on startup** for default drives with backoff

#### 📡 Reactor MCP

The `reactor-mcp` package now creates a fresh `McpServer` per `/mcp` request, fixing concurrent transport collision when multiple clients connect simultaneously.

---

### IMPROVEMENTS

- **tsdown** replaces the previous build toolchain across all packages: `analytics-engine`, `builder-tools`, `ph-cli`, `ph-cmd`, `registry`, `shared`, `design-system`
- **Separate node/browser processor bundles** — processors now publish distinct `node` and `browser` entrypoints
- **Tree-shaking** — `sideEffects: false` added to generated package boilerplate; pglite, jszip, and renown crypto are now lazy-loaded
- **Document cache** made compatible with GraphQL clients directly
- **Remote document controller** in `reactor-browser` for server-driven document state
- **Single batch query** in `reactor-browser` for pulling operations on remote controllers
- **Switchboard**: dynamic model loading behind `DYNAMIC_MODEL_LOADING` env var; OTel provider registration ordering enforced
- **Registry**: SSE + webhook publish notifications; npm uplink for transparent CDN fallback; Renown JWT auth in front of Verdaccio
- **`ph-cmd`** now delegates `init` and all forwarded commands to the versioned `ph-cli` binary — version pinning works correctly
- **`ph migrate`** now runs against the target codegen version with `--force` flag available
- **`ph install`**: `--allow-build` flag supported; prompts for dist-tag on prerelease publish

---

### BUG FIXES

- Reactor: orphan reshuffle and cross-batch FIFO bugs fixed; documents with out-of-order `ADD_RELATIONSHIP` now correctly backfilled
- Reactor: deleted documents no longer returned by queries; jobs targeting deleted documents are not retried
- Reactor: GQL channel now correctly handles abort signals, backpressure, and dead-letter placement
- Connect: PGlite idb cleared on storage wipe to avoid flush race; duplicate document models deduplicated by type+version
- Switchboard: falls back to a free port on `EADDRINUSE` and propagates to Vetra
- Switchboard: `migrate` command now honors correct env vars
- Registry: concurrent tarball extraction prevented; correct package version resolved on CDN
- ph-cli: lazy-loaded for faster startup; `PH_REGISTRY_URL` env takes precedence over config
- Design system: static asset paths fixed post-tsdown migration; icons path corrected

---

### ⚠️ BREAKING CHANGES

**Node.js 24 is now the minimum supported version.**

```bash
# Check your Node version
node --version  # must be >= 24.0.0

# Install Node 24 via nvm
nvm install 24 && nvm use 24
```

**`DriveEditor` renamed** — a bulk rename was applied across all packages. Search your codebase for old `DriveEditor` references and update as directed by TypeScript.

**Generated subgraph code should be deleted** — subgraphs are now generated and loaded at runtime. Delete any `src/subgraphs/` directory in your project to avoid conflicts.

```bash
rm -rf src/subgraphs/
```

## 🚀 **v5.3.0**

### ✨ Highlights

1. **Authentication & Permissions** - CLI authentication and document-level permission system on Switchboard
2. **Improved code generation with TS Morph and templates** - Faster, more reliable code generation and templates are easier to maintain
3. **Runtime Document Model Subgraphs** - No more generated subgraph code to manage

### NEW FEATURES

#### 🔐 CLI Authentication

New CLI commands for authentication workflows:

**`ph login`** - Authenticate with your Powerhouse identity

```bash
ph login
```

**`ph access-token`** - Generate access tokens for API authentication

```bash
ph access-token
```

#### 🛡️ Document Permission Service

A new permission system that provides fine-grained access control at the document level for Switchboard

**Key Features:**

- **Operation Permissions** - Control who can perform specific operations on documents
- **Document Group Permissions** - Organize documents into groups with shared access rules
- **Feature Flag** - Enable/disable via configuration

The permission service can be enabled via environment variable or configuration. When enabled, all document operations are validated against the permission rules.

#### Runtime Document Model Subgraphs

Document model subgraphs are now automatically available on Switchboard at runtime.
**Action required:** Previously generated subgraphs should be deleted to avoid conflicts.

#### React Hooks Changes

**Bug Fixes**

- _Bug fix_: Hooks that return multiple documents now correctly update when any of the documents changes
- Improved React Suspense integration to avoid triggering loading states on every document update

**Imperative document hooks**

Added `useGetDocument` and `useGetDocuments` hooks to allow fetching documents imperatively.

```typescript
const getDocument = useGetDocument();

const onDocumentSelected = async (id: string) => {
  // Document is only fetched when the callback is invoked
  const document = await getDocument(id);
};
```

**Handle result of dispatched actions**

The `dispatch` function now accepts two optional callbacks:

- `onErrors` - invoked with any errors thrown by the reducers when processing the actions.
- `onSuccess` - invoked with the updated document.

These callbacks are useful to update the UI or perform other actions based on the result of the dispatched action.

**Usage:**

```typescript
const [document, dispatch] = useDocumentById(documentId);

dispatch(
  myAction,
  // Handle errors (e.g., show toast notification)
  (errors) => {
    alert(errors);
  },
  // Handle success
  (document) => {
    console.log("Document updated:", document);
  },
);
```

### MIGRATION STEPS

#### ph migrate

Run `ph migrate` to automatically apply some necessary migrations to your project.

#### Editor Style Updates

The padding added by Connect when displaying the editor has been removed. Each editor is now able to control its own padding.

#### Delete document model subgraphs

Delete the document model subgraphs from your project to avoid conflicts with the automatically generated subgraphs.

#### vitest.config.ts Configuration Update

For existing projects generated before this release, update your project configuration files to exclude `vitest.config.ts` from TypeScript compilation and add it to ESLint's allowed project list:

**In `tsconfig.json`:**

```json
{
  "exclude": ["node_modules", "dist", "eslint.config.js", "vitest.config.ts"]
}
```

**In `eslint.config.js`:**

```javascript
{
  languageOptions: {
    parserOptions: {
      projectService: {
        allowDefaultProject: ["eslint.config.js", "vitest.config.ts"];
      }
    }
  }
}
```

This prevents issues with `package.json` imports in vitest.config.ts being copied to the dist folder during compilation.

### BUG FIXES AND IMPROVEMENTS

#### Connect UI/UX

- Renaming a file now also updates the document name
- Fixed scroll overflow issues in files list
- Better default styling for editors and codegen templates
- Enhanced drive header with info menu, share menu, and Vetra Academy links

#### Document Export

- Fixed document extension handling when exporting documents
- Improved document response naming consistency
- Better error handling in export functionality

#### Document Editor Boilerplate

- The document editor boilerplate has been updated to provide a better starting point for custom editors.

### DOCUMENTATION (Now also live on https://academy.vetra.io)

**Authorization & Permissions:**

- [Reactor API Authorization](https://staging.powerhouse.academy/academy/MasteryTrack/BuildingUserExperiences/Authorization/Authorization) - Role-based access control configuration
- [Document Permission System](https://staging.powerhouse.academy/academy/MasteryTrack/BuildingUserExperiences/Authorization/DocumentPermissions) - Fine-grained document-level permissions

**Connect Tools:**

- [Inspector Modal](https://staging.powerhouse.academy/academy/MasteryTrack/ConnectTools/InspectorModal) - Database & reactor explorer

**Other Updates:**

- Updated hooks documentation
- Vetra Studio usage guides

### **Document Model Subgraphs**

Document model subgraphs are now available automatically on Switchboard. You should delete the generated subgraphs from your project to avoid conflicts.

## 🚀 **v5.1.0**

### ✨ Highlights

1. **Inspector Tools** - New debugging tools for database and sync operations
2. **Renown Login Component** - Improved authentication UI
3. **Sync Architecture** - New reactor client with GraphQL sync channels (WIP 🚧)
4. **Cryptographic Signing (Preview)** - Document and operation signing capabilities (WIP 🚧)

### NEW FEATURES

#### 🔍 Inspector Tools

New debugging components inside Connect to help developers understand what's happening under the hood of the reactor:

- **DB Explorer** - Browse and inspect tables in the local PGlite database
- **Remotes Inspector** - View configured sync remotes and their status
- **Channel Inspector** - Debug sync channels of the reactor (inbox, outbox, dead letter queues)

These tools can be enabled via feature flags. See the [Inspector Modal documentation](https://staging.powerhouse.academy/academy/MasteryTrack/ConnectTools/InspectorModal) for details.

#### 🔐 Renown Login Component

Improved authentication UI component with:

- Better user experience for wallet-based authentication
- Playwright end-to-end tests for reliability
- ConnectCrypto and Renown ID now available in hooks

#### 🔄 Sync Architecture Improvements

Major improvements to the synchronization system. We are staging big changes ahead of migrating to the new reactor architecture.

- **Reactor Client** - New client for Connect-to-Switchboard sync
- **GraphQL Channels** - Push/pull channels for bidirectional sync
- **WebSocket Subscriptions** - Real-time updates via GraphQL subscriptions
- **Conflict Resolution** - Improved handling of concurrent modifications

#### ✍️ Cryptographic Signing (Preview)

Initial support for document and operation signing:

- Connect crypto signer and verifier
- Document creation signatures
- All actions can now be signed

> **Note:** This feature is in preview and the API may change in future releases.

### IMPROVEMENTS

- **Healthcheck Routes** - Added `/health` endpoint for Connect and Switchboard for deployment monitoring
- **Feature Flags System** - Global context for managing feature flags across hooks
- **Logging Interface** - Improved debugging output
- **Docker Workflow** - Added docker build and publish workflow for Academy

### BUG FIXES

- Fixed Safari drag-and-drop with empty dataTransfer.items
- Fixed circular imports across multiple packages
- Improved HMR (Hot Module Replacement) for external packages
- Fixed document storage with better id/slug resolution

### DOCUMENTATION

- Updated Todo List tutorial with diff-based approach
- New Vetra commands documentation
- Reactor MCP documentation updates

---

## 🚀 **v5.0.0**

✨ **Highlights**

This release introduces four major changes:

1. **Vetra Development Workflow** (`ph vetra`) - A complete development environment for building Powerhouse packages
2. **AI-Assisted Package Development** - Build document models interactively using Claude Code and Model Context Protocol (MCP)
3. **New React Hooks** - Simplified hooks for document editor development
4. **React 19 Upgrade** - Updated to React 19 with latest features and improvements

## NEW FEATURES

### **Vetra Development Workflow** (`ph vetra`)

A complete development environment for building Powerhouse packages with real-time collaboration and code generation.

**What is Vetra?**

Vetra provides an integrated development flow that combines:

- Local Switchboard server
- Connect Studio UI for visual editing
- Real-time document synchronization
- Automatic code generation for document models, editors, processors and subgraphs
- Support for remote Vetra drives

**Key Features:**

- Start a complete development environment with one command: `ph vetra`
- Hot reload for document models and editors during development (`--watch`)
- Interactive code generation mode (`--interactive`)
- Connect to remote drives for collaborative development

**Getting Started:**

```bash
# Start Vetra with defaults
ph vetra

# Development mode with hot reload
ph vetra --watch

# Interactive code generation
ph vetra --interactive

# Connect to a remote drive
ph vetra --remote-drive https://switchboard.phd/d/vetra
```

### **AI-Assisted Package Development** (Model Context Protocol)

Build document models interactively using Claude Code through the Model Context Protocol (MCP) server.

**What is reactor-mcp?**

The reactor-mcp server exposes Powerhouse's document model system to AI assistants like Claude Code, enabling:

- Accessing and interacting with documents available on a Switchboard instance
- Interactive document model creation through conversation
- State schema design assistance
- Operation and reducer implementation
- Document editor UI implementation
- Real-time validation and feedback

**Available MCP Tools:**

Document Operations:

- `createDocument` - Create a new document
- `getDocument` - Retrieve a document by ID
- `getDocuments` - List documents in a drive
- `deleteDocument` - Delete a document
- `addActions` - Add actions to a document

Drive Operations:

- `getDrives` - List all drives
- `addDrive` - Create a new drive
- `getDrive` - Get a specific drive
- `deleteDrive` - Delete a drive
- `addRemoteDrive` - Connect to a remote drive

Document Model Operations:

- `getDocumentModels` - Get list of available document models
- `getDocumentModelSchema` - Get the schema of a specific document model

**Getting Started:**

1. Projects are generated with Claude Code pre-configured:

```bash
ph init
```

2. Start Vetra to start the MCP:

```bash
ph vetra
```

3. Ask Claude to help build your document model:

```
"Create a document model for tracking project milestones with completion status, deadlines, and dependencies"
```

4. Claude will guide you through:
   - Requirements gathering
   - State schema design
   - Operation definition
   - Reducer implementation
   - Code generation

**Workflow:**

1. Describe your requirements to Claude
2. Review and approve the proposed design
3. Claude creates the model using MCP tools
4. Code is generated automatically
5. Test and iterate in Vetra environment

## BREAKING CHANGES

### **New Hooks-Based State Management System**

The most significant change in v5.0.0 is the introduction of a comprehensive hooks-based state management system. This fundamentally changes how editors should be implemented.

**What Changed:**

- State management has been moved to reactor-browser hooks
- New hooks for accessing documents, drives, folders, and UI state
- Event-based updates replace direct state manipulation
- Simplified editor implementation patterns

**Impact on Editors:**

- Document and Drive editors need to adopt the new hook patterns from `@powerhousedao/reactor-browser`
- Navigation and selection state is now managed through hooks instead of props

**Learn More:** Complete hooks documentation and examples are available at https://staging.powerhouse.academy/academy/APIReferences/ReactHooks

**Migration Required:** Existing editors will need to be refactored to use the new hooks API. See Migration Guide below.

### **React 19 Upgrade**

This release upgrades to React 19, which includes breaking changes.

**What You Need to Know:**

- Review the official React 19 upgrade guide: https://react.dev/blog/2024/04/25/react-19-upgrade-guide
- Most React 18 code will continue to work, but deprecated patterns should be updated
- New React 19 features are now available

### **DocumentToolbar Component**

A new `DocumentToolbar` component is now available for editors to provide standard document operations UI. This replaces the previous config-based approach with a more flexible component-based implementation.

**What Changed:**

Previously, the document toolbar was configured using editor config parameters:

```typescript
// Old approach (v4.x)
{
  disableExternalControls: true,
  documentToolbarEnabled: true,
  showSwitchboardLink: true,
  timelineEnabled: true,
}
```

Now, you import and use the `DocumentToolbar` component directly in your editor:

```typescript
// New approach (v5.0)
import { DocumentToolbar } from "@powerhousedao/design-system";

<DocumentToolbar
  enabledControls={["undo", "redo", "export", "history"]}
/>
```

**Key Features:**

- **Flexible Control Configuration**: Choose which controls to display with `enabledControls` prop
- **Undo/Redo Operations**: Built-in support for document undo and redo
- **Export Functionality**: Document export with customizable handler
- **Revision History**: Access to document revision history
- **Switchboard Integration**: Automatic link generation for remote drives
- **Customizable Handlers**: Override default behaviors with custom callbacks

**Available Controls:**

- `undo` - Undo last operation
- `redo` - Redo last undone operation
- `export` - Export document
- `history` - Show revision history

**Migration Steps:**

1. Remove old config parameters from your editor configuration
2. Import `DocumentToolbar` from `@powerhousedao/design-system`
3. Add the component to your editor JSX with desired props
4. Customize behavior with optional callbacks (`onClose`, `onExport`, `onSwitchboardLinkClick`)

### **`ProcessorFactory` Signature Change**

The `ProcessorFactory` now takes a `PHDocumentHeader` instead of a `driveId`.

**Before (v4.x):**

```typescript
export type ProcessorFactory = (
  driveId: string,
) => ProcessorRecord[] | Promise<ProcessorRecord[]>;
```

**After (v5.0):**

```typescript
export type ProcessorFactory = (
  driveHeader: PHDocumentHeader,
) => ProcessorRecord[] | Promise<ProcessorRecord[]>;
```

**Migration Steps:**

1. Update your processor factories to take a `PHDocumentHeader` instead of a `driveId`
2. If necessary, regenerate your processor with `ph generate` to get the latest changes

### **Type Parameters Removed**

The `Action` type parameters have been removed, `Operation` type parameters have been removed, and the last `PHDocument` type parameter has been removed.

**Before (v4.x):**

```typescript
const action: Action<MyDocModelActionType, unknown> = {
  type: "my-action",
  input: {
    name: "John Doe",
  },
};
```

**After (v5.0):**

```typescript
const action: Action<unknown> = {
  type: "my-action",
  input: {
    name: "John Doe",
  },
};
```

### **`OperationScope` Removed**

Previously, an enum existed called `OperationScope` that was used to define the scope of an operation. This has been removed and replaced with a string type.

**Before (v4.x):**

```typescript
const operation: Operation = {
  scope: OperationScope.Global,
};
```

**After (v5.0):**

```typescript
const operation: Operation = {
  scope: "global",
};
```

### **`PHBaseState` Changes**

The `PHBaseState` type has a number of changes:

- It no longer has a type parameter
- `document` and `auth` scopes are now required

### **`Action` and `Operation` Changes**

The `Action` and `Operation` types have a number of changes:

- `Operation` no longer extends `Action`, it _has_ one
- Some fields have been renamed or removed

### **`ExtendedState` Removed**

This includes `createExtendedState`, `ExtendedStateFromDocument`, and `CreateExtendedState` functions.

## IMPROVEMENTS

### **Improved Connect Build System**

The `ph connect build` and `ph connect preview` commands have been completely reimplemented.

**Key improvements:**

- More reliable production builds
- Better handling of external packages
- Improved build performance
- Cleaner build output

### **Hot Module Replacement (HMR) for External Packages**

Development experience has been significantly improved with HMR support for external packages.

**What this means:**

- Changes to external document models and editors update instantly during development
- Faster iteration cycles when building custom packages
- No more full page reloads when editing external code

### **Relational Database Processors with Namespacing**

Operational processors now support namespace isolation per drive.

**Key features:**

- Each drive gets its own database namespace
- Prevents data conflicts between processors
- Better data organization and querying
- Schema generation with `ph generate schema` command

## MIGRATION GUIDE

This release includes several breaking changes. Here's what you need to update:

1. **Project Structure** - Significant changes require creating a new project or applying manual updates
2. **Document Models** - Must be regenerated with new templates
3. **Editors** - Must adopt new hooks-based API
4. **DocumentToolbar** - Config-based approach replaced with component
5. **ProcessorFactory** - Signature change requires updates
6. **Document Creation** - New pattern for creating documents
7. **Server Interface** - Simplified method signatures

### **Update your project**

There are significant breaking changes in the project structure. It is recommended to create a new project from scratch and migrate your code to it.
If you wish to migrate manually then follow these steps:

1. Update to the latest version with `ph update`
2. Apply these changes: https://github.com/powerhouse-inc/document-model-boilerplate/pull/42/files

### **Regenerate Document Models**

Run `ph generate` to regenerate your document models with updated templates.

**Note:**
It's still possible to generate from zip files, but due to breaking changes in the document structure, zips exported from older versions no longer work.
Instead: use `ph generate document-models/<yourdocument>/<yourdocument>.json`

### **Migrate editors to use the new hooks**

The new hooks-based state management system is the primary breaking change affecting editor implementations.
Editors no longer receive `document` and `dispatch` as props and must use the new hooks instead.

**Replace state access patterns on editors**

```typescript
// Before
function Editor(props) {
  const { document, dispatch } = props;
}

// After
function Editor() {
  const [document, dispatch] = useSelectedDocument();
}
```

### **React 19 Migration**

Refer to the official guide: https://react.dev/blog/2024/04/25/react-19-upgrade-guide

### **New Document Creation Pattern**

**Breaking Change**: Documents are no longer created using `ADD_FILE` operations. Instead, documents now exist independently and are created using the new `addDocument` method.

**Before (v4.x):**

```typescript
// Old pattern: Documents were created via ADD_FILE operations
await server.addDriveAction(driveId, {
  type: "ADD_FILE",
  input: {
    id: documentId,
    name: "My Document",
    documentType: "my-document-type",
    document: documentData,
    synchronizationUnits: [...]
  }
});
```

**After (v5.0):**

```typescript
// New pattern: Documents exist independently
await server.addDocument(document, meta);
// Then optionally add to drive if needed
await server.addAction(driveId, {
  type: "ADD_FILE",
  input: {
    id: documentId,
    name: "My Document",
    documentType: "my-document-type",
  },
});
```

**Key Changes:**

- **`addDocument`** - New method for creating documents
- `ADD_FILE` operation no longer takes the document state and synchronization units as input
- Documents can exist without being part of any drive
- Cleaner separation between document creation and drive organization

**Migration Steps:**

1. Update `ADD_FILE` operations and add `addDocument()` calls

### **IBaseDocumentDriveServer Interface Simplification**

The `IBaseDocumentDriveServer` interface has been simplified to remove the need for passing `driveId` parameters when interacting with documents. This change improves the API by removing redundant parameters and aligning with the new document-centric approach.

#### **Method Signature Changes**

The following methods have had their signatures simplified by removing the `driveId` parameter:

- `addOperation(driveId, documentId, operation, options)` → `addOperation(documentId, operation, options)`
- `addOperations(driveId, documentId, operations, options)` → `addOperations(documentId, operations, options)`
- `queueOperation(driveId, documentId, operation, options)` → `queueOperation(documentId, operation, options)`
- `queueOperations(driveId, documentId, operations, options)` → `queueOperations(documentId, operations, options)`
- `queueAction(driveId, documentId, action, options)` → `queueAction(documentId, action, options)`
- `queueActions(driveId, documentId, actions, options)` → `queueActions(documentId, actions, options)`
- `getDocument(driveId, documentId, options)` → `getDocument(documentId, options)`
- `addAction(driveId, documentId, action, options)` → `addAction(documentId, action, options)`
- `addActions(driveId, documentId, actions, options)` → `addActions(documentId, actions, options)`

#### **Migration Guide**

**Before (v4.x):**

```typescript
// Old method signatures requiring driveId
await server.addOperation(driveId, documentId, operation, options);
await server.queueActions(driveId, documentId, actions, options);
await server.getDocument(driveId, documentId, options);
```

**After (v5.0):**

```typescript
// New simplified method signatures
await server.addOperation(documentId, operation, options);
await server.queueActions(documentId, actions, options);
await server.getDocument(documentId, options);
```

#### **Backward Compatibility**

**Legacy support is maintained** - the old method signatures with `driveId` parameters are still supported but marked as `@deprecated`. They will be removed in a future release.

When using the old signatures, you'll see deprecation warnings guiding you to the new method signatures. This allows for gradual migration without breaking existing code.

**Migration Steps:**

1. Update your code to use the new method signatures without `driveId`
2. Test your application to ensure all functionality works correctly
3. Remove any unused `driveId` variables from your codebase

#### **Deprecated Drive-Specific Methods**

The following drive-specific methods are also deprecated in favor of the standard document methods:

- `addDriveOperation` → use `addOperation`
- `addDriveOperations` → use `addOperations`
- `queueDriveOperation` → use `queueOperation`
- `queueDriveOperations` → use `queueOperations`
- `queueDriveAction` → use `queueAction`
- `queueDriveActions` → use `queueActions`
- `addDriveAction` → use `addAction`
- `addDriveActions` → use `addActions`

## 🚀 **v4.0.0**

## BREAKING CHANGES

⚠️ For both the Dspot team & BAI team pull requests have been created that support with the breaking changes ⚠️

BAI team:[Contributor Billing Pull Request](https://github.com/powerhouse-inc/contributor-billing/pull/3)
Dspot Team: [Effective-Octo-Adventure](https://github.com/powerhouse-inc/effective-octo-adventure/pull/162)

### **Significant `PHDocument` refactor**

- Consolidating header information into the `header` field of the document. See the [PHDocument spec](./packages/reactor/docs/planning/PHDocument/index.md#header).
- Introducing signed and unsigned documents with Ed25519 keys . See the [PHDocument signing spec](./packages/reactor/docs/planning/PHDocument/signing.md).

### **Processor generator updates**

- The analytics processor template now includes a namespace and batch inserts by default.
- Analytics factories are now in their own files, allowing for multiple factories to be generated.

### Additional Migration Guide has been create to help you navigate the breaking change of other packages

- `PHDocument` changes:
  - **This version requires that document models be regenerated**. This means that you will need to run `ph generate` to regenerate the `gen` folder for document models.
  - Document metadata fields (like `id`, `slug`, `documentType`, `created`, `lastModified`, etc) have been moved to a `header` field of the document. Thus, `document.id` is now `document.header.id`.
  - `created` and `lastModified` have been renamed to `createdAtUtcIso` and `lastModifiedUtcIso` respectively.
- Processor generator updates:
  - A root processor factory is now generated in the `processors` folder. This will aggregate the collection of all processor factories. It is highly recommended to use this root factory to register all processors. Generating a new processor will put this root factory in place.

✨ **Highlights of this release**

New features for managing, querying, and analyzing information in real-time.
This release focuses on improving data accessibility, enhancing performance, and providing a foundation for advanced analytical insights.

Introducing the **Relational Database & Operational Processor System**, a new architecture designed to enhance data handling, querying, and synchronization across the host-apps.

### 2. Relational Database & Operational Processor System

**New Operational Processor Architecture with Namespacing**: This introduces a flexible and scalable way to process document operations and transform them into a relational database format. Namespacing ensures conflict avoidance and better organization of data.
**Database Schema Generation and Migration Support**: The system now automatically generates database schemas and supports migrations, simplifying database management and ensuring data consistency. It leverages Kysely for type-safe query construction.
**Enhanced Analytics Capabilities with Operational Queries**: By transforming document data into a relational store, we can now perform complex analytical queries that were previously challenging. This enables more robust reporting and data analysis.
**Processor Factory System and Root Processor Aggregation**: This provides a standardized way to create and manage different types of processors, including those for relational databases, and allows for efficient aggregation of processed data.

✅ **What to try:**

- Experiment with generating a new operational database processor using the `ph generate` command and specify different document types to see how the schema and files are created.
- Define a custom database schema and implement an `onStrands` method in your processor to index document states into the relational store.
- Run tests for your new processor, leveraging the in-memory PGlite instance, to validate the stored state with database queries.
- Generate a GraphQL subgraph to expose your processed data, then try running various GraphQL queries to access and filter your transformed data.

### 3. Enhanced Analytics & Performance Monitoring

**Drive and Document Analytics Processors**: New processors are in place to specifically handle and prepare data for analytics related to drives and documents, enabling targeted performance monitoring and insights.
**Real-Time Relational Query**: Leveraging PGlite's live query feature, the system now supports real-time queries. This means that as underlying data changes, the results of these queries are updated instantly without requiring a refresh.
**Performance Improvements in Connect Apps**: The integration of the new operational database and live query capabilities directly within the Connect UI significantly improves the performance of data retrieval and display, offering a more responsive user experience for applications built on Connect.

✅ **What to try:**

- Observe the real-time data synchronization by making changes to documents in Connect and simultaneously viewing the updates through a GraphQL interface.
- Implement search functionality within your Connect UI using the `createProcessorQuery` hook to leverage the new database schema for type-safe queries.
- Create or modify documents in Connect and watch how the changes are immediately reflected in your Connect application's display, demonstrating the live query feature.
- Explore building more complex analytical queries that span multiple documents, taking advantage of the relational store's capabilities.

### Updates for [www.staging.academy.powerhouse](https://staging.powerhouse.academy/)

#### Documentation & Guides:

- **New:** PHDocument Migration Guide - Comprehensive guide to navigate the breaking changes in v4.0.0, including step-by-step migration instructions for the document header restructuring and property access patterns.
- 🔗 https://staging.powerhouse.academy/academy/APIReferences/PHDocumentMigrationGuide
- **New:** Drive Analytics Documentation and Examples - Complete documentation for the new analytics system with practical examples showing how to implement and use drive and document analytics processors.
- 🔗 https://staging.powerhouse.academy/academy/MasteryTrack/WorkWithData/drive-analytics
- **New:** Relational Database & Operational Processor System - Educational content explaining the new architecture for data handling, querying, and synchronization
- 🔗 https://staging.powerhouse.academy/academy/APIReferences/RelationalDatabase
- **New:** Todo-List Processor Tutorial - Try to add a processor to your todo-list demo project
- 🔗 https://staging.powerhouse.academy/academy/MasteryTrack/WorkWithData/RelationalDbProcessor

#### Enhanced Learning Content:

- **Updated:** GraphQL at Powerhouse - Documentation updates reflecting the new operational processor architecture and relational database integration.
- **Updated:** Document Model Creation guides - Updated to reflect the new PHDocument structure and processor generation changes.
- **Updated:** API References - Updated CLI command documentation (automatically generated) reflecting the new ph generate schema command and other v4.0.0 changes.

🔍 See [CHANGELOG.md](./CHANGELOG.md) for the complete technical changelog with all commits and detailed changes.
Thank you 💙 Core-dev Team

## 🚀 **v3.2.0**

✨ **Highlights**

### **Drive Analytics System**

- Introducing an analytics system for drives and documents with dedicated processors for tracking operations, changes, and usage patterns.
- Analytics data is automatically collected and stored in dedicated tables, providing insights into document lifecycle and drive activity.
- New analytics query subscriptions enable real-time monitoring of the data in your drive.

✅ **What to try:** Explore the new Drive Analytics documentation in the Academy to understand how analytics processors work and how to leverage analytics data in your applications. It currently happens though an initial analytics modal with the Sky-Atlas use case. This will later be adapted to the to-do list demo project.

### **Update of Front-end Architecture & Performance**

- Feature Preview: A new set of hooks were implemented to manage state on a more granular way and avoid unnecessary rerenders.

✅ **What to try:** Initial documentation about the hooks can be found [here](https://github.com/powerhouse-inc/powerhouse/blob/main/packages/common/state/README.md)

**Feature preview:** The new hooks are not fully integrated into Connect yet, however, they can be used in custom drive editors by wrapping the editor component with the new provider:

```diff
+import { AtomStoreProvider } from "@powerhousedao/common";

export default function Editor(props: IProps) {
  return (
+    <AtomStoreProvider reactor={props.context.reactor}>
      <DriveContextProvider value={props.context}>
        <WagmiContext>
          <BaseEditor {...props} />
        </WagmiContext>
      </DriveContextProvider>
+    </AtomStoreProvider>
  );
}
```

### 🐞 **Bug Fixes**

- Fixed drag and drop functionality in the generic drive explorer
- Improved document storage with better id/slug resolution
- Enhanced build process with better Prisma handling and external package management
- Reduced unnecessary logging and improved subscription performance with debounced refetches
- Added safer validation for document properties to prevent runtime errors
- Reimplemented the Switchboard button to open the document model subgraph

### Updates for [www.staging.academy.powerhouse](https://staging.powerhouse.academy/)

- **New:** Comprehensive Drive Analytics documentation and tutorial with practical examples
- Update of the Get Started chapter
- Update of the Mastery Track - Document Creation Chapter
- Update of the Mastery Track - Work with Data - Read & Write with the API chapter
- Update of the Mastery Track - Work with Data - Analytics Processor

## 🚀 **v3.1.0**

This release brings improvements to the **Cloud Environment Setup Flow,** a Connect build, updated PH commands

### `Ph service setup` command

- We have a simplified and optimized script to guide a builder through the setup of his cloud environment with connect & switchboard services.

✅ **What to try:** Try to run the `ph service setup` flow on a cloud instance on AWS or digital ocean and install a @powerhousedao/todo-demo-package.

[https://staging.powerhouse.academy/academy/MasteryTrack/Launch/SetupEnvironment](https://staging.powerhouse.academy/academy/MasteryTrack/Launch/SetupEnvironment)

### `ph connect build` command

- We have implemented `ph connect build` which bundles the connect app with the packages installed by the user in production mode.

---

### Configure an Allowlist and add Authorization for Switchboard

- Read how to add Authorization to your drive
  - [https://staging.powerhouse.academy/academy/MasteryTrack/BuildingUserExperiences/Authorization/Authorization](https://staging.powerhouse.academy/academy/MasteryTrack/BuildingUserExperiences/Authorization/Authorization)
- Or try to configure your environment
  - [https://staging.powerhouse.academy/academy/MasteryTrack/Launch/ConfigureEnvironment](https://staging.powerhouse.academy/academy/MasteryTrack/Launch/ConfigureEnvironment)
  ### It’s now possible to disable the Create New Drive button in Connect.
  - We have introduced PH_CONNECT_DISABLE_ADD_DRIVE=true/false env var in connect.
    configure your environment [https://staging.powerhouse.academy/academy/MasteryTrack/Launch/ConfigureEnvironment](https://staging.powerhouse.academy/academy/MasteryTrack/Launch/ConfigureEnvironment)
  ***
  ### Find your document scalars in the stand-alone Document-Engineering
  - [https://staging.powerhouse.academy/academy/ComponentLibrary/DocumentEngineering](https://staging.powerhouse.academy/academy/ComponentLibrary/DocumentEngineering)
    ✅ **What to try: Visit the updated** [https://storybook.powerhouse.academy](https://storybook.powerhouse.academy/?path=/docs/getting-started--readme) to see the latest scalar implementations by Dspot.
  ***
  ### Performance improvements in Connect
  - We’ve optimised the way components render & avoid rerenders which results in a faster, snappier app.
  - Optimized the initial loading of Connect for an improved UX
  ***
  ### Updates on [www.staging.academy.powerhouse](https://staging.powerhouse.academy/)
  - Academy moved to the monorepo! So you have more access to code context when writing documentation. 👌
  - We’ve updated the landing page getting you directly to the ‘Get started’ section & Tutorial
  - Still confused how to create a drive via mutations?
    ‘Configure a drive’ is now available to help you out. [https://staging.powerhouse.academy/academy/MasteryTrack/BuildingUserExperiences/ConfiguringDrives](https://staging.powerhouse.academy/academy/MasteryTrack/BuildingUserExperiences/ConfiguringDrives)
  - New educational content is present inside the ‘Mastery track’ guiding you through the advanced ToDoList Demo. [https://staging.powerhouse.academy/academy/MasteryTrack/DocumentModelCreation/WhatIsADocumentModel](https://staging.powerhouse.academy/academy/MasteryTrack/DocumentModelCreation/WhatIsADocumentModel)
  - The first page inside our API references chapter is now automatically updated with all the latest available commands for the Powerhouse CLI
    [https://staging.powerhouse.academy/academy/APIReferences/PowerhouseCLI](https://staging.powerhouse.academy/academy/APIReferences/PowerhouseCLI)

---

## 🚀 **v1.0.22 ⇒ v1.1.0**

[https://connect.phd/](https://staging.connect.phd/)

This release brings improvements that make it easier to **work with the Powerhouse CLI, understand available commands, and develop with greater confidence.**

✨ **Highlights**

### **Better CLI Documentation & Help**

- You’ll notice clearer help messages when you run `ph help` or `ph {command} --help` (e.g. `ph init --help`). We’ve redesigned the help output to be **more readable and useful right from your terminal.**
- Running `ph --version` now shows **additional context about your CLI installation** to help debug or verify your setup.

👉 **View the latest commands documentation here: [COMMANDS.md on GitHub](./clis/ph-cli/COMMANDS.md)
(Soon on academy too)**

✅ **What to try:** Run `ph help` or `ph init --help` and see the improved help output. Check out the online docs if you prefer reading in markdown!

---

### **Improved Project Initialization & Dependency Management**

- `ph init`, `ph setup-globals`, `ph update`, and `ph use` have **improved error handling and clearer messages** to guide you through project setup and environment switching.
- We’ll continue making these commands more interactive with the help of the `interactive-commander` library soon.
- Dependency updates to latest versions of `vite`, `vitest`, `tailwindcss` and more keep your projects aligned with latest versions.

✅ **What to try:** Run `ph update` in your project to pull in the latest compatible Powerhouse dependencies.

---

### **Improved Document Model Editing & Validation**

- We’ve made the SDL parsing and schema validation **safer and more reliable**, reducing cryptic GraphQL errors in the editor, to make document model definition a bit more reliable.
- A drive editor refactor for `DriveEditorContainer` and `DriveExplorer` inside Drive Explorer nowsupport dynamic document model and editor module injection. Giving you a smoother custom drive editor experience.

✅ **What to try:** Open a document in Studio mode and test schema edits or validation—error handling should feel more predictable/not brick your document model.

---

### **Cleaner Drive Deletion Across Storages**

- Removing a drive from your local storage, filesystem, or browser storage is now **more consistent and reliable.** You now have unified drive deletion behavior across `BrowserStorage`, `FilesystemStorage`, and `MemoryStorage` to ensure consistent data cleanup.
- You can now delete a drive and **immediately recreate a new one with the same ID and slug without issues.**

✅ **What to try:** Delete a drive and re-add it with the same ID to confirm a clean reset.

### 🐞 **Bug Fixes**

- Resolved an issue where `ph add` didn’t properly clean up installed packages.
- Fixed missing type imports and inconsistencies in CLI command modules.
- Addressed redundant drive deletion logic across storage layers.

**Complete Changelog & published package version can be found here:**

- An overview of the complete changelog of the past weeks can be found here!: https://github.com/powerhouse-inc/powerhouse/commit/e665c1e53dbcbbf7a7a701266522152b9c767f95. (There might be an opportunity here for the other teams to start communicating about their releases too as we are slowly gaining momentum !)

---

**Several updates for:** [https://staging.academy.powerhouse/](https://staging.academy.powerhouse/) 📖

- Added page: Setup environment & deployment guide
- Added page: Working with the Supergraph
- Added WIP page: Reusable component & Design System
- Added ph recipes: Editor creation, Supergraphs vs Subgraphs
- Updated Page: Publish packages & Run on cloud server
- Updated Page: Editor & Drive explorer creation
- Starting general spellcheck & consistency in terminology!

Thank you <3
