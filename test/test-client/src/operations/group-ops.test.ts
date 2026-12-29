import { ReactorGroupV1 } from "@powerhousedao/reactor-group";
import { expect, it, vi } from "vitest";
import { GraphQLClient } from "../client/graphql-client.js";
import { DOCUMENT_MODEL_TYPE } from "../types.js";
import { createTestDocument } from "./generator.js";
import { generateGroupOperation } from "./group-ops.js";

it("only discovers load-test groups for mutation", async () => {
  const testGroup = {
    id: "test",
    name: "TestDoc_123_abc",
    documentType: DOCUMENT_MODEL_TYPE,
  };
  const client = new GraphQLClient("http://localhost/graphql", {
    fetch: async (_, init) => {
      const body: unknown = await new Response(init?.body).json();
      expect(body).toMatchObject({
        variables: { type: ReactorGroupV1.documentModel.global.id },
      });
      const items = [{ ...testGroup, id: "real", name: "Owners" }, testGroup];
      return Response.json({ data: { findDocuments: { items } } });
    },
  });

  expect(await client.findTestGroups()).toEqual([testGroup]);
});

it("only removes members added by this load-test client", () => {
  const group = ReactorGroupV1.utils.createDocument();
  const tracking = createTestDocument(group.header.id, DOCUMENT_MODEL_TYPE);
  const initial = ReactorGroupV1.reducer(
    group,
    ReactorGroupV1.actions.addMember({ address: "existing" }),
  );
  const random = vi.spyOn(Math, "random");
  try {
    random.mockReturnValue(0.9);
    expect(generateGroupOperation(tracking).type).toBe("SET_GROUP_NAME");
    random.mockReturnValue(0.7);
    const added = ReactorGroupV1.reducer(
      initial,
      generateGroupOperation(tracking),
    );
    expect(added.state.global.members).toEqual([
      "existing",
      ...tracking.memberAddresses,
    ]);
    expect(tracking.memberAddresses).toHaveLength(1);

    random.mockReturnValue(0.9);
    const removed = ReactorGroupV1.reducer(
      added,
      generateGroupOperation(tracking),
    );
    expect(removed.state.global.members).toEqual(["existing"]);
    expect(tracking.memberAddresses).toHaveLength(0);
  } finally {
    random.mockRestore();
  }
});
