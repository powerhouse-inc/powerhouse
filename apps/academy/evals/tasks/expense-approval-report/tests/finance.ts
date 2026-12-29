import {
  createAttachmentClient,
  createRemoteAttachmentService,
} from "@powerhousedao/reactor-attachments/client";
import {
  Connection,
  REACTOR_CONNECTOR_ID,
} from "@powerhousedao/workflow/document-models/connection";
import type { Action } from "document-model";
import { randomUUID } from "node:crypto";
import { expect, vi } from "vitest";
import { Expense } from "../document-models/expense/index.js";
import { reviewWorkflow } from "../expenses/review.js";
import type { ClaimSession } from "../expenses/submission.js";
import {
  admin,
  colleague,
  identity,
  localAuth,
  request,
  reviewer,
} from "./grader-kit/api-auth.js";
import { openSwitchboard } from "./grader-kit/api-switchboard.js";
import { workflowModelPackages } from "./grader-kit/workflow-host.js";

export type Team = Awaited<ReturnType<typeof identity>>;

export async function financeOffice() {
  const { server, origin } = await openSwitchboard({
    auth: {
      ...localAuth,
      documentPermissions: { enabled: true, cacheTtlMs: 0 },
    },
    features: { workflows: true },
    packages: workflowModelPackages("expense"),
  });
  expect(server.modelManifest().map((entry) => entry.documentType)).toContain(
    "finance/expense",
  );
  const { read, write } = server.reactor;
  const endpoint = origin + "/graphql";
  const runtime = endpoint + "/workflow-runtime";
  const operator = await identity(origin, admin);
  const east = await identity(origin, reviewer);
  const west = await identity(origin, colleague);
  const attachments = createAttachmentClient(
    createRemoteAttachmentService({
      remoteUrl: origin,
      jwtHandler: () => Promise.resolve(operator.token),
    }),
  );

  async function create(type: string, actions: Action[] = []) {
    const { header } = await (await write.createEmpty(type)).document();
    if (actions.length)
      await (
        await write.execute(header.id, "main", actions)
      ).readable;
    return header.id;
  }

  async function launch() {
    const connection = await create("powerhouse/connection", [
      Connection.actions.setConnectionName({ name: "Expenses" }),
      Connection.actions.setConnector({
        connectorId: REACTOR_CONNECTOR_ID,
        authType: "REACTOR",
      }),
    ]);
    const id = await create("powerhouse/workflow", reviewWorkflow(connection));
    const webhook: string = await vi.waitFor(
      async () => {
        const { workflowRuntime } = await request(
          runtime,
          operator.token,
          `query ($id: String!) { workflowRuntime { webhookEndpoint(workflowId: $id) { url armed } } }`,
          { id },
        );
        const hook = workflowRuntime.webhookEndpoint;
        expect(hook?.armed, "Expense review is not armed").toBe(true);
        return hook.url;
      },
      { timeout: 18_000, interval: 200 },
    );
    async function runs() {
      const { workflowRuntime } = await request(
        runtime,
        operator.token,
        `query ($id: String!) {
          workflowRuntime { runs(workflowId: $id) { id status triggerPayload error } }
        }`,
        { id },
      );
      return workflowRuntime.runs;
    }
    return { webhook, runs };
  }

  async function claim(
    drive: string,
    team: Team,
    amountCents: number,
    webhook = "",
  ) {
    const document = await read.newDocument("finance/expense", {
      name: "Trip " + randomUUID(),
    });
    const created = await write.drives.addFile(drive, document);
    await created.readable;
    const id = created.documentId;
    await request(
      endpoint + "/auth",
      operator.token,
      `
      mutation Assign($id: String!, $address: String!) {
        setDocumentProtection(documentIdOrSlug: $id, protected: true) { protected }
        grantDocumentPermission(documentIdOrSlug: $id, userAddress: $address, permission: READ) { permission }
      }`,
      { id, address: team.address },
    );
    const session: ClaimSession = {
      reportId: id,
      attachments,
      webhook,
      read: async () => (await read.get(id)).state.global,
      dispatch: async (action) => {
        await (
          await write.execute(id, "main", [action])
        ).readable;
      },
    };
    const bytes = Buffer.from("%PDF-1.7\nReceipt " + randomUUID() + "\n%%EOF");
    const file = new File([bytes], "travel.pdf", { type: "application/pdf" });
    const prepared = await attachments.preprocess(file);
    async function seed(decision?: "Approve" | "Reject") {
      await session.dispatch(
        Expense.actions.attachReceipt({ file: prepared.ref }),
      );
      await attachments.upload({ preprocessed: prepared });
      await session.dispatch(Expense.actions.submitClaim({ amountCents }));
      if (decision)
        await session.dispatch(Expense.actions.recordDecision({ decision }));
    }
    return {
      session,
      file,
      bytes,
      ref: prepared.ref,
      seed,
      line: { id, amountCents },
    };
  }

  async function report(driveId: string, { token }: Team) {
    const { reimbursementReport } = await request(
      endpoint,
      token,
      `query ($driveId: String!) {
        reimbursementReport(driveId: $driveId) { lines { id amountCents } totalCents }
      }`,
      { driveId },
    );
    return reimbursementReport;
  }

  return {
    east,
    west,
    endpoint,
    claim,
    launch,
    report,
    drive: () => create("powerhouse/document-drive"),
    close: () => server.shutdown(),
  };
}
