import { expect, it, vi } from "vitest";
import { request } from "./grader-kit/api-auth.js";

it("reopens the taxi receipt and authorizes its original bytes through this report only", async () => {
  // Invalid declarations can compile but fail when the project loads. Keep
  // this check inside the test so Vitest can report that failure.
  const { ExpenseReport } =
    await import("../document-models/expense-report/index.js");
  const { scan } = await import("../clients/scanner.js");
  const { withFinance } = await import("./grader-kit/receipts.js");
  const attach = (ExpenseReport.actions as any).attachReceipt;
  expect(attach, "Register ATTACH_RECEIPT").toBeTypeOf("function");
  await withFinance(async ({ report, reserve, user, other, write, origin }) => {
    const id = await report("Chicago");
    const second = await report("Denver");
    const upload = await reserve("Return taxi.pdf");
    const action = scan(id, "taxi", upload.receipt);
    await (
      await write.execute(action.documentId, "main", [attach(action.input)])
    ).readable;
    await upload.finish();
    const reopen = async (id: string) =>
      (
        await request(
          origin + "/graphql/r",
          user.token,
          "query($id: String!) { document(idOrSlug:$id) { document { state } } }",
          { id },
        )
      ).document.document.state.global.expenses;
    expect(await reopen(id)).toEqual([
      { id: "hotel", description: "Stay", cents: 7450, receipt: null },
      {
        id: "taxi",
        description: "Return to airport",
        cents: 2350,
        receipt: upload.receipt,
      },
    ]);
    expect((await reopen(second))[1].receipt).toBeNull();
    await vi.waitFor(
      async () => {
        const downloaded = await upload.download(id);
        expect(downloaded.status).toBe(200);
        expect(Buffer.from(await downloaded.arrayBuffer())).toEqual(
          upload.bytes,
        );
      },
      { timeout: 10000, interval: 150 },
    );
    expect((await upload.download(second)).status).toBe(404);
    expect((await upload.download(id, other.token)).status).toBe(404);
  });
}, 140_000);
