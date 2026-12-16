import { ApolloServer } from "@apollo/server";
import type { RejectedOperationOutcome } from "@powerhousedao/shared/document-model";
import { ph } from "document-model";
import { describe, expect, it } from "vitest";
import { rejectionGraphQLError } from "../../src/graphql/errors.js";

const ItemNotFound = ph.error("ItemNotFound");

const declared: RejectedOperationOutcome = {
  kind: "reducer-error",
  message: "No item x1",
  name: "ItemNotFound",
  code: "ITEM_NOT_FOUND",
};

describe("rejectionGraphQLError", () => {
  it("carries a declared error's code and name", () => {
    const error = rejectionGraphQLError(declared);

    expect(error.message).toBe("No item x1");
    expect(error.extensions).toEqual({
      code: "ITEM_NOT_FOUND",
      errorName: "ItemNotFound",
    });
    expect(ItemNotFound.is(error)).toBe(true);
    expect(ph.error("ItemMissing", { code: "ITEM_NOT_FOUND" }).is(error)).toBe(
      false,
    );
  });

  it.each<[string, RejectedOperationOutcome & { kind: "reducer-error" }]>([
    ["a plain Error", { kind: "reducer-error", message: "plain failure" }],
    [
      "a name without a code",
      { kind: "reducer-error", message: "boom", name: "TypeError" },
    ],
    [
      "an empty code",
      { kind: "reducer-error", message: "boom", name: "Odd", code: "" },
    ],
    [
      "a blank code",
      { kind: "reducer-error", message: "boom", name: "Odd", code: "  " },
    ],
  ])("reports %s as OPERATION_REJECTED, unnamed", (_label, rejected) => {
    const error = rejectionGraphQLError(rejected);

    expect(error.message).toBe(rejected.message);
    expect(error.extensions).toEqual({ code: "OPERATION_REJECTED" });
    expect(ItemNotFound.is(error)).toBe(false);
  });

  it("keeps a code that comes without a name, unnamed", () => {
    const error = rejectionGraphQLError({
      kind: "reducer-error",
      message: "No item x1",
      code: "ITEM_NOT_FOUND",
    });

    expect(error.extensions).toEqual({ code: "ITEM_NOT_FOUND" });
    expect(ItemNotFound.is(error)).toBe(false);
  });

  it("reports a denial as FORBIDDEN with its reason", () => {
    const error = rejectionGraphQLError({
      kind: "denied",
      reason: "Not a member",
    });

    expect(error.message).toBe("Not a member");
    expect(error.extensions).toEqual({ code: "FORBIDDEN" });
  });

  it("keeps both extensions through Apollo's formatting", async () => {
    const server = new ApolloServer({
      typeDefs: "type Query { ok: Boolean } type Mutation { reject: Boolean }",
      resolvers: {
        Mutation: {
          reject: () => {
            throw rejectionGraphQLError(declared);
          },
        },
      },
      includeStacktraceInErrorResponses: false,
    });
    await server.start();
    try {
      const response = await server.executeOperation({
        query: "mutation { reject }",
      });
      const body = response.body as {
        singleResult: { errors?: unknown[]; data?: unknown };
      };
      const [error] = JSON.parse(JSON.stringify(body.singleResult.errors)) as {
        message: string;
        extensions: Record<string, unknown>;
      }[];

      expect(error.message).toBe("No item x1");
      expect(error.extensions).toEqual({
        code: "ITEM_NOT_FOUND",
        errorName: "ItemNotFound",
      });
      expect(ItemNotFound.is(error)).toBe(true);
    } finally {
      await server.stop();
    }
  });
});
