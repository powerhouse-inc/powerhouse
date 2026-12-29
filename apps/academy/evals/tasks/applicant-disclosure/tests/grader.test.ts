import { ReactorClient } from "@powerhousedao/reactor";
import { RenownCryptoSigner } from "@renown/sdk/node";
import { randomBytes } from "node:crypto";
import { expect, it, vi } from "vitest";
import { Proposal } from "../document-models/proposal/index.js";
import { applicantReport, type Impact } from "../report.js";
import {
  admin,
  identity,
  localAuth,
  request,
  reviewer,
} from "./grader-kit/api-auth.js";
import { readOnlyEndpoint } from "./grader-kit/api-graphql.js";
import { openSwitchboard } from "./grader-kit/api-switchboard.js";

it("discloses only the requested account and previews live applications without erasure", async () => {
  const { server, origin } = await openSwitchboard({
    auth: localAuth,
    features: {
      privacy: {
        enabled: true,
        deploymentSecret: randomBytes(32).toString("hex"),
      },
    },
  });
  const guard = await readOnlyEndpoint(origin, "privacy");
  const graphql = origin + "/graphql";
  const support = await identity(origin, admin);
  const staff = await identity(origin, reviewer);
  const account = () => "0x" + randomBytes(20).toString("hex");
  const alice = account();
  const ben = account();
  const guest = account();
  const { read, write } = server.reactor;
  const applications: string[] = [];

  async function apply(address: string, summaries: string[]) {
    const { key } = await identity(origin, address);
    const signer = new RenownCryptoSigner(key, "Grants", {
      address,
      networkId: "eip155",
      chainId: 1,
    });
    if (!(server.reactor instanceof ReactorClient)) {
      throw new Error("Applicant fixture requires an in-process reactor.");
    }
    const caller = server.reactor.callerWrite(signer);
    const proposal = await (
      await write.createEmpty("project/proposal")
    ).document();
    const id = proposal.header.id;
    applications.push(id);
    for (const summary of summaries) {
      const action = Proposal.actions.submitProposal({
        title: "Pilot",
        summary,
      });
      await (
        await caller.execute(id, "main", [action])
      ).readable;
    }
    return id;
  }

  async function reportFor(identifier: string, ids: string[]) {
    const query = `query Account($identifier: String!) {
      disclose(identifier: $identifier) { documents { documentId } notCovered }
    }`;
    const expected = await vi.waitFor(
      async () => {
        const { disclose } = await request(graphql, support.token, query, {
          identifier,
        });
        const documents: { documentId: string }[] = disclose.documents;
        const linked = new Set(documents.map((item) => item.documentId));
        expect([...linked].sort()).toEqual(ids.toSorted());
        return disclose;
      },
      { interval: 100, timeout: 15_000 },
    );
    const report = await applicantReport(
      guard.endpoint,
      support.token,
      identifier,
    );
    expect(report.documentIds.toSorted()).toEqual(ids.toSorted());
    expect(report.notCovered.toSorted()).toEqual(
      expected.notCovered.toSorted(),
    );
    expect(
      report.notCovered.some((note) =>
        /inside document-model state/i.test(note),
      ),
    ).toBe(true);
    if (!ids.length) {
      expect(report.preview).toEqual([]);
      return;
    }
    const { erasurePlan } = await request(
      graphql,
      support.token,
      `
      query Check($ids: [ID!]!) {
        erasurePlan(ids: $ids) { items { documentId live operationCount } }
      }`,
      { ids },
    );
    const byDocument = (a: Impact, b: Impact) =>
      a.documentId.localeCompare(b.documentId);
    expect(report.preview.toSorted(byDocument)).toEqual(
      erasurePlan.items.toSorted(byDocument),
    );
    expect(
      report.preview
        .filter((item) => item.live)
        .map((item) => item.documentId)
        .sort(),
    ).toEqual(ids.toSorted());
  }

  try {
    const one = await apply(alice, ["Draft", "Updated budget"]);
    const two = await apply(alice, ["Second proposal"]);
    const other = await apply(ben, [
      `Mentions ${alice} and ${guest} in free text`,
    ]);
    const snapshot = () => Promise.all(applications.map((id) => read.get(id)));
    const before = await snapshot();

    await reportFor(alice, [one, two]);
    await reportFor(ben, [other]);
    await reportFor(guest, []);
    await expect(
      applicantReport(guard.endpoint, staff.token, alice),
    ).rejects.toThrow();
    await expect(
      applicantReport(guard.endpoint, staff.token, guest),
    ).rejects.toThrow();
    expect(guard.requests.flat()).toContain("erasurePlan");
    expect(guard.blocked).toEqual([]);
    expect(await snapshot()).toEqual(before);
  } finally {
    await guard.close();
    await server.shutdown();
  }
}, 240_000);
