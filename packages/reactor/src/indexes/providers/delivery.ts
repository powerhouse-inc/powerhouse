import { IndexQueryError } from "document-model";
import { ProviderChannel } from "./channel.js";
import { checkSignal, unavailable, verifySnapshot } from "./contract.js";
import {
  sourceReference,
  type RecoveryCopy,
  type RegisteredCopy,
} from "./inventory.js";
import {
  receipt,
  registration,
  verifiedReceipt,
  type ProviderOutbox,
} from "./outbox.js";
import type { Rule } from "./policy.js";
import type { ProviderResource } from "./schema.js";
import type { IndexProviderProof } from "./types.js";

export interface ServingProvider {
  readonly channel: ProviderChannel;
  readonly incarnation: string;
  readonly replica: string;
}

function proof(row: IndexProviderProof): IndexProviderProof {
  return {
    resource: row.resource,
    revision: row.revision,
    checksum: row.checksum,
  };
}

export class ProviderDelivery {
  readonly serving = new Map<string, ServingProvider>();
  private readonly channels = new Map<string, ProviderChannel>();

  constructor(readonly outbox: ProviderOutbox) {
    for (const [key, target] of outbox.policy.targets) {
      this.channels.set(
        key,
        new ProviderChannel(target, outbox.policy.timeoutMs),
      );
    }
  }

  async run(reconcile: boolean, signal: AbortSignal, scope?: Rule) {
    const { origin, policy } = this.outbox;
    await policy.options.inventory.check(origin);
    if (reconcile) {
      if (!scope) await policy.sweep();
      await this.outbox.repair(scope?.approval);
    }
    const outstanding = scope
      ? [scope.destination]
      : await policy.options.inventory.unresolvedDestinations(origin);
    let complete = outstanding.every((key) => this.channels.has(key));
    for await (const row of this.outbox.rows(
      scope?.destination,
      scope?.approval,
    )) {
      checkSignal(signal);
      if (!this.channels.has(row.destination)) complete = false;
      if (
        row.status !== "deleting" &&
        !(reconcile
          ? await this.outbox.current(row, "reconcile")
          : this.outbox.authorized(row))
      ) {
        await this.outbox.retire(row);
      }
    }
    for (const [key, channel] of this.channels) {
      if (scope && scope.destination !== key) continue;
      checkSignal(signal);
      try {
        if (!(await this.sync(channel, reconcile, signal, scope?.approval)))
          complete = false;
      } catch {
        if (!signal.aborted) this.serving.delete(key);
        complete = false;
      }
    }
    if (signal.aborted) throw new IndexQueryError("INDEX_TIMEOUT");
    return complete;
  }

  async coversReplacement(
    prior: ProviderResource | undefined,
    next: ProviderResource | undefined,
    signal: AbortSignal,
  ) {
    checkSignal(signal);
    if (prior?.status === "applied") {
      if (
        !next ||
        next.status !== "applied" ||
        next.binding !== prior.binding ||
        next.destination !== prior.destination ||
        next.store !== prior.store ||
        next.incarnation !== prior.incarnation ||
        next.tenant !== prior.tenant ||
        next.checksum !== prior.checksum
      )
        return false;
    }
    if (!next || next.status !== "applied") return true;
    const provider = this.serving.get(next.destination);
    if (
      !provider ||
      next.providerIncarnation !== provider.incarnation ||
      !verifiedReceipt(next, provider.replica)
    )
      return false;
    const { origin, policy } = this.outbox;
    const expected = [registration(next)];
    if (!(await policy.options.inventory.covers(origin, expected)))
      return false;
    const snapshot = await provider.channel.inspect([next.resource], signal);
    verifySnapshot(snapshot, provider.incarnation, expected);
    if (
      snapshot.replica !== provider.replica ||
      this.serving.get(next.destination) !== provider
    )
      return false;
    const source = await this.outbox.current(next, "reconcile");
    checkSignal(signal);
    return !!source && source.permitted();
  }

