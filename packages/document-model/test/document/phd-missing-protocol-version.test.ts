import type {
  PHBaseState,
  Reducer,
} from "@powerhousedao/shared/document-model";
import {
  baseLoadFromInputVersioned,
  baseLoadHeaderFromInput,
  createMinimalZip,
} from "@powerhousedao/shared/document-model";
import { Sample } from "../sample-model.js";
import { describe, expect, it } from "vitest";

const reducer = Sample.reducer as unknown as Reducer<PHBaseState>;

describe("phd without base-reducer protocol version", () => {
  it("imports a createMinimalZip backup as base-reducer 1", async () => {
    const zip = await createMinimalZip({
      documentId: "doc-1",
      documentType: Sample.documentModel.global.id,
      branch: "main",
      name: "Minimal",
      state: Sample.utils.createState(),
    });

    const header = await baseLoadHeaderFromInput(zip);
    const doc = await baseLoadFromInputVersioned(zip, {
      reducers: { 1: reducer },
    });

    expect(header.protocolVersions?.["base-reducer"]).toBe(1);
    expect(doc.header.protocolVersions?.["base-reducer"]).toBe(1);
  });
});
