import { IndexQueryError } from "document-model";
import { sql, type Transaction } from "kysely";
import type { Database } from "../../core/types.js";
import type { CandidateIdentity } from "./schema.js";
import type {
  PreparedCandidates,
  PreparedMember,
  PreparedProbe,
} from "./prepare.js";

const pageSize = 256;

async function replaceMembers(
  trx: Transaction<Database>,
  targets: readonly PreparedMember[],
  watches: readonly PreparedMember[],
) {
  for (let offset = 0; offset < targets.length; offset += pageSize) {
    await trx
      .insertInto("IndexCandidateTarget")
      .values(targets.slice(offset, offset + pageSize))
      .execute();
  }
  for (let offset = 0; offset < watches.length; offset += pageSize) {
    const batch = watches.slice(offset, offset + pageSize);
    const ids = [...new Set(batch.map((item) => item.probe))];
    const links = await trx
      .selectFrom("IndexCandidateProbe as p")
      .select(["p.id", "p.revision"])
      .select((eb) =>
        eb
          .exists(
            eb
              .selectFrom("IndexCandidateTarget as t")
              .select("t.probe")
              .whereRef("p.id", "=", "t.probe"),
          )
          .as("positive"),
      )
      .where("p.id", "in", ids)
      .where("p.purging", "=", false)
      .execute();
    const state = new Map(links.map((link) => [link.id, link]));
    await trx
      .insertInto("IndexCandidateWatch")
      .values(
        batch.map((item) => {
          const link = state.get(item.probe);
          if (!link) throw new IndexQueryError("INDEX_UNAVAILABLE");
          return {
            ...item,
            observed: link.revision,
            positive: Boolean(link.positive),
          };
        }),
      )
      .execute();
  }
}

export async function publishIndexCandidates(
  trx: Transaction<Database>,
  generation: string,
  prepared: PreparedCandidates,
  accepted: readonly CandidateIdentity[],
  purged: ReadonlySet<string>,
): Promise<void> {
  if (!prepared.inputs.size) return;
  const inputs = accepted.filter((input) => !purged.has(input.documentId));
  if (!inputs.length) return;
  const ids = inputs.map((input) => input.id);
  const changed = new Set<string>();
  const probes = new Map<string, PreparedProbe>();
  const replace: string[] = [];
  const targets: PreparedMember[] = [];
  const watches: PreparedMember[] = [];
  const fences: {
    input: string;
    generation: string;
    branch: string;
    revision: string;
  }[] = [];
  for (const input of inputs) {
    const preparedInput = prepared.inputs.get(input.id);
    if (
      input.generation !== generation ||
      preparedInput?.revision !== input.revision
    )
      throw new IndexQueryError("INDEX_UNAVAILABLE");
    if (preparedInput.uncertain)
      fences.push({
        input: input.id,
        generation,
        branch: input.branch,
        revision: input.revision,
      });
    else replace.push(input.id);
    for (const probe of preparedInput.probes) {
      if (probe.targetId !== null && purged.has(probe.targetId)) continue;
      probes.set(probe.id, probe);
      if (preparedInput.changed.has(probe.id)) changed.add(probe.id);
    }
    for (const target of preparedInput.targets)
      if (probes.has(target.probe)) targets.push(target);
    for (const watch of preparedInput.watches)
      if (probes.has(watch.probe)) watches.push(watch);
  }
  const ordinary = inputs.filter(
    (input) => !input.kind || input.kind === "model",
  );
  for (let offset = 0; offset < ordinary.length; offset += pageSize) {
    await trx
      .insertInto("IndexCandidateInput")
      .values(
        ordinary
          .slice(offset, offset + pageSize)
          .map(({ id, documentId, revision, branch, alias, queuedAt }) => ({
            id,
            source: id,
            documentId,
            revision,
            branch,
            alias,
            generation,
            queuedAt,
            kind: "model" as const,
            pending: false,
          })),
      )
      .onConflict((oc) =>
        oc.column("id").doUpdateSet((eb) => ({
          revision: eb.ref("excluded.revision"),
          queuedAt: eb.ref("excluded.queuedAt"),
        })),
      )
      .execute();
  }
  const old = await trx
    .selectFrom("IndexCandidateTarget")
    .select("probe")
    .distinct()
    .where("input", "in", ids)
    .execute();
  for (const row of old) changed.add(row.probe);
  const previous = await trx
    .selectFrom("IndexCandidateWatch")
    .select("probe")
    .distinct()
    .where("input", "in", ids)
    .execute();
  const ordered = [...probes.keys()].sort();
  for (let offset = 0; offset < ordered.length; offset += pageSize) {
    await trx
      .insertInto("IndexCandidateProbe")
      .values(
        ordered.slice(offset, offset + pageSize).map((id) => probes.get(id)!),
      )
      .onConflict((oc) => oc.column("id").doNothing())
      .execute();
  }
  const affected = new Set([
    ...ordered,
    ...changed,
    ...previous.map((row) => row.probe),
  ]);
  if (affected.size) {
    await trx
      .selectFrom("IndexCandidateProbe")
      .select("id")
      .where(sql<boolean>`id = any(${[...affected]}::text[])`)
      .where("generation", "=", generation)
      .orderBy("id")
      .forUpdate()
      .execute();
  }
  await trx
    .deleteFrom("IndexCandidateTarget")
    .where("input", "in", ids)
    .execute();
  await trx
    .deleteFrom("IndexCandidateFence")
    .where("input", "in", ids)
    .execute();
  if (replace.length)
    await trx
      .deleteFrom("IndexCandidateWatch")
      .where("input", "in", replace)
      .execute();
  if (fences.length)
    await trx.insertInto("IndexCandidateFence").values(fences).execute();
  if (changed.size) {
    const earliest = new Date(
      Math.min(...inputs.map((input) => new Date(input.queuedAt).getTime())),
    );
    await trx
      .updateTable("IndexCandidateProbe")
      .set({
        revision: sql<string>`revision+1`,
        changedAt: earliest,
      })
      .where("generation", "=", generation)
      .where("purging", "=", false)
      .where(sql<boolean>`id = any(${[...changed]}::text[])`)
      .execute();
  }
  await replaceMembers(trx, targets, watches);
  const retained = new Set(
    [...watches, ...targets].map((member) => member.probe),
  );
  const released = [...affected].filter((id) => !retained.has(id));
  if (released.length) {
    await trx
      .deleteFrom("IndexCandidateProbe")
      .where(sql<boolean>`id = any(${released}::text[])`)
      .where("generation", "=", generation)
      .where("purging", "=", false)
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom("IndexCandidateWatch")
              .select("probe")
              .whereRef("probe", "=", "IndexCandidateProbe.id"),
          ),
        ),
      )
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom("IndexCandidateTarget")
              .select("probe")
              .whereRef("probe", "=", "IndexCandidateProbe.id"),
          ),
        ),
      )
      .execute();
  }
}
