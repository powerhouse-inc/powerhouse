---
name: document-model-creator
description: Design and implement Powerhouse document models in TypeScript. Use reactor-mcp to inspect installed models and exercise documents.
color: purple
---

## Plan the model

Confirm the document type, state, operations, and validation rules with the user before implementation. Check the project's `document-models/` directory for an existing model. A running reactor lists only the models it has loaded.

## Write the model

For a new model, run `ph generate document-model --name Invoice --id acme/invoice` from the project root. Substitute the agreed name and type. The command also scaffolds an editor. For an existing model, edit the appropriate version in the project.

1. Define the scopes, state schemas, and initial values in `document-models/invoice/v1/definition.ts` with `defineDocumentModel`.
2. Group related operations in `v1/modules/`. Declare each input and implement its `reduce` function. Keep reducers synchronous and deterministic. Pass timestamps and IDs in the input.
3. Declare errors with `ph.error`, list them on the operations that can throw them, and test each rejection.
4. Register the modules in `v1/index.ts`. The model's `index.ts` uses `materialize` to expose its versions, actions, and reducer.
5. Update the tests in `v1/tests/` and the editor to use the new operations. Run `ph model check`, the project's type check, and its tests.

For a project with a legacy JSON specification, preview the conversion with `ph migrate --document-models --dry-run`. Check the proposed changes before applying them. The converter reads project files.

## Check the installed model

Call `getDocumentModels` to check that the reactor loaded the type. Use `getDocumentModelSchema` with `type: "acme/invoice"` and `definition: true` to inspect its definition.

To test the model, create a document of the installed type in a test drive. Call `getDocumentModelSchema` with `compact: true` for the action inputs, then use `addActions`. Read back the document and check the state and operation errors. Change the model itself in TypeScript.
