---
title: Legacy document models
description: Change a legacy document model (a `<name>.json` specification with `gen/` and `src/reducers/`) without converting it, in the model document and in its reducer files, and regenerate its code. Read it when you must work on a legacy document model before it is converted.
---

# Legacy document models

A legacy document model has two sources: its specification and the reducers you write in `src/reducers/`. Codegen writes the rest from the specification. In a Vetra project, the specification is a `powerhouse/document-model` document in the Vetra drive, which codegen copies to `<name>.json`. Without Vetra, `<name>.json` is the specification.

To change the model, change both sources. To leave this form, see [Migrate to the current form](04-migrate-to-the-current-form.md).

## Know who owns each file

| Path under `document-models/<name>/` | Owner |
| --- | --- |
| `<name>.json` | Codegen writes it from the model document. Without Vetra, you edit it. |
| `v<n>/gen/` | Codegen. Never edit it. The next generation overwrites it. |
| `v<n>/actions.ts`, `hooks.ts`, `module.ts`, `utils.ts`, `index.ts`, `schema.graphql` | Codegen. |
| `v<n>/src/reducers/<module>.ts` | You. Codegen adds the methods the file lacks and never changes one that exists. |
| `v<n>/tests/` | You. Codegen adds a test only for an operation the file does not test yet. |
| `upgrades/v<n>.ts` | You. Codegen writes it once, when version n appears. |

An editor of a legacy document model can read its document with the generated `useSelected<Model>Document()` hook from `hooks.ts`. The hook reads the document of the nearest `EditorDocumentProvider`, else Connect's selected document, so the editor also works in a route that renders it. See [Render an editor or a drive app in a route](../08-connect/05-render-an-editor-in-a-route.md).

## Change the model

Change the specification and the reducer every time:

1. Change the model document: through `reactor-mcp` with `SET_STATE_SCHEMA`, `SET_OPERATION_SCHEMA` and `SET_OPERATION_REDUCER`, or in Vetra Studio's model editor. Vetra regenerates `gen/` and `<name>.json` after the change.
2. Change the same reducer in `v<n>/src/reducers/<module>.ts`.

Both are needed because of how codegen treats the reducer file:

- It writes a method from the reducer code in the model document only when the file lacks that method. Skip step 1, and if the method is ever missing from the file, codegen writes the old reducer back.
- It never overwrites a method that exists. Skip step 2, and the running code keeps the old behavior.

After a state change, check every reducer that reads or writes the changed fields.

A reducer in `src/reducers/` is a method named `<operation>Operation(state, action)`. It reads its input from `action.input` and changes `state` in place. The rules in [Add operations](../02-document-models/04-add-operations.md) apply: reducers are pure, ids and dates come from the input, and optional inputs use `??`.

## Throw operation errors

Declare each error in the model document with `ADD_OPERATION_ERROR`. Set its `errorCode` in SCREAMING_SNAKE_CASE, such as `LINE_ITEM_NOT_FOUND`. Without one, the error's code is its name, and the [conversion to the current form](04-migrate-to-the-current-form.md#what-happens-to-operation-errors) refuses the model. Give an error the same code in every operation that declares it. Codegen writes a class for it in `gen/<module>/error.ts`. Throw the class by its name:

```typescript
throw new LineItemNotFoundError(`No line item has id ${action.input.id}.`);
```

When the reducer file names a declared error class, the next generation imports it from `../../gen/<module>/error.js`. Leave that import as it is. Tests read `error` and `errorCode` from the recorded operation, as in [Test a document model](../02-document-models/06-test-a-document-model.md). A generated class has no `is`.

## Regenerate without Vetra

`ph generate document-model --dir <name>` regenerates `gen/` from `<name>.json`. It accepts `<name>` or `document-models/<name>` and prints:

```text
Regenerated document model "<Name>" in document-models/<name>
```

`ph generate document-model --all` regenerates every legacy document model in the project. When the model is also a document in the Vetra drive, Vetra writes `<name>.json` from that document at its next change, so change the document, not the file.

## Release a new version

1. Dispatch `RELEASE_NEW_VERSION`, with input `{}`, on the model document. It adds version n+1 as a copy of the latest specification. Later changes to the document apply to the new version.
2. Codegen writes `v<n+1>/` and `upgrades/v<n+1>.ts`. From version 2 on, a reducer file, `src/utils.ts` or test file that `v<n+1>/` lacks starts as a copy of the one in `v<n>/`. Codegen then adds each reducer method the file lacks, from the reducer code in the specification or as a stub that throws, and a test for each operation that has none. From version 3 on, it also copies the other files of `v<n>/` that `v<n+1>/` lacks.
3. Implement the transition in `upgrades/v<n+1>.ts`. When codegen cannot derive it, the file holds an `upgradeReducer` that throws. Migrate both `state` and `initialState`, then remove the throw.

## Check your work

- `npm run tsc`
- `npm run lint:fix`
- `npm run test:coverage`. Coverage counts `document-models/**/src/reducers/**` and must stay at 95% or more.
- `ph model check`, which checks legacy document models too. It warns with `PH-DM-ERROR-CODE-FORMAT` about an error code that isn't in SCREAMING_SNAKE_CASE. The model keeps working.
