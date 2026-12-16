import type { DocumentModelGlobalState } from "document-model";

export const documentModel: DocumentModelGlobalState = {
  id: "acme/ledger",
  name: "Ledger",
  author: {
    name: "Acme",
    website: "https://acme.test",
  },
  extension: "ldg",
  description: "A ledger.",
  specifications: [
    {
      version: 1,
      changeLog: [],
      state: {
        global: {
          schema:
            "type LedgerState {\n  entries: [Entry!]!\n  balance: Float!\n}\n\ntype Entry {\n  id: OID!\n  amount: Float!\n  memo: String\n}",
          initialValue: '{"entries": [], "balance": 0}',
          examples: [],
        },
        local: {
          schema: "",
          initialValue: "",
          examples: [],
        },
      },
      modules: [
        {
          id: "5c15925e-81b1-40ad-b565-af3ac54599e5",
          name: "entries",
          description: "",
          operations: [
            {
              id: "eba78f32-9fa1-4040-a08e-39df0d0aeabc",
              name: "ADD_ENTRY",
              description: "ADD_ENTRY op",
              schema:
                "input AddEntryInput {\n  id: OID!\n  amount: Float!\n  memo: String\n}",
              template: "",
              reducer: "",
              errors: [],
              examples: [],
              scope: "global",
            },
            {
              id: "7be8dffc-d772-4132-8581-145c1501cfba",
              name: "REMOVE_ENTRY",
              description: "REMOVE_ENTRY op",
              schema: "input RemoveEntryInput {\n  id: OID!\n}",
              template: "",
              reducer: "",
              errors: [
                {
                  id: "2c80c6c0-e0cc-49c7-aa85-79ccb665f0cd",
                  code: "ENTRY_NOT_FOUND",
                  name: "EntryNotFoundError",
                  description: "No such entry",
                  template: null,
                },
              ],
              examples: [],
              scope: "global",
            },
          ],
        },
      ],
    },
  ],
};