  async erased(documentId: string, purgeId: string, signal: AbortSignal) {
    const { origin, policy } = this.outbox;
    const { inventory } = policy.options;
    const intent = await inventory.purge(origin, documentId);
    if (!intent?.confirmed || intent.purge !== purgeId) return false;
    const source = sourceReference(origin, documentId);
    return this.verifyDeletions({ source }, signal);
  }

  async withdrawn(approval: string, signal: AbortSignal) {
    const { origin, policy } = this.outbox;
    if ((await policy.options.inventory.revoked(origin, approval)) !== true)
      return false;
    return this.verifyDeletions({ approval }, signal);
  }

  private async verifyDeletions(
    filter: { source: string } | { approval: string },
    signal: AbortSignal,
  ) {
    const { origin, policy } = this.outbox;
    for await (const copy of policy.options.inventory.copies(origin, filter)) {
      const channel = this.channels.get(copy.destination);
      if (!channel || copy.checksum !== null || !copy.erased) return false;
      const actual = await channel.inspect([copy.resource], signal);
      verifySnapshot(actual, copy.erased, [copy]);
    }
    await policy.options.inventory.check(origin);
    return true;
  }

  private async sync(
    channel: ProviderChannel,
    reconcile: boolean,
    signal: AbortSignal,
    approval?: string,
  ) {
    const { destination } = channel;
    const current = await channel.inspect([], signal);
    const { incarnation, replica } = current;
    verifySnapshot(current, incarnation, []);
    const prior = this.serving.get(destination);
    const changed =
      prior?.incarnation !== incarnation || prior.replica !== replica;
    const recover = reconcile || changed;
    const provider = { incarnation, replica, channel };
    this.outbox.incarnations.set(destination, incarnation);
    if (recover) {
      if (changed) this.serving.delete(destination);
      await this.replayFences(provider, signal, approval);
    }
    for await (const row of this.outbox.rows(
      destination,
      approval,
      "deleting",
    )) {
      checkSignal(signal);
      await this.retire(provider, row, signal);
    }
    const applied = await this.publish(provider, recover, signal, approval);
    if (!applied.healthy) unavailable();
    const fresh = await channel.inspect([], signal);
    verifySnapshot(fresh, incarnation, []);
    if (fresh.replica !== replica) unavailable();
    if (approval) return applied.complete;
    if (recover) await channel.activate(incarnation, replica, signal);
    // Reads hold this exact registration. Refreshing the same replica must
    // neither invalidate those reads nor undo a concurrent withdrawal.
    if (changed) this.serving.set(destination, provider);
    return applied.complete;
  }

  private async replayFences(
    provider: ServingProvider,
    signal: AbortSignal,
    approval?: string,
  ) {
    const { origin, policy } = this.outbox;
    const { inventory } = policy.options;
    const { destination } = provider.channel;
    for await (const copy of inventory.copies(origin, {
      destination,
      approval,
    })) {
      checkSignal(signal);
      const row = await this.outbox.find(copy.resource);
      if (
        !row &&
        copy.checksum === null &&
        copy.erased === provider.incarnation &&
        (await this.hasFence(provider, copy, signal))
      )
        continue;
      if (
        row &&
        row.status !== "deleting" &&
        copy.checksum !== null &&
        row.incarnation === origin.incarnation &&
        row.revision >= copy.revision &&
        (row.revision !== copy.revision || copy.checksum === row.checksum) &&
        (await inventory.authorize(origin, copy.approval)) &&
        !(await inventory.purge(origin, row.documentId))
      )
        continue;
      const retiring = row && (await this.outbox.retire(row));
      await this.erase(
        provider,
        retiring ? registration(retiring) : copy,
        signal,
      );
      const retired = await this.outbox.find(copy.resource);
      if (retired?.status === "deleting") await this.outbox.remove(retired);
    }
  }

