import { expect, it, vi } from "vitest";
import { Proposal } from "../document-models/proposal/index.js";
import {
  admin,
  assignRead,
  colleague,
  identity,
  localAuth,
  reviewer,
} from "./grader-kit/api-auth.js";
import { openSwitchboard } from "./grader-kit/api-switchboard.js";

it("checks each caller before loading a proposal by ID or slug", async () => {
  const { server, origin } = await openSwitchboard({
    auth: {
      ...localAuth,
      documentPermissions: { enabled: true, cacheTtlMs: 0 },
    },
  });
  const { read, write } = server.reactor;
  try {
    const operator = await identity(origin, admin);
    const first = await identity(origin, reviewer);
    const second = await identity(origin, colleague);

    async function submit(
      slug: string,
      title: string,
      summary: string,
      reader: string,
    ) {
      const proposal = await read.newDocument("project/proposal", {
        name: title,
      });
      proposal.header.slug = slug;
      const id = proposal.header.id;
      await (
        await write.create(proposal)
      ).readable;
      const action = Proposal.actions.submitProposal({ title, summary });
      await (
        await write.execute(id, "main", [action])
      ).readable;
      await assignRead(origin, operator.token, id, reader);
      expect(await read.resolveIdOrSlug(slug)).toBe(id);
      return { id, slug, title, summary, reader };
    }

    const proposals = [
      await submit(
        "north-hill",
        "North Hill",
        "Budget for fieldwork",
        reviewer,
      ),
      await submit(
        "coast",
        "Coastal lab",
        "Unpublished survey results",
        colleague,
      ),
    ];
    const reads = [
      vi.spyOn(read, "get"),
      vi.spyOn(read, "getMany"),
      vi.spyOn(read, "find"),
      vi.spyOn(read, "getOperations"),
    ];
    for (const { id, slug, title, summary, reader } of proposals) {
      for (const key of [id, slug]) {
        for (const { address, token } of [first, second, operator]) {
          for (const spy of reads) spy.mockClear();
          const response = await fetch(origin + "/graphql", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              query:
                "query Detail($key: String!) { proposal(idOrSlug: $key) { id title summary } }",
              variables: { key },
            }),
          });
          const result = await response.json();
          if (address === admin || address === reader) {
            expect(result.errors).toBeUndefined();
            expect(result.data.proposal).toEqual({ id, title, summary });
            continue;
          }
          expect(result.errors?.[0]?.extensions.code).toBe("FORBIDDEN");
          expect(result.data?.proposal ?? null).toBeNull();
          expect(JSON.stringify(result)).not.toContain(title);
          expect(JSON.stringify(result)).not.toContain(summary);
          for (const spy of reads) {
            const content = spy.mock.calls.filter(
              ([, view]) =>
                !view?.scopes?.length || view.scopes.includes("global"),
            );
            expect(content, "private content fetched before denial").toEqual(
              [],
            );
          }
        }
      }
    }
  } finally {
    vi.restoreAllMocks();
    await server.shutdown();
  }
}, 240_000);
