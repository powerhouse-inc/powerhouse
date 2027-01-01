import {
  addRelationshipAction,
  removeRelationshipAction,
} from "@powerhousedao/reactor";
import { describe, expect, it } from "vitest";
import {
  CustomerV1,
  InvoiceV1,
  crossRevenue,
  directRevenue,
  revenue,
  storedRevenue,
} from "./utils/billing.js";
import { driveBackends, driveFixture } from "./utils/drive-harness.js";

describe.each(driveBackends)("Drive reports [%s]", (_name, openBackend) => {
  const { start } = driveFixture(openBackend);
  async function ledger() {
    const hidden = new Set<string>();
    const h = await start((builder) =>
      builder
        .withDocumentModelSources([CustomerV1, InvoiceV1])
        .withModelIndexes({
          packageName: "accounts",
          indexes: { revenue, storedRevenue, directRevenue, crossRevenue },
        })
        .withIndexPolicy({
          tenant: "ledger",
          revision: "r1",
          canRead: (_subject, id) => !hidden.has(id),
          canReadFolder: (_subject, _drive, _branch, id) => !hidden.has(id),
        }),
    );
    const { drives, read, write } = h;
    const driveId = (await drives.create({ global: { name: "Sales" } })).header
      .id;
    const customerId = (
      await drives.addFile(driveId, CustomerV1.utils.createDocument())
    ).header.id;
    const add = async (totalMinor: number, folder?: string) => {
      const invoice = await drives.addFile(
        driveId,
        InvoiceV1.utils.createDocument(),
        folder,
      );
      const id = invoice.header.id;
      await (
        await write.execute(id, "main", [
          InvoiceV1.actions.issue({
            customerId,
            totalMinor,
            currency: "USD",
            status: "OPEN",
          }),
        ])
      ).readable;
      return id;
    };
    return { driveId, customerId, drives, read, write, hidden, add };
  }

  it("groups eligible contributions after source and folder checks, including changes without invoice writes", async () => {
    const { driveId, customerId, drives, read, write, hidden, add } =
      await ledger();
    const folder = await drives.addFolder(driveId, "Archive");
    const nested = await drives.addFolder(driveId, "Tax", folder.id);
    const a = await add(100),
      b = await add(40, nested.id);
    const hundred = {
      invoices: "1",
      totalMinor: "100",
      averageMinor: "100.00",
    };
    const forty = { invoices: "1", totalMinor: "40", averageMinor: "40.00" };
    const both = { invoices: "2", totalMinor: "140", averageMinor: "70.00" };
    const check = async (
      total: typeof both | null,
      root: typeof both | null,
      name = "City Books",
    ) => {
      for (const plan of [revenue, storedRevenue, directRevenue]) {
        const result = await read.queryIndex(plan, {
          driveId,
          prefix: [customerId],
        });
        const expected = plan === directRevenue ? root : total;
        expect(
          result.results.map((hit) => ({ key: hit.key, value: hit.value })),
        ).toEqual(
          expected ? [{ key: [customerId, "USD", name], value: expected }] : [],
        );
      }
    };
    await check(both, hundred);
    hidden.add(folder.id);
    await check(hundred, hundred);
    await expect(
      read.queryIndex(revenue, { driveId, folderId: nested.id }),
    ).rejects.toMatchObject({ code: "INDEX_DENIED" });
    hidden.clear();
    hidden.add(a);
    await check(forty, null);
    hidden.clear();
    hidden.add(customerId);
    await check(null, null);
    hidden.clear();
    await drives.moveNode(driveId, b, undefined);
    await check(both, both);
    await (
      await write.execute(customerId, "main", [
        CustomerV1.actions.rename({ name: "Bookshop" }),
      ])
    ).readable;
    await check(both, both, "Bookshop");
    await drives.removeNode(driveId, b);
    await check(hundred, hundred, "Bookshop");
  });

  it("re-evaluates a moved subtree in each required container without invoice edits", async () => {
    const { driveId, drives, read, add, hidden } = await ledger();
    const sales = await drives.addFolder(driveId, "Sales");
    const archived = await drives.addFolder(driveId, "Archive");
    const quarter = await drives.addFolder(driveId, "Q1", sales.id);
    await add(25, quarter.id);
    await add(75, sales.id);
    const subtotal = async (folderId?: string) => {
      const page = await read.queryIndex(crossRevenue, {
        driveId,
        folderId,
        customerDriveId: driveId,
      });
      return page.results.map((row) => row.value.totalMinor);
    };
    expect(await subtotal(sales.id)).toEqual(["100"]);
    expect(await subtotal(archived.id)).toEqual([]);
    await drives.renameNode(driveId, quarter.id, "March");
    expect(await subtotal(quarter.id)).toEqual(["25"]);
    await drives.moveNode(driveId, quarter.id, archived.id);
    expect(await subtotal(sales.id)).toEqual(["75"]);
    expect(await subtotal(archived.id)).toEqual(["25"]);
    hidden.add(archived.id);
    await expect(subtotal(quarter.id)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    expect(await subtotal()).toEqual(["75"]);
    await drives.moveNode(driveId, quarter.id, undefined);
    expect(await subtotal()).toEqual(["100"]);
    expect(await subtotal(quarter.id)).toEqual(["25"]);
    await drives.removeNode(driveId, quarter.id);
    await expect(subtotal(quarter.id)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    expect(await subtotal()).toEqual(["75"]);
  });

  it("drops a deleted file while its drive still has a link, then drops a deleted join target", async () => {
    const { driveId, customerId, read, write, add } = await ledger();
    const file = await add(40);
    await add(60);
    const check = async (expected: string[]) => {
      for (const plan of [revenue, storedRevenue, directRevenue]) {
        const page = await read.queryIndex(plan, { driveId });
        expect(page.results.map((row) => row.value.totalMinor)).toEqual(
          expected,
        );
      }
    };
    await check(["100"]);
    await (
      await write.deleteDocument(file)
    ).readable;
    await check(["60"]);
    await (
      await write.deleteDocument(customerId)
    ).readable;
    await check([]);
  });

  it("uses the requested drive per alias when a customer belongs to multiple drives", async () => {
    const { driveId, customerId, drives, read, write, hidden, add } =
      await ledger();
    await add(100);
    const customerDriveId = (
      await drives.create({ global: { name: "Directory" } })
    ).header.id;
    const customerFolderId = (
      await drives.addFolder(customerDriveId, "Customers")
    ).id;
    const link = addRelationshipAction(
      customerDriveId,
      customerId,
      "drive/child",
      {
        kind: "file",
        documentType: CustomerV1.documentModel.global.id,
        parentFolderId: customerFolderId,
      },
    );
    await (
      await write.execute(customerDriveId, "main", [link])
    ).readable;
    const cross = (drive = customerDriveId, folder?: string) =>
      read.queryIndex(crossRevenue, {
        driveId,
        customerDriveId: drive,
        customerFolderId: folder,
      });
    const hit = { results: [{ value: { totalMinor: "100" } }] };
    await expect(cross()).resolves.toMatchObject(hit);
    await expect(cross(driveId)).resolves.toMatchObject(hit);
    const unlink = removeRelationshipAction(driveId, customerId, "drive/child");
    await (
      await write.execute(driveId, "main", [unlink])
    ).readable;
    await expect(read.queryIndex(revenue, { driveId })).resolves.toMatchObject({
      results: [],
    });
    await expect(cross(driveId)).resolves.toMatchObject({ results: [] });
    await expect(
      cross(customerDriveId, customerFolderId),
    ).resolves.toMatchObject(hit);
    await expect(cross(driveId, customerFolderId)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    hidden.add(customerDriveId);
    await expect(cross()).rejects.toMatchObject({ code: "INDEX_DENIED" });
    hidden.clear();
    hidden.add(customerFolderId);
    await expect(cross()).resolves.toMatchObject({ results: [] });
    await expect(
      cross(customerDriveId, customerFolderId),
    ).rejects.toMatchObject({ code: "INDEX_DENIED" });
    hidden.clear();
    await expect(cross()).resolves.toMatchObject(hit);
  });
});
