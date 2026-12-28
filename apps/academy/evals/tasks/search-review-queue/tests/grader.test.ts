import { expect, it, vi } from "vitest";
import { Proposal } from "../document-models/proposal/index.js";
import {
  admin,
  assignRead,
  colleague,
  identity,
  localAuth,
  request,
  reviewer,
} from "./grader-kit/api-auth.js";
import { openSwitchboard } from "./grader-kit/api-switchboard.js";

it("searches the shared index as two different reviewers and an admin", async () => {
  const { server, origin } = await openSwitchboard({
    auth: {
      ...localAuth,
      documentPermissions: { enabled: true, cacheTtlMs: 0 },
    },
  });
  const { read, write } = server.reactor;
  const endpoint = origin + "/graphql";
  const wait = { timeout: 12_000, interval: 100 };
  try {
    const operator = await identity(origin, admin);
    const first = await identity(origin, reviewer);
    const second = await identity(origin, colleague);

    async function drive(name: string) {
      return (
        await (
          await write.createEmpty("powerhouse/document-drive", { name })
        ).document()
      ).header.id;
    }
    async function submit(round: string, title: string, reader?: string) {
      const proposal = await read.newDocument("project/proposal", {
        name: title,
      });
      const created = await write.drives.addFile(round, proposal);
      await created.readable;
      const id = created.documentId;
      const action = Proposal.actions.submitProposal({
        title,
        summary: "Confidential request",
      });
      await (
        await write.execute(id, "main", [action])
      ).readable;
      if (reader) await assignRead(origin, operator.token, id, reader);
      return { id, title };
    }

    const spring = await drive("Spring");
    const fall = await drive("Fall");
    const park = await submit(spring, "Community solar park", reviewer);
    const farms = await submit(spring, "Solar farms", colleague);
    const water = await submit(spring, "Clean water");
    const lab = await submit(fall, "Solar research lab", reviewer);

    async function search(token: string, roundId: string, text = "solar") {
      const result = await request(
        endpoint,
        token,
        `
        query Search($roundId: String!, $text: String!) {
          searchProposals(roundId: $roundId, text: $text) { id title }
        }`,
        { roundId, text },
      );
      return result.searchProposals;
    }

    await vi.waitFor(async () => {
      expect(await search(operator.token, spring)).toEqual(
        expect.arrayContaining([park, farms]),
      );
      expect(await search(operator.token, fall)).toContainEqual(lab);
    }, wait);
    const all = await search(operator.token, spring);
    expect(all).toHaveLength(2);
    expect(all).toEqual(expect.arrayContaining([park, farms]));
    await vi.waitFor(async () => {
      expect(await search(first.token, spring)).toEqual([park]);
      expect(await search(second.token, spring)).toEqual([farms]);
    }, wait);
    expect(await search(first.token, fall)).toEqual([lab]);
    expect(await search(second.token, fall)).toEqual([]);
    expect(await search(first.token, spring, "WATER")).toEqual([water]);
    expect(await search(operator.token, fall, "park")).toEqual([]);
  } finally {
    await server.shutdown();
  }
}, 240_000);
