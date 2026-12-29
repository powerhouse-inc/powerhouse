import { createHash, randomUUID } from "node:crypto";
import { expect } from "vitest";
import { ExpenseReport } from "../../document-models/expense-report/index.js";
import {
  admin,
  colleague,
  identity,
  localAuth,
  request,
  reviewer,
} from "./api-auth.js";
import { openSwitchboard } from "./api-switchboard.js";

// Real authenticated HTTP, real storage and a real reference index. A live
// reservation is intentionally left open until the caller invokes finish().
export async function withFinance(
  run: (fixture: Awaited<ReturnType<typeof finance>>) => Promise<void>,
) {
  const host = await openSwitchboard({
    auth: {
      ...localAuth,
      documentPermissions: { enabled: true, cacheTtlMs: 0 },
    },
    features: { attachments: true },
  });
  try {
    await run(await finance(host));
  } finally {
    await host.server.shutdown();
  }
}

async function finance({
  server,
  origin,
}: Awaited<ReturnType<typeof openSwitchboard>>) {
  const { read, write } = server.reactor;
  const operator = await identity(origin, admin);
  const user = await identity(origin, reviewer);
  const other = await identity(origin, colleague);
  const auth = (token: string) => ({ authorization: "Bearer " + token });
  const drive = await (
    await write.createEmpty("powerhouse/document-drive", { name: "Travel" })
  ).document();

  async function report(name: string) {
    const doc = await read.newDocument("project/expense-report", { name });
    const created = await write.drives.addFile(drive.header.id, doc);
    await created.readable;
    const id = created.documentId;
    const lines = [
      { id: "hotel", description: "Stay", cents: 7450 },
      { id: "taxi", description: "Return to airport", cents: 2350 },
    ];
    await (
      await write.execute(
        id,
        "main",
        lines.map((line) => ExpenseReport.actions.addExpense(line)),
      )
    ).readable;
    await request(
      origin + "/graphql/auth",
      operator.token,
      `
      mutation Protect($id: String!, $reader: String!) {
        setDocumentProtection(documentIdOrSlug: $id, protected: true) { protected }
        grantDocumentPermission(documentIdOrSlug: $id, userAddress: $reader, permission: READ) { permission }
      }`,
      { id, reader: reviewer },
    );
    return id;
  }

  async function reserve(fileName: string) {
    const bytes = Buffer.from(
      "%PDF-1.6\n% " + fileName + " " + randomUUID() + "\n%%EOF\n",
    );
    const hash = createHash("sha256").update(bytes).digest("hex");
    const mimeType = "application/pdf";
    const response = await fetch(origin + "/attachments/reservations", {
      method: "POST",
      headers: { ...auth(operator.token), "content-type": "application/json" },
      body: JSON.stringify({
        fileName,
        mimeType,
        clientHash: hash,
        sizeBytes: bytes.length,
      }),
    });
    const body = await response.json();
    expect(response.status, JSON.stringify(body)).toBe(201);
    const receipt = { fileName, mimeType, file: body.ref };
    return {
      bytes,
      receipt,
      finish: async () => {
        const result = await fetch(
          origin + "/attachments/reservations/" + body.reservationId,
          {
            method: "PUT",
            headers: {
              ...auth(operator.token),
              "content-type": "application/octet-stream",
            },
            body: bytes,
          },
        );
        expect(result.status, await result.text()).toBe(200);
      },
      download: (documentId: string, token = user.token) =>
        fetch(
          origin +
            "/attachments/" +
            hash +
            "?documentId=" +
            encodeURIComponent(documentId),
          { headers: auth(token) },
        ),
    };
  }
  return { report, reserve, read, write, user, other, origin, auth };
}
