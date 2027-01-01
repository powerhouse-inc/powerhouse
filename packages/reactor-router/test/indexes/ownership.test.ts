import {
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { indexId, normalizeIndexQuery } from "document-model";
import { describe, expect, it } from "vitest";
import {
  INDEX_INPUT_WITHDRAWN,
  IndexOwnership,
  MemoryIndexOwnershipJournal,
  type IndexOwnershipChange,
  type IndexOwnershipJournal,
  type IndexOwnershipParticipant,
  type IndexOwnershipState,
  type IndexRouteRequest,
} from "../../src/index.js";
import { label, route } from "./host.js";
import { byLabel, owners } from "./plans.js";

const key = { branch: "main", documentId: "customer:1" };
const receipt = ({ requestId }: IndexOwnershipChange) => ({
  requestId,
  cut: "revision:12",
});
const participants = {
  east: {
    apply: (change: IndexOwnershipChange) => Promise.resolve(receipt(change)),
  },
  west: {
    apply: (change: IndexOwnershipChange) => Promise.resolve(receipt(change)),
  },
};

function context(names = owners): IndexRouteRequest {
  return {
    formatVersion: 1,
    kind: byLabel.kind,
    query: normalizeIndexQuery(byLabel),
    operation: "query",
    binding: "reader",
    tenant: "billing",
    route: "typed",
    host: "reporter",
    publication: "billing-v1",
    expiresAt: Date.now() + 60_000,
    deadline: Date.now() + 10_000,
    id: indexId(byLabel),
    owners: names,
    subject: {},
    sources: byLabel.dependencies,
    planDigest: byLabel.planDigest,
  };
}

function holder(coordinator: IndexOwnership, names = owners) {
  return coordinator
    .capture(context(names))
    .ownerOf(key.documentId, key.branch, byLabel.dependencies[0]);
}

function durableJournal(directory: string): IndexOwnershipJournal {
  const file = join(directory, "ownership.json");
  const read = (): IndexOwnershipState =>
    JSON.parse(readFileSync(file, "utf8")) as IndexOwnershipState;
  return {
    read,
    commit(revision, state) {
      if (read().revision !== revision) return false;
      writeFileSync(file + ".new", JSON.stringify(state));
      renameSync(file + ".new", file);
      return true;
    },
  };
}

describe("journaled ownership", () => {
  it("revokes a retained placement on visible erasure without invalidating unrelated hidden cuts", async () => {
    const journal = new MemoryIndexOwnershipJournal("billing", owners);
    const ownership = new IndexOwnership(journal, participants);
    const { read, east, west, hidden } = route(byLabel, {
      placement: ownership,
      watch: undefined,
    });
    for (const id of ["ea", "wb", "w-hidden"]) {
      await ownership.claim(
        { branch: "main", documentId: id },
        id.startsWith("e") ? "east" : "west",
      );
    }
    east.inputs = [label("ea", "A")];
    west.inputs = [label("wb", "B"), label("w-hidden", "hidden")];
    hidden.add("w-hidden");
    const page = await read.queryIndex(byLabel, { snapshot: true, limit: 1 });
    await ownership.purge({ branch: "main", documentId: "w-hidden" });
    expect((await page.next!()).results[0].documentId).toBe("wb");
    const recovery = new IndexOwnership(journal, participants);
    await recovery.purge({ branch: "main", documentId: "wb" });
    await expect(page.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    expect(
      (await read.queryIndex(byLabel)).results.map((hit) => hit.documentId),
    ).toEqual(["ea"]);
  });

  it("persists the chosen cut and resumes every decision through old and new owner acknowledgement", async () => {
    const directory = mkdtempSync(join(tmpdir(), "index-placement-"));
    try {
      const initial = new MemoryIndexOwnershipJournal("billing", owners);
      writeFileSync(
        join(directory, "ownership.json"),
        JSON.stringify(initial.read()),
      );
      const reopen = () =>
        new IndexOwnership(durableJournal(directory), participants);
      await reopen().claim(key, "east");
      const original = reopen().capture(context());
      await expect(reopen().claim(key, "west")).rejects.toMatchObject({
        code: "INDEX_UNAVAILABLE",
      });
      const registered = await reopen().prepare(key, 1, "west");
      const decision = registered.transition!.decision;
      expect(registered.copies).toEqual(["east", "west"]);
      expect(holder(reopen())).toBe("east");
      for (const next of ["fence", "catchUp"]) {
        expect((await reopen().advance(key, decision)).transition?.step).toBe(
          next,
        );
        expect(holder(reopen())).toBe("east");
        expect(original.current()).toBe(true);
      }
      for (const next of ["depart", "arrive"]) {
        expect((await reopen().advance(key, decision)).transition?.step).toBe(
          next,
        );
        expect(original.current()).toBe(false);
        expect(() => holder(reopen())).toThrow(
          expect.objectContaining({ code: "INDEX_UNAVAILABLE" }),
        );
        await expect(reopen().abort(key, decision)).rejects.toMatchObject({
          code: "INDEX_UNAVAILABLE",
        });
      }
      expect((await reopen().advance(key, decision)).transition?.step).toBe(
        "withdraw",
      );
      expect(holder(reopen())).toBe("west");
      expect(holder(reopen(), ["east"])).toBe(INDEX_INPUT_WITHDRAWN);
      const settled = await reopen().recover(key);
      expect(settled).toEqual({
        ...key,
        owner: "west",
        epoch: 2,
        copies: ["east", "west"],
      });
      await expect(reopen().advance(key, decision)).rejects.toMatchObject({
        code: "INDEX_UNAVAILABLE",
      });
      await expect(reopen().prepare(key, 1, "east")).rejects.toMatchObject({
        code: "INDEX_UNAVAILABLE",
      });
      await reopen().prepare(key, 2, "east");
      expect(await reopen().recover(key)).toMatchObject({
        epoch: 3,
        owner: "east",
      });
      expect(holder(reopen())).toBe("east");
      await reopen().purge(key);
      expect((await reopen().recover(key)).transition).toMatchObject({
        step: "erased",
        pending: [],
      });
      await expect(reopen().claim(key, "west")).rejects.toMatchObject({
        code: "INDEX_UNAVAILABLE",
      });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("keeps the old owner for a mismatched stage, durable aborted copies and idempotent replay", async () => {
    const journal = new MemoryIndexOwnershipJournal("billing", owners);
    const steps: string[] = [];
    const requests = new Set<string>();
    let failed = false;
    const participant: IndexOwnershipParticipant = {
      apply(change) {
        if (!requests.has(change.requestId)) {
          requests.add(change.requestId);
          steps.push(change.step);
        }
        if (!failed) {
          failed = true;
          throw new Error("crash after applying stage");
        }
        return Promise.resolve({
          requestId: change.requestId,
          cut: change.step === "catchUp" ? "other" : "revision:12",
        });
      },
    };
    const controller = new IndexOwnership(journal, {
      east: participant,
      west: participant,
    });
    await controller.claim(key, "east");
    const staged = await controller.prepare(key, 1, "west");
    await expect(controller.recover(key)).rejects.toThrow("crash");
    await expect(controller.recover(key)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    expect(holder(controller)).toBe("east");
    await controller.abort(key, staged.transition!.decision);
    expect((await controller.recover(key)).copies).toEqual(["east", "west"]);
    expect(steps).toEqual(["stage", "fence", "catchUp", "discard", "resume"]);
    await controller.purge(key);
    await controller.recover(key);
    expect(steps.slice(-2)).toEqual(["erase", "erase"]);
  });

  it("fences late stage publication and retains every erasure obligation when a purge wins", async () => {
    const journal = new MemoryIndexOwnershipJournal("billing", owners);
    const started = Promise.withResolvers<IndexOwnershipChange>();
    const resume = Promise.withResolvers<void>();
    const erased: string[] = [];
    const participant: IndexOwnershipParticipant = {
      async apply(change) {
        if (change.step === "stage") {
          started.resolve(change);
          await resume.promise;
        }
        if (change.step === "erase") erased.push(change.owner);
        return receipt(change);
      },
    };
    const coordinator = new IndexOwnership(journal, {
      east: participant,
      west: participant,
    });
    await coordinator.claim(key, "east");
    await coordinator.prepare(key, 1, "west");
    const moving = coordinator.recover(key);
    const publication = await started.promise;
    expect(publication.current()).toBe(true);
    await coordinator.purge(key);
    expect(publication.current()).toBe(false);
    expect(holder(coordinator)).toBe(INDEX_INPUT_WITHDRAWN);
    await coordinator.recover(key);
    resume.resolve();
    await expect(moving).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    expect(erased).toEqual(owners);
    await expect(coordinator.prepare(key, 3, "east")).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
  });
});
