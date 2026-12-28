import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { parseAttachmentStorageConfig } from "@powerhousedao/reactor-attachments";
import {
  createAttachmentClient,
  createRemoteAttachmentService,
} from "@powerhousedao/reactor-attachments/client";
import { expect, it } from "vitest";
import { attachmentEnv } from "../deploy/receipts.js";
import { receiptBucket } from "./bucket.js";
import { localSession } from "./grader-kit/host-fixture-client.js";
import { createDocument, readDocument } from "./grader-kit/graphql.js";
import { checkProjectHost } from "./grader-kit/host-check.js";
import {
  freePort,
  responds,
  runHost,
  temporaryDir,
} from "./grader-kit/host-fixture-process.js";

it("stores one private receipt, serves it on B and on a restarted A, and enforces report ownership", async () => {
  const bucket = await receiptBucket();
  const stores = temporaryDir();
  const identity = temporaryDir();
  const bytes = Buffer.from(
    "%PDF-1.7\nTravel claim " + randomUUID() + "\n%%EOF",
  );
  const file = new File([bytes], "taxi.pdf", { type: "application/pdf" });
  const env = {
    ...attachmentEnv(bucket.config),
    PH_REACTOR_DATABASE_URL: join(stores, "history"),
    DATABASE_URL: join(stores, "reports"),
  };
  let owner = "";
  let unrelated = "";
  try {
    const storage = parseAttachmentStorageConfig(env);
    if (storage.kind === "s3") {
      expect(storage.s3.secretAccessKey).toBe(bucket.config.secretAccessKey);
    }
    expect(
      (await checkProjectHost("switchboard", { env, verb: "dev" })).issues,
    ).toEqual([]);
    for (const site of ["A", "B", "A restarted"]) {
      const port = await freePort();
      const origin = `http://localhost:${port}`;
      const host = runHost(
        ["switchboard", "dev", "--port", String(port), "--strictPort"],
        { env },
      );
      try {
        await host.until(
          "expense server " + site,
          () => responds(origin + "/ready"),
          site === "A" ? 210_000 : 130_000,
        );
        const endpoint = origin + "/graphql";
        const session = await localSession(origin, identity);
        const client = createAttachmentClient(
          createRemoteAttachmentService({
            remoteUrl: origin,
            jwtHandler: () => session.bearer(),
          }),
        );
        const receipt = await client.preprocess(file);
        const { ref, hash } = receipt;
        const key = `/${bucket.config.bucket}/${bucket.config.prefix}/${hash.slice(0, 2)}/${hash.slice(2, 4)}/${hash}`;
        if (site === "A") {
          const report = { drive: "expenses", type: "expenses/report" };
          owner = (
            await createDocument(endpoint, {
              ...report,
              name: "Travel",
              actions: [{ type: "ATTACH_RECEIPT", input: { file: ref } }],
            })
          ).id;
          unrelated = (
            await createDocument(endpoint, { ...report, name: "Meals" })
          ).id;
          await client.upload({ preprocessed: receipt });
          expect(bucket.objects.get(key)).toEqual(bytes);
          continue;
        }
        expect(
          (await readDocument(endpoint, owner)).state.global.receipts,
        ).toEqual([ref]);
        expect((await readDocument(endpoint, unrelated)).name).toBe("Meals");
        const result = await client.downloadBlob({ documentId: owner, ref });
        expect(Buffer.from(await result.blob.arrayBuffer())).toEqual(bytes);
        expect(bucket.downloads.at(-1)).toBe(key);
        const target = origin + "/attachments/" + hash + "/download-target";
        const headers = { Authorization: `Bearer ${await session.bearer()}` };
        expect(
          (await fetch(target + "?documentId=" + unrelated, { headers }))
            .status,
        ).toBe(404);
        expect((await fetch(target, { headers })).ok).toBe(false);
      } finally {
        await host.stop();
      }
    }
    expect(bucket.downloads).toHaveLength(2);
  } finally {
    bucket.stop();
  }
}, 525_000);
