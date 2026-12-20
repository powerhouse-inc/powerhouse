import type { DocumentOf } from "document-model";
import { describe, expect, it } from "vitest";
import { ReactorGroupV1 } from "../../index.js";
import {
  MAX_GROUP_DESCRIPTION_LENGTH,
  MAX_GROUP_MEMBERS,
  MAX_GROUP_NAME_LENGTH,
} from "../modules/group.js";

const { actions, reducer, utils } = ReactorGroupV1;

type ReactorGroupDocument = DocumentOf<typeof ReactorGroupV1>;

function withMembers(members: string[]): ReactorGroupDocument {
  return utils.createDocument({
    global: { name: "", description: "", members },
  });
}

function lastOperation(document: ReactorGroupDocument) {
  return document.operations.global.at(-1)!;
}

describe("actions", () => {
  it.each([
    ["SET_GROUP_NAME", actions.setGroupName({ name: " Staff " })],
    [
      "SET_GROUP_DESCRIPTION",
      actions.setGroupDescription({ description: " d " }),
    ],
    ["ADD_MEMBER", actions.addMember({ address: " 0xAbC1 " })],
    ["REMOVE_MEMBER", actions.removeMember({ address: " 0xAbC1 " })],
  ])("store %s in global with its input as given", (type, action) => {
    expect(action).toMatchObject({ type, scope: "global" });
    const stored = reducer(withMembers(["0xAbC1"]), action).operations.global;
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ index: 0, action: { type } });
    expect(stored[0].action.input).toStrictEqual(action.input);
  });

  it("caps names at 200, descriptions at 2000 and groups at 1000 members", () => {
    expect([
      MAX_GROUP_NAME_LENGTH,
      MAX_GROUP_DESCRIPTION_LENGTH,
      MAX_GROUP_MEMBERS,
    ]).toEqual([200, 2000, 1000]);
  });
});

describe("setGroupName", () => {
  it("sets the trimmed name", () => {
    const updated = reducer(
      utils.createDocument(),
      actions.setGroupName({ name: "  Legal Staff " }),
    );
    expect(lastOperation(updated).error).toBeUndefined();
    expect(updated.state.global.name).toBe("Legal Staff");
  });

  it("accepts a name of exactly the cap once trimmed", () => {
    const name = "a".repeat(MAX_GROUP_NAME_LENGTH);
    const updated = reducer(
      utils.createDocument(),
      actions.setGroupName({ name: ` ${name} ` }),
    );
    expect(lastOperation(updated).error).toBeUndefined();
    expect(updated.state.global.name).toBe(name);
  });

  it.each([
    ["an empty name", "   "],
    ["a name over the length cap", "a".repeat(MAX_GROUP_NAME_LENGTH + 1)],
  ])("rejects %s", (_, name) => {
    const updated = reducer(
      utils.createDocument(),
      actions.setGroupName({ name }),
    );
    expect(lastOperation(updated)).toMatchObject({
      error: `Group name must be non-empty and at most ${MAX_GROUP_NAME_LENGTH} characters`,
      errorCode: "INVALID_GROUP_NAME",
    });
    expect(updated.state.global.name).toBe("");
  });
});

describe("setGroupDescription", () => {
  it("sets the description as given", () => {
    const updated = reducer(
      utils.createDocument(),
      actions.setGroupDescription({ description: " Reviews tolls " }),
    );
    expect(lastOperation(updated).error).toBeUndefined();
    expect(updated.state.global.description).toBe(" Reviews tolls ");
  });

  it("accepts a description of exactly the cap", () => {
    const description = "a".repeat(MAX_GROUP_DESCRIPTION_LENGTH);
    const updated = reducer(
      utils.createDocument(),
      actions.setGroupDescription({ description }),
    );
    expect(lastOperation(updated).error).toBeUndefined();
    expect(updated.state.global.description).toBe(description);
  });

  it("rejects a description over the length cap", () => {
    const updated = reducer(
      utils.createDocument(),
      actions.setGroupDescription({
        description: "a".repeat(MAX_GROUP_DESCRIPTION_LENGTH + 1),
      }),
    );
    expect(lastOperation(updated)).toMatchObject({
      error: `Group description must be at most ${MAX_GROUP_DESCRIPTION_LENGTH} characters`,
      errorCode: "INVALID_GROUP_DESCRIPTION",
    });
    expect(updated.state.global.description).toBe("");
  });
});

