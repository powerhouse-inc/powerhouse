import {
  groupDocumentType,
  initializeAuth,
  removeGrant,
} from "@powerhousedao/shared/document-model";
import { defineDocumentModel, materialize, ph } from "document-model";
import { expect, it, onTestFinished, vi } from "vitest";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import { bindModelIndexes } from "../../../src/indexes/client.js";
import { authSubjectFromSigner } from "../../../src/decision/auth-subject.js";
import { ReactorClientBuilder } from "../../../src/core/reactor-client-builder.js";
import { TestP256Signer } from "../../utils/p256-signer.js";
import { Assignment } from "../fixture.js";

const group = defineDocumentModel({
  name: "IndexGroup",
  id: groupDocumentType,
  description: "",
  author: { name: "Test" },
  extension: "group",
  version: 1,
  scopes: {
    global: {
      schema: ph.object("IndexGroupState", {
        fields: {
          members: ph.list(ph.String({ required: true }), { required: true }),
        },
      }),
      initialValue: { members: [] },
    },
  },
});
const members = group.module("members", {
  operations: ({ global }) => ({
    addMember: global({
      input: { address: ph.String({ required: true }) },
      reduce(state, input) {
        state.members.push(input.address);
      },
    }),
    removeMember: global({
      input: { address: ph.String({ required: true }) },
      reduce(state, input) {
        state.members = state.members.filter(
          (member) => member !== input.address,
        );
      },
    }),
  }),
});
const Group = materialize(
  group.version({
    modules: [members],
    indexes: ({ doc, index }) => ({
      byMember: index.each(doc.state.global.members),
    }),
  }),
);

async function fixture() {
  const identity = await TestP256Signer.create();
  const signer = identity.asISigner();
  const { read, write, reactorModule, documentView } =
    await new ReactorClientBuilder()
      .withSigner(signer)
      .withReactorBuilder(
        new ReactorBuilder()
          .withDocumentModelSources([Assignment, Group])
          .withExecutorConfig({
            featureFlags: {
              documentDecisions: true,
              authEnforcement: true,
              authGroups: true,
            },
          }),
      )
      .buildModule();
  onTestFinished(() => reactorModule!.shutdown());
  const createGroup = async () =>
    (await (await write.create(Group.utils.createDocument())).readable)
      .documentId;
  const listed = await createGroup();
  const other = await createGroup();
  const member = { address: identity.user.address };
  const grant = async (id: string) =>
    (await write.execute(id, "main", [Group.actions.addMember(member)]))
      .readable;
  await grant(listed);
  const create = async () =>
    (await (await write.create(Assignment.utils.createDocument())).readable)
      .documentId;
  const visible = await create();
  const guarded = await create();
  await (
    await write.execute(guarded, "main", [
      initializeAuth({
        version: 1,
        grants: [
          {
            id: "view",
            description: "Group members can read the task",
            effect: "allow",
            principal: { group: listed },
            capability: { can: "read", scope: "global" },
          },
          {
            id: "admin",
            description: "Keep the policy editable",
            effect: "allow",
            principal: { anyone: true },
            capability: { can: "execute", scope: "auth" },
          },
          {
            id: "delete",
            description: "Permit document removal",
            effect: "allow",
            principal: { anyone: true },
            capability: { can: "execute", scope: "document" },
          },
        ],
      }),
    ])
  ).readable;

  // Write after checking the gated source but before the reader returns.
  // An unrelated group changes every time, so a global retry loop cannot pass.
  function editsDuringRelease(source: string, unrelated: string) {
    let pending = false;
    let edits = 0;
    let onRelease: (() => Promise<unknown>) | undefined;
    const reader = bindModelIndexes(read, {
      binding: "signed-reader",
      subject: authSubjectFromSigner(signer),
      authorize(id) {
        if (id === source) pending = true;
        return true;
      },
      audience: () => false,
      async admit() {
        if (!pending) return true;
        pending = false;
        if (onRelease) {
          const edit = onRelease;
          onRelease = undefined;
          await edit();
        } else {
          if (++edits > 6)
            throw new Error(
              "Unrelated writes prevented a stable page from completing",
            );
          await (
            await write.execute(unrelated, "main", [
              Group.actions.addMember({ address: "0xa" + edits }),
            ])
          ).readable;
        }
        return true;
      },
    });
    return {
      reader,
      get edits() {
        return edits;
      },
      next(edit: () => Promise<unknown>) {
        onRelease = edit;
      },
    };
  }

  return {
    read,
    write,
    purge: reactorModule!.documentPurgeService,
    retention: modelIndexStore(documentView)!.retention,
    createGroup,
    listed,
    other,
    member,
    grant,
    visible,
    guarded,
    editsDuringRelease,
  };
}

