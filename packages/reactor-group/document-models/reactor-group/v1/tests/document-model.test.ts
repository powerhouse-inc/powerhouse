import {
  groupDocumentType,
  groupMembershipActionTypes,
} from "@powerhousedao/shared/document-model";
import { describe, expect, it } from "vitest";
import { ReactorGroup, ReactorGroupV1 } from "../../index.js";
import * as packageRoot from "../../../../index.js";

const { utils } = ReactorGroupV1;

// From the legacy reactor-group.json: module, operation (the stored action
// type) and scope, which stored and signed histories replay. Error codes are
// the SCREAMING_SNAKE form of the legacy codes.
const OPERATIONS: [string, string, string, string[]][] = [
  ["group", "SET_GROUP_NAME", "global", ["INVALID_GROUP_NAME"]],
  ["group", "SET_GROUP_DESCRIPTION", "global", ["INVALID_GROUP_DESCRIPTION"]],
  [
    "group",
    "ADD_MEMBER",
    "global",
    [
      "INVALID_MEMBER_ADDRESS",
      "DUPLICATE_MEMBER",
      "GROUP_MEMBER_LIMIT_EXCEEDED",
    ],
  ],
  ["group", "REMOVE_MEMBER", "global", ["MEMBER_NOT_FOUND"]],
];

describe("ReactorGroup v1", () => {
  it("is the latest version", () => {
    expect(ReactorGroup).toBe(ReactorGroupV1);
  });

  it("is what the package root registers", () => {
    expect(packageRoot.ReactorGroupV1).toBe(ReactorGroupV1);
    expect(packageRoot.documentModels).toEqual([ReactorGroup]);
    expect(packageRoot.upgradeManifests.map((m) => m.documentType)).toEqual([
      groupDocumentType,
    ]);
  });

  it("has the document type the auth scope resolves { group } principals by", () => {
    expect(ReactorGroupV1.documentModel.global.id).toBe(groupDocumentType);
    expect(utils.createDocument().header.documentType).toBe(groupDocumentType);
  });

  it("declares its name, extension and author", () => {
    const model = ReactorGroupV1.documentModel.global;
    expect(model.name).toBe("Reactor Group");
    expect(model.extension).toBe(".phrg");
    expect(model.author).toStrictEqual({
      name: "Powerhouse",
      website: "https://powerhouse.inc",
    });
  });

  it("keeps the legacy action types and scopes, with SCREAMING_SNAKE error codes", () => {
    const [specification] = ReactorGroupV1.documentModel.global.specifications;
    const declared = specification.modules.flatMap((module) =>
      module.operations.map((operation) => [
        module.name,
        operation.name,
        operation.scope,
        operation.errors.map((error) => error.code),
      ]),
    );
    expect(declared).toStrictEqual(OPERATIONS);
  });

  it("declares every membership action type the groups projection reads", () => {
    const [specification] = ReactorGroupV1.documentModel.global.specifications;
    const declared = specification.modules.flatMap((module) =>
      module.operations.map((operation) => operation.name),
    );
    expect(declared).toEqual(
      expect.arrayContaining([...groupMembershipActionTypes]),
    );
  });

  it("creates a document with an empty member list", () => {
    const document = utils.createDocument();
    expect(document.state.global).toStrictEqual({
      name: "",
      description: "",
      members: [],
    });
    expect(document.state.local).toStrictEqual({});
    expect(utils.isDocumentOfType(document)).toBe(true);
    expect(utils.isStateOfType(document.state)).toBe(true);
  });

  it("refuses a document of another type", () => {
    const document = utils.createDocument();
    document.header.documentType = "powerhouse/other";
    expect(utils.isDocumentOfType(document)).toBe(false);
    expect(() => utils.assertIsDocumentOfType(document)).toThrow();
  });

  it.each([
    [
      "members that are not strings",
      { name: "", description: "", members: [1] },
    ],
    ["a null member", { name: "", description: "", members: [null] }],
    ["no member list", { name: "", description: "" }],
    ["no name", { description: "", members: [] }],
    ["no description", { name: "", members: [] }],
  ])("refuses a state with %s", (_, global) => {
    const document = utils.createDocument();
    const state = { ...document.state, global };
    expect(utils.isStateOfType(state)).toBe(false);
    expect(() => utils.assertIsStateOfType(state)).toThrow();
    expect(utils.isDocumentOfType({ ...document, state })).toBe(false);
  });

  it("declares the legacy state and input schemas", () => {
    const [specification] = ReactorGroupV1.documentModel.global.specifications;
    expect(specification.state.global.schema).toBe(
      [
        '"""',
        "A member address list gated by the group document's own auth scope. Addresses",
        "are stored as given and compared case-insensitively, matching how { address }",
        "principals are compared during auth evaluation.",
        '"""',
        "type ReactorGroupState {",
        '  "Display name of the group."',
        "  name: String!",
        '  "Free-text description of the group\'s purpose."',
        "  description: String!",
        '  "Member wallet addresses. No duplicates under case-insensitive comparison."',
        "  members: [String!]!",
        "}",
        "",
      ].join("\n"),
    );
    expect(
      specification.modules[0].operations.map((operation) => operation.schema),
    ).toEqual([
      "input SetGroupNameInput {\n  name: String!\n}\n",
      "input SetGroupDescriptionInput {\n  description: String!\n}\n",
      "input AddMemberInput {\n  address: String!\n}\n",
      "input RemoveMemberInput {\n  address: String!\n}\n",
    ]);
  });

  it("refuses a document missing a header field", () => {
    for (const field of [
      "id",
      "name",
      "createdAtUtcIso",
      "lastModifiedAtUtcIso",
    ] as const) {
      const document = utils.createDocument();
      const header: Partial<typeof document.header> = { ...document.header };
      delete header[field];
      expect(utils.isDocumentOfType({ ...document, header })).toBe(false);
    }
  });
});
