import { ReactorBuilder, ReactorClientBuilder } from "@powerhousedao/reactor";
import {
  defineDocumentModel,
  markModelIndexSelector,
  materialize,
  ph,
  sealIndexSelectorProgram,
} from "document-model";
import { expect, it, vi } from "vitest";
import { createP256Signer } from "./utils/p256-signer.js";

it("projects an installed selector in a Chromium module worker across the first live write", async () => {
  const program = sealIndexSelectorProgram({
    id: ["test/browser-review", 1, "byRisk", "select"],
    revision: 1,
    toolchain: "test",
    body: [
      "array",
      [
        [
          "if",
          [
            "binary",
            ">",
            ["get", ["slot", 0], ["literal", "score"]],
            ["literal", 80],
          ],
          [
            "if",
            [
              "binary",
              ">",
              ["get", ["slot", 0], ["literal", "score"]],
              ["literal", 90],
            ],
            ["literal", "ESCALATE"],
            ["literal", "HIGHER"],
          ],
          ["literal", "LOW"],
        ],
      ],
    ],
  });
  const select = vi.fn(
    ({
      score,
    }: {
      score: number;
    }): readonly ["ESCALATE" | "HIGHER" | "LOW"] => [
      score > 80 ? (score > 90 ? "ESCALATE" : "HIGHER") : "LOW",
    ],
  );
  const review = defineDocumentModel({
    name: "Review",
    id: program.id[0],
    description: "",
    extension: "review",
    version: 1,
    author: { name: "Test" },
    scopes: {
      global: {
        schema: ph.object("ReviewState", {
          fields: { score: ph.Int({ required: true }) },
        }),
        initialValue: { score: 80 },
      },
    },
  });
  const scores = review.module("scores", {
    operations: ({ global }) => ({
      setScore: global({
        input: { score: ph.Int({ required: true }) },
        reduce(state, { score }) {
          state.score = score;
        },
      }),
    }),
  });
  const Review = materialize(
    review.version({
      modules: [scores],
      indexes: ({ doc, index }) => ({
        byRisk: index.compute({
          revision: 1,
          key: [ph.enum("Risk", { values: ["ESCALATE", "HIGHER", "LOW"] })],
          inputs: { score: doc.state.global.score },
          select: markModelIndexSelector(select, program.programDigest),
        }),
      }),
    }),
  );
  const reactor = new ReactorBuilder()
    .withDocumentModelSources([Review])
    .withIndexPolicy({
      tenant: "browser",
      revision: "1",
      selectors: { outputBytes: 10 },
    })
    .withModelIndexes({
      packageName: "review",
      indexSelectorPrograms: [program],
    });
  const module = await new ReactorClientBuilder()
    .withReactorBuilder(reactor)
    .withSigner(await createP256Signer())
    .buildModule();
  try {
    const { read, write } = module;
    const handle = Review.indexes.byRisk;
    await vi.waitFor(() => read.queryIndex(handle), {
      timeout: 10_000,
    });
    const support = await read.explainIndex(handle, {});
    expect(support.modes.isolatedSelectors).toBe(true);
    const created = await write.create(Review.utils.createDocument());
    const initial = await read.queryIndex(handle, {
      consistencyToken: (await created.written).token,
    });
    expect(initial.results.map((row) => row.key)).toEqual([["LOW"]]);
    const changed = await write.execute(created.documentId, "main", [
      Review.actions.setScore({ score: 81 }),
    ]);
    const page = await read.queryIndex(handle, {
      consistencyToken: (await changed.written).token,
    });
    expect(page.results.map((row) => row.key)).toEqual([["HIGHER"]]);
    const tooLarge = await write.execute(created.documentId, "main", [
      Review.actions.setScore({ score: 91 }),
    ]);
    await expect(
      read.queryIndex(handle, {
        consistencyToken: (await tooLarge.written).token,
      }),
    ).rejects.toMatchObject({ code: "INDEX_INCOMPLETE" });
    const rejected = await read.queryIndex(handle);
    expect(rejected.results).toEqual([]);
    expect(rejected.partial).toBe(true);
    await vi.waitFor(
      async () => {
        expect(
          (
            await read.explainIndex(
              handle,
              {},
              { documentId: created.documentId },
            )
          ).failure,
        ).toMatchObject({
          code: "PH-DM-INDEX-LIMIT",
        });
      },
      { timeout: 5_000 },
    );
    const repaired = await write.execute(created.documentId, "main", [
      Review.actions.setScore({ score: 79 }),
    ]);
    const recovered = await read.queryIndex(handle, {
      consistencyToken: (await repaired.written).token,
    });
    expect(recovered.partial).toBe(false);
    expect(recovered.results.map((row) => row.key)).toEqual([["LOW"]]);
    expect(select).not.toHaveBeenCalled();
  } finally {
    await module.reactorModule?.shutdown();
  }
});