  private async publish(
    provider: ServingProvider,
    recover: boolean,
    signal: AbortSignal,
    approval?: string,
  ) {
    let complete = true;
    let healthy = true;
    for await (const row of this.outbox.rows(
      provider.channel.destination,
      approval,
      recover ? undefined : "pending",
    )) {
      checkSignal(signal);
      try {
        await this.deliver(provider, row, recover, signal);
      } catch {
        complete = false;
        if (!(await this.outbox.building(row))) healthy = false;
      }
    }
    return { complete, healthy };
  }

  private async deliver(
    provider: ServingProvider,
    resource: ProviderResource,
    recover: boolean,
    signal: AbortSignal,
  ) {
    if (resource.status === "deleting")
      return this.retire(provider, resource, signal);
    const { incarnation, channel, replica } = provider;
    const { origin, policy } = this.outbox;
    const { inventory } = policy.options;
    const recorded = registration(resource);
    if (
      resource.status === "applied" &&
      resource.providerIncarnation === incarnation
    ) {
      if (!recover) return;
      const observed = await channel.inspect([resource.resource], signal);
      if (observed.incarnation !== incarnation || observed.replica !== replica)
        unavailable();
      if (
        observed.records.length === 1 &&
        resource.receipt === receipt(resource, observed) &&
        (await inventory.covers(origin, [recorded]))
      ) {
        verifySnapshot(observed, incarnation, [recorded]);
        return;
      }
    }
    const row =
      resource.status === "pending" &&
      resource.providerIncarnation === incarnation
        ? resource
        : await this.outbox.reset(resource, incarnation);
    if (!row) return;
    if (!(await inventory.register(origin, recorded)))
      return this.retire(provider, row, signal);
    if (!(await inventory.covers(origin, [recorded])))
      return this.retire(provider, row, signal);
    const source = await this.outbox.current(row, "dispatch");
    if (!source) return this.retire(provider, row, signal);
    const { values } = source;
    const { revision } = row;
    const observed = await channel.apply(
      {
        action: "replace",
        resource: row.resource,
        revision,
        incarnation,
        values,
      },
      proof(recorded),
      signal,
    );
    if (observed.replica !== replica) unavailable();
    if (
      !(await inventory.covers(origin, [recorded])) ||
      !(await this.outbox.current(row, "publish"))
    ) {
      return this.retire(provider, row, signal);
    }
    await this.outbox.publish(row, observed);
  }

  private async retire(
    provider: ServingProvider,
    row: ProviderResource,
    signal: AbortSignal,
  ) {
    const retired = await this.outbox.retire(row);
    if (!retired) return;
    await this.erase(provider, registration(retired), signal);
    await this.outbox.remove(retired);
  }

  private async erase(
    provider: ServingProvider,
    record: RegisteredCopy,
    signal: AbortSignal,
  ) {
    const { origin, policy } = this.outbox;
    const { inventory } = policy.options;
    const { channel, incarnation, replica } = provider;
    const fence = await inventory.fence(origin, record);
    if (
      fence.erased === incarnation &&
      (await this.hasFence(provider, fence, signal))
    )
      return;
    const { resource, revision } = fence;
    const observed = await channel.apply(
      { action: "delete", resource, revision, incarnation },
      proof(fence),
      signal,
    );
    if (observed.replica !== replica) unavailable();
    await inventory.acknowledge(origin, fence, incarnation);
  }

  private async hasFence(
    provider: ServingProvider,
    fence: RecoveryCopy,
    signal: AbortSignal,
  ) {
    const snapshot = await provider.channel.inspect([fence.resource], signal);
    if (
      snapshot.replica !== provider.replica ||
      snapshot.incarnation !== provider.incarnation
    )
      unavailable();
    if (
      snapshot.records.length !== 1 ||
      snapshot.records[0].checksum !== null ||
      snapshot.records[0].revision !== fence.revision
    )
      return false;
    verifySnapshot(snapshot, provider.incarnation, [fence]);
    return true;
  }
}