describe("addMember", () => {
  it("adds the trimmed address with its case kept", () => {
    const updated = reducer(
      utils.createDocument(),
      actions.addMember({ address: " 0xAbC1 " }),
    );
    expect(lastOperation(updated).error).toBeUndefined();
    expect(updated.state.global.members).toEqual(["0xAbC1"]);
  });

  it("appends in order", () => {
    let document = reducer(
      utils.createDocument(),
      actions.addMember({ address: "0xB" }),
    );
    document = reducer(document, actions.addMember({ address: "0xA" }));
    expect(document.state.global.members).toEqual(["0xB", "0xA"]);
  });

  it("rejects an empty address", () => {
    const updated = reducer(
      utils.createDocument(),
      actions.addMember({ address: "   " }),
    );
    expect(lastOperation(updated)).toMatchObject({
      error: "Member address must be non-empty",
      errorCode: "INVALID_MEMBER_ADDRESS",
    });
    expect(updated.state.global.members).toEqual([]);
  });

  it("rejects a duplicate under case-insensitive comparison", () => {
    const updated = reducer(
      withMembers(["0xAbC1"]),
      actions.addMember({ address: " 0xabc1" }),
    );
    expect(lastOperation(updated)).toMatchObject({
      error: "Address is already a member: 0xabc1",
      errorCode: "DUPLICATE_MEMBER",
    });
    expect(updated.state.global.members).toEqual(["0xAbC1"]);
  });

  it("accepts the last member below the cap and rejects one past it", () => {
    const members = Array.from(
      { length: MAX_GROUP_MEMBERS - 1 },
      (_, i) => `0x${i}`,
    );
    const full = reducer(
      withMembers(members),
      actions.addMember({ address: "0xLast" }),
    );
    expect(full.state.global.members).toHaveLength(MAX_GROUP_MEMBERS);

    const over = reducer(full, actions.addMember({ address: "0xOver" }));
    expect(lastOperation(over)).toMatchObject({
      error: `A group holds at most ${MAX_GROUP_MEMBERS} members`,
      errorCode: "GROUP_MEMBER_LIMIT_EXCEEDED",
    });
    expect(over.state.global.members).toHaveLength(MAX_GROUP_MEMBERS);

    // A full group still reports an empty or duplicate address as such.
    const empty = reducer(full, actions.addMember({ address: " " }));
    expect(lastOperation(empty).errorCode).toBe("INVALID_MEMBER_ADDRESS");
    const duplicate = reducer(full, actions.addMember({ address: "0XLAST" }));
    expect(lastOperation(duplicate).errorCode).toBe("DUPLICATE_MEMBER");
  });
});

describe("removeMember", () => {
  it("removes the member matched case-insensitively after trimming", () => {
    const updated = reducer(
      withMembers(["0xDeF2", "0xAbC1", "0x9876"]),
      actions.removeMember({ address: " 0XABC1 " }),
    );
    expect(lastOperation(updated).error).toBeUndefined();
    expect(updated.state.global.members).toEqual(["0xDeF2", "0x9876"]);
  });

  it("rejects an address that is not a member", () => {
    const updated = reducer(
      withMembers(["0xAbC1"]),
      actions.removeMember({ address: " 0xNope " }),
    );
    expect(lastOperation(updated)).toMatchObject({
      error: "Address is not a member: 0xNope",
      errorCode: "MEMBER_NOT_FOUND",
    });
    expect(updated.state.global.members).toEqual(["0xAbC1"]);
  });

  it("lets a removed member be added again", () => {
    let document = withMembers(["0xAbC1"]);
    document = reducer(document, actions.removeMember({ address: "0xabc1" }));
    document = reducer(document, actions.addMember({ address: "0xabc1" }));
    expect(document.state.global.members).toEqual(["0xabc1"]);
  });
});

