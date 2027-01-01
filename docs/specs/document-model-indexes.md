# Declarative indexes for document models

**Variant 4 · Implementation contract.** Start with the [authoring guide](../../apps/academy/docs-next/02-document-models/10-add-an-index.md) or the [host checklist and measured limits](./document-model-indexes/implementation.md). The [acceptance cases](./document-model-indexes/verification.md) define what a release must demonstrate. Check the capabilities of the installed host before relying on a query mode.

Declare a lookup on a model version. Reactor creates and maintains its read model, backfills existing documents and gives callers a typed handle. Adding an index leaves document history unchanged. A model lookup needs no processor, migration, listener or resolver.

**This feature replaces and removes `defineIndexSubgraph`.** Publish managed queries with the standard `Subgraph` class. Existing packages must [migrate](./document-model-indexes/graphql.md#replacing-defineindexsubgraph) before upgrading to the replacement host.

[First lookup](#author-experience) · [Computed keys](./document-model-indexes/model-indexes.md#computed-and-partial-indexes) · [Multiple models](./document-model-indexes/package-indexes.md#package-indexes-across-models) · [Read a page](./document-model-indexes/queries.md#query-contract) · [Publish](./document-model-indexes/graphql.md#graphql-publication-through-subgraph) · [Debug](./document-model-indexes/tooling.md#debugging-a-missing-hit) · [Agent workflow](./document-model-indexes/tooling.md#developer-and-agent-tools)

## Author experience

### Add a lookup to Todo v2

Start in a package created with `ph init` using the CLI and runtime from the same release. To follow along in a disposable project, run `ph init todo-indexes`. Copy the [Todo family](../../test/versioned-documents/document-models/todo) into `todo-indexes/document-models/todo`, including both versions and the upgrades. Keep the scaffold’s package and TypeScript settings. The repository fixture emits private declarations in `.tsbuild` and is a source example. A packaged model needs the public declarations described [below](#read-the-open-items).

In your copy, edit the [version entry](../../test/versioned-documents/document-models/todo/v2/index.ts). Add `indexes` to the existing call on the [`defineDocumentModel` context](../../test/versioned-documents/document-models/todo/v2/definition.ts). For a title lookup the whole declaration inside the callback is `byTitle: index(doc.state.global.title)`. The second lookup indexes individual items.

```ts
import { todoModel } from "./definition.js"
import { todoOperations } from "./modules/todo-operations.js"

export const todoV2 = todoModel.version({
	modules: [todoOperations],
	indexes: ({ doc, index }) => ({
		byTitle: index(doc.state.global.title),
		byCompletion: index.each(doc.state.global.todos, todo => ({
			id: todo.id,
			key: [todo.completed, todo.title],
		})),
	}),
})
```

`doc` and `todo` are typed **references** here. Use their paths to describe the key. Only a [selector](./document-model-indexes/model-indexes.md#custom-selectors-and-enum-keys) receives actual values. `id` keeps two items with the same key separate. Omit `id` for one entry per distinct key in each document.

Leave the [family entry](../../test/versioned-documents/document-models/todo/index.ts) alone. It materializes `todoV2` as `export const TodoV2 = family.at(2)`. The [generated entry](../../test/versioned-documents/document-models/index.ts) publishes `TodoV2`. Never edit the generated file. **This handle covers v2 only.** Versions inherit no indexes. Redeclare a lookup for a new version and update [mixed-version queries](./document-model-indexes/package-indexes.md#union-and-version-coverage) explicitly.

### Check a fixture before installing

From the new package root (`todo-indexes`), run `ph model check --json` and `ph model inspect test/todo@2 --json`. Require `status: "ok"` in both reports. In the inspection, find `byCompletion` and `byTitle` under `families[].versions[].indexes` for version 2. The check reports diagnostics and package requirements. A skipped check also exits zero. [Report handling](./document-model-indexes/tooling.md#developer-and-agent-tools) distinguishes an older CLI from a package with no indexes.

Use the materialized module in a test at that root. This example exercises the projector without a Reactor or database.

```ts
import { previewIndex } from "document-model/tooling"
import { TodoV2 } from "./document-models/todo/index.js"

const fixture = {
	header: { id: "d1", branch: "main" },
	state: {
		document: { version: 2 },
		global: {
			title: "Release",
			todos: [
				{ id: "a", completed: false, title: "Ship" },
				{ id: "b", completed: false, title: "Ship" },
				{ id: "c", completed: true, title: "Archive" },
			],
		},
	},
} as const

const preview = await previewIndex(TodoV2.indexes.byCompletion, fixture)
if (preview.status !== "ok") throw new Error(JSON.stringify(preview.diagnostics))
```

Expect three [preview entries](./document-model-indexes/tooling.md#offline-preview-and-explanation), including the completed item. A preview writes nothing. It checks this input in isolation from the live store and its permissions.

### Read the open items

Run `pnpm run build` in the new package. With the default output directory, `ph-cli build` checks `dist/types/document-models/index.d.ts` alongside the Node and browser exports. For a custom project, include `document-models/index.ts` in the TypeScript build, use `rootDir: "."`, `declaration: true` and `declarationDir: "./dist/types"`, and set the `types` condition for `./document-models` in `package.json` to `./dist/types/document-models/index.d.ts`. Include `dist` in the packed files.

Install the package on a development host with managed indexes. Use the package name from `package.json` in the import below. Pass the application's caller-bound [Reactor client](../../packages/reactor/src/client/types.ts) to the reader. Standalone use needs no GraphQL publication. For a remote client, the host must first [admit the item lookup](./document-model-indexes/authorization.md#bind-the-first-remote-route).

To reproduce the fixture, create a v2 document through the application's authorized write path. Use the [Todo operations](../../test/versioned-documents/document-models/todo/v2/modules/todo-operations.ts) to set the title with `editTitle({ title: "Release" })` and call `addTodo` once per item. Here `d1` stands for the assigned document ID.

```ts
import { supportsModelIndexes, type IReactorClient } from "@powerhousedao/reactor"
import { TodoV2 } from "todo-indexes/document-models"

export async function openTodos(client: IReactorClient) {
	if (!supportsModelIndexes(client.read)) {
		throw new Error("This client cannot query document indexes")
	}
	return client.read.queryIndex(TodoV2.indexes.byCompletion, {
		prefix: [false],
		limit: 25,
	})
}
```

For readable `d1` after projection, the first hit is `{ documentId: "d1", branch: "main", itemId: "a", key: [false, "Ship"] }`. TypeScript infers `readonly [boolean, string]` for `key` and `string` for `itemId`. Iterate `page.results` and use `page.next?.()` for another page. Display `page.partial` when true. The default page can miss pending changes.

| Change in order | Open item IDs after projection | Why |
| --- | --- | --- |
| Create the list and add all three items | `a`, `b` | Item ID breaks the tie. |
| `updateTodo({ id: "a", completed: true })` | `b` | The old key for `a` disappears. |
| `removeTodo({ id: "b" })` | None | The document still matches `byTitle`. |
| `editTitle({})` | None | Clearing the title to null also removes the entry from `byTitle`. |

As a separate offline check, reverse the items in the original fixture and preview it again. All three entries keep their order because the index uses item identity and key, independent of list position.

### Decide whether a visible match exists

For a decision, ask for **complete, strict** results. A **cut** is the consistent set of source revisions for a read. Complete coverage accounts for pending work at that cut. Strict error handling rejects relevant failures. Use both on the first page.

Use a client narrowed as above. For remote access the host must also admit `["test/todo", 2, "byTitle"]` on that route. The item lookup alone grants no access to this one.

```ts
const page = await client.read.queryIndex(TodoV2.indexes.byTitle, {
	eq: ["Release"],
	consistency: "complete",
	failOnProjectionError: true,
	limit: 1,
})
const noVisibleMatch = page.results.length === 0
```

Only success reaches the last line. It proves absence for readable v2 lists on `main` at this cut. It cannot reserve a title. Never turn a rejection into an empty page. For decisions spanning pages, [pin a snapshot](./document-model-indexes/queries.md#reading-a-page).

### Find the relevant contract

| Task | Read |
| --- | --- |
| Choose a key, list or selector | [Declaration rules](./document-model-indexes/model-indexes.md#declaration-rules), [nulls and ordering](./document-model-indexes/model-indexes.md#ordering-components), [enum keys](./document-model-indexes/model-indexes.md#custom-selectors-and-enum-keys) |
| Combine sources or report a total | [Versions](./document-model-indexes/package-indexes.md#union-and-version-coverage), [joins](./document-model-indexes/package-indexes.md#joins), [grouping](./document-model-indexes/package-indexes.md#aggregates-and-facets), [parameters](./document-model-indexes/package-indexes.md#typed-report-parameters) |
| Check a result | [Hit shapes](./document-model-indexes/queries.md#result-shapes), [coverage](./document-model-indexes/queries.md#consistency-and-failures), [read after write](./document-model-indexes/queries.md#read-after-write), [error actions](./document-model-indexes/queries.md#error-handling-for-clients-and-agents) |
| Expose a query | [Source policy](./document-model-indexes/authorization.md#enforce-the-source-policy), [GraphQL contract](./document-model-indexes/graphql.md#generated-graphql-contract), [list migration](./document-model-indexes/graphql.md#migration-example) |
| Review a change | [Package discovery](./document-model-indexes/maintenance.md#package-discovery-and-compiled-contract), [change impact](./document-model-indexes/tooling.md#compare-a-release), [acceptance cases](./document-model-indexes/verification.md#developer-and-agent-acceptance-cases) |
| Review access and retention | [Release](./document-model-indexes/authorization.md#release-and-permission-changes), [storage](./document-model-indexes/authorization.md#field-policy-and-materialization), [providers](./document-model-indexes/specialized.md#provider-approval-and-withdrawal), [subscriptions](./document-model-indexes/queries.md#subscriptions-and-saved-results), [authorization tests](./document-model-indexes/verification.md#authorization-acceptance-cases) |
| Operate a host | [Capture](./document-model-indexes/maintenance.md#how-reactor-maintains-the-read-model), [distributed reads](./document-model-indexes/maintenance.md#distributed-execution), [rebuild](./document-model-indexes/maintenance.md#replacing-a-serving-generation), [restore](./document-model-indexes/maintenance.md#restore-and-failover), [purge](./document-model-indexes/maintenance.md#purge-with-large-dependency-sets) |
| Search or query history | [Search kinds](./document-model-indexes/specialized.md#full-text-spatial-vector-and-hybrid-search), [history and external facts](./document-model-indexes/specialized.md#history-changes-and-external-facts) |