it("keeps a pinned result through an unrelated group edit and rechecks the group that grants access", async () => {
  const {
    read,
    write,
    editsDuringRelease,
    listed,
    other,
    member,
    grant,
    visible,
    guarded,
  } = await fixture();
  const { byLabel } = Assignment.indexes;
  const options = { snapshot: true, limit: 1 };
  const first = await read.queryIndex(byLabel, options);
  const next = await first.next!();
  expect(
    [first.results[0].documentId, next.results[0].documentId].sort(),
  ).toEqual([visible, guarded].sort());
  const { token } = await grant(other);
  await expect(
    read.queryIndex(byLabel, {
      ...options,
      cursor: first.nextCursor,
      consistencyToken: token,
    }),
  ).resolves.toMatchObject({ results: next.results });
  const hook = editsDuringRelease(guarded, other);
  const { reader } = hook;
  const during = await reader.queryIndex(byLabel, options);
  expect((await during.next!()).results).toEqual(next.results);
  expect(hook.edits).toBeGreaterThan(0);
  hook.next(
    async () =>
      (
        await write.execute(listed, "main", [
          Group.actions.removeMember(member),
        ])
      ).readable,
  );
  await expect(during.next!()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  await grant(listed);
  const removed = await (
    await write.execute(listed, "main", [Group.actions.removeMember(member)])
  ).readable;
  await expect(first.next!()).rejects.toMatchObject({
    code: "INDEX_CURSOR_STALE",
  });
  const current = await read.queryIndex(byLabel, {
    consistencyToken: removed.token,
  });
  expect(current.results.map((row) => row.documentId)).toEqual([visible]);
  const restored = await grant(listed);
  const refreshed = await read.queryIndex(byLabel, {
    consistencyToken: restored.token,
  });
  expect(refreshed.results.map((row) => row.documentId).sort()).toEqual(
    [visible, guarded].sort(),
  );
}, 30000);

it.each(["revoke", "purge"])(
  "rechecks the audience of a group when a referencing policy changes during release (%s)",
  async (operation) => {
    const {
      read,
      write,
      purge,
      retention,
      editsDuringRelease,
      listed,
      other,
      grant,
      guarded,
      createGroup,
      member,
    } = await fixture();
    await grant(other);
    const unrelated = await createGroup();
    await (
      await write.execute(listed, "main", [
        initializeAuth({
          version: 1,
          grants: [
            {
              id: "admin",
              description: "Keep the policy editable",
              effect: "allow",
              principal: { anyone: true },
              capability: { can: "execute", scope: "auth" },
            },
          ],
        }),
      ])
    ).readable;
    const { byMember } = Group.indexes;
    const before = await read.queryIndex(byMember, {});
    expect(before.results.map((row) => row.documentId).sort()).toEqual(
      [listed, other].sort(),
    );
    const hook = editsDuringRelease(listed, unrelated);
    const { reader } = hook;
    const page = await reader.queryIndex(byMember, {
      snapshot: true,
      limit: 1,
      eq: [member.address],
    });
    expect(hook.edits).toBeGreaterThan(0);
    expect((await page.next!()).results).toHaveLength(1);
    hook.next(async () => {
      if (operation === "revoke")
        return (
          await write.execute(guarded, "main", [removeGrant({ id: "view" })])
        ).readable;
      const pause = vi.spyOn(retention, "drain").mockResolvedValue(false);
      const hold = vi.spyOn(retention, "release").mockResolvedValue(false);
      onTestFinished(() => {
        pause.mockRestore();
        hold.mockRestore();
      });
      await (
        await write.deleteDocument(guarded)
      ).readable;
      const [job] = await purge.enqueuePurge([guarded], "drop-policy");
      return read.waitForJob(job.id);
    });
    await expect(page.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    expect(
      (await read.queryIndex(byMember, { eq: [member.address] })).results.map(
        (row) => row.documentId,
      ),
    ).toEqual([other]);
  },
  30000,
);