describe("an action under another scope", () => {
  // Group state is global; the groups projection reads only that stream.
  // Legacy reduced into the action's scope, so SET_GROUP_NAME and
  // SET_GROUP_DESCRIPTION under "local" wrote local state; they are now
  // refused like every other group operation.
  const sampleActions = {
    SET_GROUP_NAME: actions.setGroupName({ name: "Renamed" }),
    SET_GROUP_DESCRIPTION: actions.setGroupDescription({
      description: "Changed",
    }),
    ADD_MEMBER: actions.addMember({ address: "0xIntruder" }),
    REMOVE_MEMBER: actions.removeMember({ address: "0xAbC1" }),
  };

  it("covers every declared operation", () => {
    const [specification] = ReactorGroupV1.documentModel.global.specifications;
    expect(
      specification.modules.flatMap((module) =>
        module.operations.map((operation) => operation.name),
      ),
    ).toEqual(Object.keys(sampleActions));
  });

  it.each(["local", "document", "custom"])(
    "is refused under %s and leaves every scope unchanged",
    (scope) => {
      const document = withMembers(["0xAbC1"]);
      for (const action of Object.values(sampleActions)) {
        const updated = reducer(document, { ...action, scope });
        const operations = updated.operations[scope] ?? [];
        expect(operations.at(-1)?.error).toBe(
          `Group operations apply to the global scope, not "${scope}"`,
        );
        expect(updated.state).toStrictEqual(document.state);
      }
    },
  );
});

describe("a stored history", () => {
  // Hashes and errors recorded from the legacy model: stored and signed
  // histories must replay to the same values.
  it("replays to the legacy hashes, errors and state", () => {
    let document = utils.createDocument();
    for (const action of [
      actions.setGroupName({ name: " Legal Staff " }),
      actions.setGroupDescription({ description: " Signs contracts " }),
      actions.addMember({ address: "0xAbC1" }),
      actions.addMember({ address: " 0xDeF2 " }),
      actions.addMember({ address: "0xabc1" }),
      actions.addMember({ address: "  " }),
      actions.removeMember({ address: "0XABC1" }),
      actions.removeMember({ address: "0xNope" }),
      actions.setGroupName({ name: "" }),
      actions.addMember({ address: "0xAbC1" }),
    ]) {
      document = reducer(document, action);
    }
    expect(
      document.operations.global.map(({ index, hash, error }) => [
        index,
        hash,
        error ?? null,
      ]),
    ).toStrictEqual([
      [0, "BU3C3EvbF2xH7B2H0zrSqNY0eUk=", null],
      [1, "tjqyO6WTPmpZC5NPSbymLtHTNi4=", null],
      [2, "YB9cXfvjzEPff606MnHpU5pBMB0=", null],
      [3, "RypcCDlAW7JsK5cE9uCuoqmp11c=", null],
      [
        4,
        "RypcCDlAW7JsK5cE9uCuoqmp11c=",
        "Address is already a member: 0xabc1",
      ],
      [5, "RypcCDlAW7JsK5cE9uCuoqmp11c=", "Member address must be non-empty"],
      [6, "akskbLJZyFjJvVbdeLiZGlONIUw=", null],
      [7, "akskbLJZyFjJvVbdeLiZGlONIUw=", "Address is not a member: 0xNope"],
      [
        8,
        "akskbLJZyFjJvVbdeLiZGlONIUw=",
        "Group name must be non-empty and at most 200 characters",
      ],
      [9, "ITzo6Ru4U2Lxv71HZw8BLIX2CX8=", null],
    ]);
    expect(document.state.global).toStrictEqual({
      name: "Legal Staff",
      description: " Signs contracts ",
      members: ["0xDeF2", "0xAbC1"],
    });
  });
});
