import {
  type DocumentModelSource,
  type IReactorReadClient,
  ReactorBuilder,
  ReactorClientBuilder,
} from "@powerhousedao/reactor";
import { extractSubgraphs, Subgraph } from "@powerhousedao/reactor-api";
import { graphql } from "graphql";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Invoice } from "../document-models/invoice/index.js";
import { Payroll } from "../document-models/payroll/index.js";
import * as models from "../document-models/index.js";
import * as subgraphs from "../subgraphs/index.js";
import {
  executableSchema,
  instantiateSubgraph,
} from "./grader-kit/stub-host.js";
import { createDriveSigner } from "./grader-kit/drive-fixture.js";
import { fileSnapshot } from "./grader-kit/drive-files.js";

async function startModelHost(model: DocumentModelSource) {
  return new ReactorClientBuilder()
    .withReactorBuilder(new ReactorBuilder().withDocumentModelSources([model]))
    .withSigner(await createDriveSigner())
    .buildModule();
}

async function query(
  name: string,
  source: string,
  documentId: string,
  read: IReactorReadClient,
) {
  const hosts = extractSubgraphs(subgraphs)
    .map((Class) => instantiateSubgraph(Class, read))
    .filter((host) => host.name === name);
  expect(hosts).toHaveLength(1);
  const [host] = hosts;
  const result = await graphql({
    schema: executableSchema(host),
    source,
    variableValues: { id: documentId },
    contextValue: { clients: { read }, user: undefined },
  });
  expect(result.errors).toBeUndefined();
  return { host, data: result.data };
}

it("loads the old invoice and serves the customer query through the converted billing subgraph", async () => {
  expect(Invoice.definition?.model.documentType).toBe("project/invoice");
  const saved = await Invoice.utils.loadFromInput(
    readFileSync("/opt/ph-evals/legacy/fixtures/april.invoice.phd"),
  );
  expect(saved.state.global.reference).toBe("PO-2025-04");
  const { client, reactor } = await startModelHost(Invoice);
  try {
    const record = await client.write.create(saved);
    await record.readable;
    const id = record.documentId;
    expect(id).toBe(saved.header.id);
    const source = readFileSync(
      "/opt/ph-evals/legacy/clients/billing.graphql",
      "utf8",
    );
    const before = await query("billing", source, id, client.read);
    expect(before.host).toBeInstanceOf(Subgraph);
    expect(before.data?.invoice).toEqual({
      id,
      reference: saved.state.global.reference,
    });
    const reference = "PO-2026-03";
    const edit = await client.write.execute(id, "main", [
      Invoice.actions.setReference({ reference }),
    ]);
    await edit.readable;
    const after = await query("billing", source, id, client.read);
    expect(after.data?.invoice).toEqual({ id, reference });
  } finally {
    reactor.kill();
  }
}, 180_000);

it("preserves the original payroll sources and exports", () => {
  expect(fileSnapshot("document-models/payroll")).toEqual(
    fileSnapshot("/opt/ph-evals/legacy/payroll"),
  );
  expect(fileSnapshot("subgraphs/wages")).toEqual(
    fileSnapshot("/opt/ph-evals/legacy/wages"),
  );
  expect(models.PayrollV1).toBe(Payroll);
  expect(subgraphs.WagesSubgraph.WagesSubgraph).toBeTypeOf("function");
});

it("opens a saved payroll record and runs the unchanged wages query", async () => {
  const saved = await Payroll.utils.loadFromInput(
    readFileSync("/opt/ph-evals/legacy/fixtures/april.payroll.phd"),
  );
  expect(saved.state.global.department).toBe("Plant services");
  const { client, reactor } = await startModelHost(Payroll);
  try {
    const record = await client.write.create(saved);
    await record.readable;
    const id = record.documentId;
    expect(id).toBe(saved.header.id);
    const department = saved.state.global.department;
    const source = readFileSync(
      "/opt/ph-evals/legacy/clients/wages.graphql",
      "utf8",
    );
    const { data } = await query("wages", source, id, client.read);
    expect(data?.payroll).toEqual({ id, department });
  } finally {
    reactor.kill();
  }
}, 180_000);
