import { expect, it } from "vitest";
import { billing } from "../scripts/billing.js";
import {
  addFile,
  addFolder,
  createDrive,
  startDriveReactor,
} from "./grader-kit/drive-fixture.js";

it("corrects one clause and transfers its citation on both sides", async () => {
  const { client, reactor } = await startDriveReactor();
  try {
    const drive = await createDrive(client, "Billing");
    const pending = await addFolder(client, drive, "Pending");
    const issued = await addFolder(client, drive, "Issued");
    const contracts = await addFolder(client, drive, "Contracts");
    const original = await addFile(
      client,
      drive,
      "project/invoice",
      "INV-17",
      issued,
    );
    const replacement = await addFile(
      client,
      drive,
      "project/invoice",
      "INV-28",
      pending,
    );
    const contract = await addFile(
      client,
      drive,
      "project/contract",
      "Service",
      contracts,
    );
    const other = await addFile(
      client,
      drive,
      "project/contract",
      "Equipment",
      contracts,
    );
    const type = "billed-under";
    const edge = (sourceId: string, targetId: string, clause: string) => ({
      sourceId,
      targetId,
      relationshipType: type,
      metadata: { clause },
    });
    for (const [id, clause] of [
      [contract, "2.1"],
      [other, "A.7"],
    ]) {
      const link = await client.write.addRelationship(original, id, type, {
        clause,
      });
      await link.readable;
    }
    const outgoing = async (id: string) =>
      (await client.read.getOutgoingRelationshipEdges(id, type)).results;
    const incoming = async () =>
      (await client.read.getIncomingRelationshipEdges(contract, type)).results;
    const commands = billing(client);
    const corrected = "4.2(b)";
    const unchanged = edge(original, other, "A.7");
    const updated = edge(original, contract, corrected);
    await commands.correctClause(original, contract, corrected);
    expect(await incoming()).toMatchObject([updated]);
    expect((await commands.relatedInvoices(contract)).results).toMatchObject([
      updated,
    ]);
    expect(await outgoing(original)).toEqual(
      expect.arrayContaining([
        expect.objectContaining(updated),
        expect.objectContaining(unchanged),
      ]),
    );

    await commands.transferCitation(original, replacement, contract);
    const moved = edge(replacement, contract, corrected);
    expect(await incoming()).toMatchObject([moved]);
    expect((await commands.relatedInvoices(contract)).results).toMatchObject([
      moved,
    ]);
    expect((await commands.contracts(replacement)).results).toMatchObject([
      moved,
    ]);
    expect((await commands.contracts(original)).results).toMatchObject([
      unchanged,
    ]);
    expect(await outgoing(replacement)).toMatchObject([moved]);
    expect(await outgoing(original)).toMatchObject([unchanged]);
    for (const [id, parentFolder] of [
      [original, issued],
      [replacement, pending],
      [contract, contracts],
      [other, contracts],
    ]) {
      expect(await client.read.drives.getNode(drive, id)).toMatchObject({
        id,
        parentFolder,
      });
      expect((await client.read.get(id)).header.id).toBe(id);
    }
  } finally {
    reactor.kill();
  }
}, 180_000);
