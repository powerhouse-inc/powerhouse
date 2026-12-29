import { describe, expect, it } from "vitest";
import { reactorConnections } from "./reactor-access.js";
import { newReactorConnectionActions } from "./reactor-connection-create.js";
import {
  Connection,
  parseReactorConnectionConfig,
} from "document-models/connection";
import type { ActionOf, DocumentOf } from "document-model";

type ConnectionAction = ActionOf<typeof Connection>;
type ConnectionDocument = DocumentOf<typeof Connection>;

function created(requireReactor: "read" | "write"): ConnectionDocument {
  let document = Connection.utils.createDocument();
  for (const action of newReactorConnectionActions(
    "Reactor access",
    requireReactor,
  )) {
    document = Connection.reducer(document, action as ConnectionAction);
  }
  return document;
}

describe("newReactorConnectionActions", () => {
  it("makes a ready REACTOR connection the picker lists", () => {
    const document = created("write");
    const errors = document.operations.global.filter(
      (operation) => operation.error,
    );
    expect(errors).toEqual([]);
    const state = document.state.global;
    expect(state.name).toBe("Reactor access");
    expect(state.status).toBe("OK");
    expect(state.config).toEqual({ endpoint: "local" });
    expect(
      reactorConnections([{ ...state, id: document.header.id }]),
    ).toHaveLength(1);
  });

  it("limits a connection made for a reading block to reads", () => {
    const parsed = parseReactorConnectionConfig(
      created("read").state.global.config,
    );
    expect(parsed).toEqual({
      ok: true,
      config: { endpoint: "local", access: "read" },
    });
  });
});
