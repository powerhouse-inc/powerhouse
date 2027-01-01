import { encodeIndexText, embeddedIndexQuery } from "./embeddings.js";
import {
  canonicalIndexJson,
  indexDigest,
  indexFailure,
  IndexQueryError,
  type IndexDependency,
  type IndexHandle,
} from "document-model";
import type { ConsistencyToken } from "../shared/types.js";
import {
  indexEvidenceBytes,
  watchRetention,
  type RetentionChange,
} from "./cursors.js";
import { indexRetentionBytes } from "./cursor-store.js";
import type { IndexProbeTarget } from "./probe.js";
import { confirmProbe } from "./authority.js";
import { IndexReaderIdentity } from "./access.js";
import { trustedIndexContext } from "./client.js";
import {
  contributionRows,
  checkRelease,
  providerRequestGuard,
  visibleInputs,
  type AuthorizationEvidence,
  type IndexPartitionInput,
} from "./execution.js";
import {
  captureIndexProof,
  captureRead,
  prepare,
  settle,
  withReadDeadline,
} from "./request.js";
import type { IModelIndexClient, IndexQueryOptions } from "./types.js";

export type { IndexPartitionInput } from "./execution.js";

export interface IndexPartitionRead {
  /** Derived requests in vector text slot order, for in-host scoring only. */
  readonly embeddings?: readonly (readonly number[])[];
  /** Visible bytes held by the adapter in addition to the returned inputs. Required for pinned cuts. */
  readonly retainedBytes?: number;
  /** Total adapter bytes, including negative witnesses. Used only for infrastructure limits. */
  readonly internalBytes?: number;
  /** Authorized witnesses outside the returned inputs that still need purge notifications. */
  readonly retainedDocuments?: readonly string[];
  /** Private purge dependencies. The adapter charges their storage to internalBytes only. */
  readonly retainedAuthority?: readonly string[];
  readonly inputs: readonly IndexPartitionInput[];
  /** Confirm the observed input after route admission, without calling user policy again. */
  confirmProbe?(signal: AbortSignal): Promise<boolean>;
  revalidate(
    mode: "live" | "snapshot",
    proofs: readonly ConsistencyToken[],
    signal: AbortSignal,
  ): Promise<boolean>;
}
export interface IndexPartition {
  readonly generation: string;
  readonly tenant: string;
  /** Capabilities can change independently of the generation, e.g. on encoder withdrawal. */
  catalogCurrent?(): boolean;
  read(
    proofs: readonly ConsistencyToken[],
    owns: (documentId: string, dependency: IndexDependency) => boolean,
    intent?: "read" | "explain",
    probe?: IndexProbeTarget,
    /** Check before sending any request to a provider on behalf of the router. */
    transferCurrent?: () => boolean,
  ): Promise<IndexPartitionRead>;
  watch(notify: () => void): () => void;
  watchRetention?(notify: (event: RetentionChange) => void): () => void;
}

function captureProofs(
  values: readonly ConsistencyToken[],
): readonly ConsistencyToken[] {
  try {
    const copy: unknown = JSON.parse(canonicalIndexJson(values));
    if (Array.isArray(copy)) return copy.map(captureIndexProof);
  } catch {
    throw new IndexQueryError("INDEX_INVALID_QUERY");
  }
  throw new IndexQueryError("INDEX_INVALID_QUERY");
}

function partitionDigest(inputs: readonly IndexPartitionInput[]) {
  return indexDigest(
    inputs
      .map(({ required, ...input }) =>
        canonicalIndexJson(
          input.failure && required ? { ...input, required } : input,
        ),
      )
      .sort(),
  );
}

function ownershipChecks(inputs: readonly IndexPartitionInput[]) {
  const checks = new Map<IndexDependency, Set<string>>();
  for (const { dependency, documentId } of inputs) {
    const ids = checks.get(dependency) ?? new Set<string>();
    ids.add(documentId);
    checks.set(dependency, ids);
  }
  return checks;
}

function retainedDocuments(
  inputs: readonly IndexPartitionInput[],
  evidence: AuthorizationEvidence,
  drives: readonly string[],
) {
  const documents = new Set(drives);
  if (!evidence.cut) return [...documents];
  const returned = new Set(inputs.map((input) => input.documentId));
  for (const { allowed, documentId } of evidence.witnesses)
    if (allowed && !returned.has(documentId)) documents.add(documentId);
  return [...documents];
}

