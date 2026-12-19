import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import type { ExecutionResult } from "graphql";
import { describe, expect, it } from "vitest";
import {
  asSchemaFirst,
  asStored,
  ledgerModel,
} from "./utils/declared-models.js";
import {
  hostFor,
  messages,
  recordingAuthorization,
} from "./utils/document-model-host.js";

const READ = `query { Ledger { document(idOrSlug: "doc-1") {
  document { id documentType state { global { title entries { id amount } } local { note } } }
} } }`;

async function bothModels(...requests: string[]) {
  const outcomes = async (module: DocumentModelModule) => {
    const host = hostFor(module);
    const results: ExecutionResult[] = [];
    for (const request of requests) results.push(await host.run(request));
    return results;
  };
  const declared = await outcomes(ledgerModel());
  const schemaFirst = await outcomes(asSchemaFirst(ledgerModel()));
  return { declared, schemaFirst };
}

describe("a defineDocumentModel model executes as its legacy twin", () => {
  it("creates, mutates and reads a document", async () => {
    const { declared, schemaFirst } = await bothModels(
      `mutation { Ledger { createEmptyDocument { id documentType } } }`,
      `mutation { Ledger { setTitle(documentIdOrSlug: "doc-1", input: { title: "Q3" }) { id } } }`,
      `mutation { Ledger { addEntry(documentIdOrSlug: "doc-1", input: { id: "e1", amount: 5 }) { state { global { entries { id amount } } } } } }`,
      `mutation { Ledger { setNoteAsync(documentIdOrSlug: "doc-1", input: { note: "hi" }) } }`,
      READ,
      `mutation { Ledger { clear(documentIdOrSlug: "doc-1", input: {}) { revisionsList { scope revision } } } }`,
    );

    expect(declared).toEqual(schemaFirst);
    expect(declared.map(messages).flat()).toEqual([]);
    expect(declared[0].data).toEqual({
      Ledger: {
        createEmptyDocument: { id: "doc-1", documentType: "test/ledger" },
      },
    });
    expect(declared[2].data).toEqual({
      Ledger: {
        addEntry: {
          state: { global: { entries: [{ id: "e1", amount: 5 }] } },
        },
      },
    });
    expect(declared[3].data).toEqual({
      Ledger: { setNoteAsync: "job-doc-1" },
    });
    expect(declared[4].data).toEqual({
      Ledger: {
        document: {
          document: {
            id: "doc-1",
            documentType: "test/ledger",
            state: {
              global: { title: "Q3", entries: [{ id: "e1", amount: 5 }] },
              local: { note: "hi" },
            },
          },
        },
      },
    });
    expect(declared[5].data).toEqual({
      Ledger: {
        clear: {
          revisionsList: [
            { scope: "document", revision: 0 },
            { scope: "global", revision: 3 },
            { scope: "local", revision: 1 },
          ],
        },
      },
    });
  });
});

describe("mutation authorization", () => {
  const forbidden =
    'Forbidden: insufficient permissions to execute operation "ADD_ENTRY" on this document';
  const twoWrites = [
    `mutation { Ledger { addEntry(documentIdOrSlug: "doc-1", input: { id: "a", amount: 1 }) { id } } }`,
    `mutation { Ledger { addEntryAsync(documentIdOrSlug: "doc-1", input: { id: "b", amount: 2 }) } }`,
  ];
  const styles = [
    ["legacy", asSchemaFirst(ledgerModel())],
    ["current", ledgerModel()],
    ["current served stored", asStored(ledgerModel())],
  ] as const;

  async function checkedAs(module: DocumentModelModule, denied?: string) {
    const { authorization, checked } = recordingAuthorization(denied);
    const host = hostFor(module, authorization);
    const results = [];
    for (const request of twoWrites) results.push(await host.run(request));
    return { checked, messages: results.flatMap(messages), host };
  }

  it.each(styles)(
    "checks a %s mutation against the type of the action it dispatches",
    async (_name, module) => {
      const outcome = await checkedAs(module);
      const dispatched = outcome.host
        .document()
        .operations.global.map(({ action }) => action.type);
      expect(outcome.messages).toEqual([]);
      expect(dispatched).toEqual(["ADD_ENTRY", "ADD_ENTRY"]);
      expect(outcome.checked).toEqual(["ADD_ENTRY", "ADD_ENTRY"]);
    },
  );

  it.each(styles)(
    "denies a %s mutation restricted under its action type",
    async (_name, module) => {
      const outcome = await checkedAs(module, "ADD_ENTRY");
      expect(outcome.messages).toEqual([forbidden, forbidden]);
      expect(
        (outcome.host.document().state as { global?: unknown }).global,
      ).toEqual({
        title: null,
        entries: [],
      });
    },
  );
});

describe("mutation authorization before input validation", () => {
  function refusingInput(module: DocumentModelModule): DocumentModelModule {
    const addEntry = () => {
      throw new Error("Invalid action input");
    };
    return { ...module, actions: { ...module.actions, addEntry } };
  }

  it.each([
    ["legacy", asSchemaFirst(ledgerModel())],
    ["current", ledgerModel()],
    ["current served stored", asStored(ledgerModel())],
  ])(
    "answers a caller without permission Forbidden whatever the %s input",
    async (_name, module) => {
      const write = `mutation { Ledger { addEntry(documentIdOrSlug: "doc-1", input: { id: "a", amount: 1 }) { id } } }`;
      const denied = hostFor(
        refusingInput(module),
        recordingAuthorization("ADD_ENTRY").authorization,
      );
      const allowed = hostFor(
        refusingInput(module),
        recordingAuthorization().authorization,
      );
      expect(messages(await denied.run(write))).toEqual([
        'Forbidden: insufficient permissions to execute operation "ADD_ENTRY" on this document',
      ]);
      expect(messages(await allowed.run(write))).toEqual([
        "Invalid action input",
      ]);
    },
  );
});

describe("mutation failure messages", () => {
  function withoutCreator(module: DocumentModelModule): DocumentModelModule {
    const { addEntry: _addEntry, ...actions } = module.actions;
    return { ...module, actions } as DocumentModelModule;
  }

  it.each([
    ["current", ledgerModel(), "Action ADD_ENTRY not found"],
    [
      "current served stored",
      asStored(ledgerModel()),
      "Action ADD_ENTRY not found",
    ],
  ])("names a missing %s action creator", async (_name, module, message) => {
    const host = hostFor(withoutCreator(module));
    const result = await host.run(
      `mutation { Ledger { addEntry(documentIdOrSlug: "doc-1", input: { id: "a", amount: 1 }) { id } } }`,
    );
    expect(messages(result)).toEqual([message]);
  });
});