export async function openIndexPartition<H extends IndexHandle>(
  client: IModelIndexClient,
  handle: H,
  options: IndexQueryOptions<NoInfer<H>>,
): Promise<IndexPartition> {
  const context = trustedIndexContext(client);
  const captured = captureRead(options);
  const catalogVersion = context.store.catalogVersion;
  const ref = { ...handle };
  return withReadDeadline(context, captured, async (signal) => {
    const { plan, query, subject } = await prepare(
      context,
      ref,
      captured,
      signal,
    );
    if (!captured || captured.token || query.cursor)
      throw new IndexQueryError("INDEX_INVALID_QUERY");
    const { store } = context;
    const { generation } = await store.serving(plan, signal);
    const binding = new IndexReaderIdentity(context, subject).key(plan);
    const readOptions = { options: captured.options };
    async function current(signal: AbortSignal) {
      store.retention.requireOpen();
      const visibility = await prepare(
        context,
        plan.handle,
        readOptions,
        signal,
      );
      if (
        new IndexReaderIdentity(context, visibility.subject).key(
          visibility.plan,
        ) !== binding ||
        (await store.serving(visibility.plan, signal)).generation !== generation
      ) {
        throw new IndexQueryError("INDEX_CURSOR_STALE");
      }
      return visibility;
    }
    return {
      generation,
      tenant: store.policy.tenant,
      catalogCurrent: () =>
        store.sessionCurrent(subject) &&
        catalogVersion === store.catalogVersion,
      watch: (notify) => store.watch(notify),
      watchRetention: (notify) => watchRetention(store, plan.binding, notify),
      read(proofs, owns, intent = "read", probe, transferCurrent) {
        const tokens = captureProofs(proofs);
        const target =
          intent === "explain" && probe
            ? { documentId: probe.documentId, alias: probe.alias }
            : undefined;
        return withReadDeadline(context, captured, async (signal) => {
          for (;;) {
            const admitted = await current(signal);
            const { required } = await settle(admitted, tokens);
            const visibility = tokens.length ? await current(signal) : admitted;
            const { inputs, unavailable, ...evidence } = await visibleInputs(
              visibility,
              generation,
              { required, owns, probe: target },
            );
            const embeddings =
              intent === "read" && visibility.query.search
                ? await encodeIndexText(visibility)
                : [];
            let error: IndexQueryError | undefined;
            if (unavailable) error = new IndexQueryError("INDEX_UNAVAILABLE");
            else if (
              intent === "read" &&
              visibility.query.search?.externalProcessing !== undefined &&
              !inputs.some((input) => input.failure)
            ) {
              if (!store.providers)
                throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
              const rows = contributionRows(
                visibility.plan.handle.dependencies,
              );
              for (const input of inputs)
                if (input.contribution)
                  rows[input.dependency.alias].push(input.contribution);
              error = await store.providers
                .evaluate(
                  visibility.plan,
                  generation,
                  rows,
                  embeddedIndexQuery(
                    visibility.plan.handle,
                    visibility.query,
                    embeddings,
                    visibility.plan.limits,
                  ),
                  signal,
                  providerRequestGuard(visibility, evidence, transferCurrent),
                )
                .then(
                  (result) =>
                    result.partial
                      ? new IndexQueryError("INDEX_INCOMPLETE")
                      : undefined,
                  indexFailure,
                );
            }
            await store.retention.reserve(signal);
            const revision = store.retention.revision;
            if (
              !(await checkRelease(visibility, evidence)) ||
              revision !== store.retention.revision
            ) {
              if (target) continue;
              throw new IndexQueryError("INDEX_UNAVAILABLE");
            }
            if (error) throw error;
            const digest = partitionDigest(inputs);
            const owners = evidence.cut ? ownershipChecks(inputs) : undefined;
            const retainedAuthority = evidence.inheritance
              ? [...evidence.inheritance.documents]
              : undefined;
            const usage = indexEvidenceBytes(evidence, [
              readOptions,
              ...(embeddings.length ? [embeddings] : []),
              digest,
              owners,
            ]);
            return {
              ...(embeddings.length && { embeddings }),
              inputs: structuredClone(inputs),
              ...(target && {
                confirmProbe: (check: AbortSignal) =>
                  confirmProbe(visibility, evidence, check),
              }),
              retainedDocuments: retainedDocuments(
                inputs,
                evidence,
                visibility.driveIds(),
              ),
              retainedAuthority,
              retainedBytes: usage.retainedBytes,
              internalBytes:
                usage.internalBytes +
                (retainedAuthority
                  ? indexRetentionBytes(retainedAuthority)
                  : 0),
              revalidate(mode, proofs, signal) {
                const next = captureProofs(proofs);
                return withReadDeadline(
                  context,
                  { ...readOptions, signal },
                  async (check) => {
                    const access = await current(check);
                    if (mode === "snapshot" && !evidence.cut) return false;
                    const { required: affected, excluded } = await settle(
                      access,
                      next,
                      mode === "snapshot" ? evidence.cut : undefined,
                    );
                    await store.retention.reserve(check);
                    const stamp = store.retention.revision;
                    if (
                      !(await checkRelease(access, evidence, excluded)) ||
                      stamp !== store.retention.revision
                    )
                      return false;
                    if (mode === "snapshot") {
                      if (!owners) return false;
                      for (const [dependency, ids] of owners)
                        for (const id of ids)
                          if (!owns(id, dependency)) return false;
                      return true;
                    }
                    const fresh = await current(check);
                    const result = await visibleInputs(fresh, generation, {
                      required: affected,
                      owns,
                      probe: target,
                    });
                    return (
                      !result.unavailable &&
                      digest === partitionDigest(result.inputs) &&
                      (await checkRelease(fresh, result)) &&
                      stamp === store.retention.revision
                    );
                  },
                );
              },
            };
          }
        });
      },
    };
  });
}
