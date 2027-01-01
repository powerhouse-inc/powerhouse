import { indexDigest, IndexQueryError } from "document-model";
import { immutable, snapshot } from "./request.js";
import { INDEX_INPUT_WITHDRAWN } from "./types.js";
import type {
  IndexPlacementAuthority,
  IndexPlacementCut,
  IndexRouteRequest,
  RoutedIndexChange,
} from "./types.js";

export type IndexResource = {
  readonly documentId: string;
  readonly branch: string;
};

type Move = {
  readonly from: string;
  readonly to: string;
  readonly decision: string;
  readonly epoch: number;
} & (
  | { readonly step: "stage" | "fence" | "discard" | "resume" }
  | {
      readonly step: "catchUp" | "depart" | "arrive" | "withdraw";
      readonly cut: string;
    }
);

type Erasure = {
  readonly step: "erase" | "erased";
  readonly decision: string;
  readonly epoch: number;
  readonly pending: readonly string[];
};

export type IndexOwnershipRecord = IndexResource & {
  readonly owner: string;
  readonly epoch: number;
  readonly copies: readonly string[];
  readonly transition?: Move | Erasure;
};

export type IndexOwnershipState = {
  readonly tenant: string;
  readonly incarnation: string;
  readonly owners: readonly string[];
  readonly revision: number;
  readonly epoch: number;
  readonly records: readonly IndexOwnershipRecord[];
};

export interface IndexOwnershipJournal {
  read(): IndexOwnershipState;
  commit(
    expectedRevision: number,
    state: IndexOwnershipState,
  ): boolean | Promise<boolean>;
}

export class MemoryIndexOwnershipJournal implements IndexOwnershipJournal {
  private state: IndexOwnershipState;

  constructor(tenant: string, owners: readonly string[]) {
    if (
      !tenant ||
      !owners.length ||
      owners.some((name) => !name) ||
      owners.length !== new Set(owners).size
    ) {
      throw new TypeError("Invalid ownership domain.");
    }
    this.state = immutable({
      tenant,
      owners: [...owners],
      incarnation: crypto.randomUUID(),
      revision: 0,
      epoch: 1,
      records: [],
    });
  }

  read() {
    return this.state;
  }

  commit(expectedRevision: number, state: IndexOwnershipState): boolean {
    if (
      this.state.revision !== expectedRevision ||
      this.state.incarnation !== state.incarnation ||
      state.tenant !== this.state.tenant ||
      state.revision !== expectedRevision + 1
    )
      return false;
    this.state = immutable(state);
    return true;
  }
}

export type IndexOwnershipChange = IndexResource & {
  readonly tenant: string;
  readonly owner: string;
  readonly incarnation: string;
  readonly requestId: string;
  readonly current: () => boolean;
} & (Move | Erasure);

export type IndexOwnershipReceipt = {
  readonly requestId: string;
  readonly cut?: string;
};

export interface IndexOwnershipParticipant {
  apply(change: IndexOwnershipChange): Promise<IndexOwnershipReceipt>;
}

function unavailable(): never {
  throw new IndexQueryError("INDEX_UNAVAILABLE");
}

function keyOf(resource: IndexResource) {
  return JSON.stringify([resource.branch, resource.documentId]);
}

function participant(transition: Move | Erasure): string {
  if ("pending" in transition) return transition.pending[0];
  switch (transition.step) {
    case "stage":
    case "catchUp":
    case "arrive":
    case "discard":
      return transition.to;
    case "fence":
    case "depart":
    case "withdraw":
    case "resume":
      return transition.from;
  }
}

function nextRecord(
  record: IndexOwnershipRecord,
  receipt: IndexOwnershipReceipt,
): IndexOwnershipRecord {
  const { transition, ...stable } = record;
  if (!transition) unavailable();
  if ("pending" in transition) {
    const pending = transition.pending.slice(1);
    return {
      ...stable,
      transition: {
        ...transition,
        pending,
        step: pending.length ? "erase" : "erased",
      },
    };
  }
  const { step, from, to, decision, epoch } = transition;
  const intent = { from, to, decision, epoch };
  switch (step) {
    case "stage":
      return { ...stable, transition: { ...intent, step: "fence" } };
    case "fence":
      if (!receipt.cut) unavailable();
      return {
        ...stable,
        transition: { ...intent, step: "catchUp", cut: receipt.cut },
      };
    case "catchUp":
      if (receipt.cut !== transition.cut) unavailable();
      return {
        ...stable,
        owner: to,
        epoch,
        transition: { ...transition, step: "depart" },
      };
    case "depart":
      return { ...stable, transition: { ...transition, step: "arrive" } };
    case "arrive":
      return { ...stable, transition: { ...transition, step: "withdraw" } };
    case "discard":
      return { ...stable, transition: { ...intent, step: "resume" } };
    case "resume":
    case "withdraw":
      return stable;
  }
}

export class IndexOwnership implements IndexPlacementAuthority {
  private readonly listeners = new Set<(change?: RoutedIndexChange) => void>();

  constructor(
    private readonly journal: IndexOwnershipJournal,
    private readonly participants: Readonly<
      Record<string, IndexOwnershipParticipant>
    >,
  ) {}

  watch(notify: (change?: RoutedIndexChange) => void): () => void {
    this.listeners.add(notify);
    return () => this.listeners.delete(notify);
  }

  private record(
    state: IndexOwnershipState,
    resource: IndexResource,
  ): IndexOwnershipRecord {
    return (
      state.records.find((row) => keyOf(row) === keyOf(resource)) ??
      unavailable()
    );
  }

  private async commit(
    state: IndexOwnershipState,
    record: IndexOwnershipRecord,
    changed = false,
    change?: RoutedIndexChange,
  ) {
    const key = keyOf(record);
    const records = [
      ...state.records.filter((item) => keyOf(item) !== key),
      record,
    ];
    const next = immutable({
      ...state,
      records,
      epoch: state.epoch + Number(changed),
      revision: state.revision + 1,
    });
    if (!(await this.journal.commit(state.revision, next))) unavailable();
    for (const listener of this.listeners) listener(change);
    return snapshot(record);
  }

  async claim(
    resource: IndexResource,
    owner: string,
  ): Promise<IndexOwnershipRecord> {
    const state = this.journal.read();
    const { branch, documentId } = resource;
    if (
      !branch ||
      !documentId ||
      !state.owners.includes(owner) ||
      state.records.some((row) => keyOf(row) === keyOf(resource))
    )
      unavailable();
    return this.commit(state, {
      branch,
      documentId,
      owner,
      copies: [owner],
      epoch: 1,
    });
  }

  async prepare(
    resource: IndexResource,
    expectedEpoch: number,
    destination: string,
  ): Promise<IndexOwnershipRecord> {
    const state = this.journal.read();
    const record = this.record(state, resource);
    if (
      record.epoch !== expectedEpoch ||
      record.transition ||
      record.owner === destination ||
      !state.owners.includes(destination)
    )
      unavailable();
    return this.commit(state, {
      ...record,
      copies: [...new Set([...record.copies, destination])],
      transition: {
        step: "stage",
        from: record.owner,
        to: destination,
        epoch: record.epoch + 1,
        decision: crypto.randomUUID(),
      },
    });
  }

  async abort(
    resource: IndexResource,
    decision: string,
  ): Promise<IndexOwnershipRecord> {
    const state = this.journal.read();
    const record = this.record(state, resource);
    const move = record.transition;
    if (
      !move ||
      !("from" in move) ||
      move.decision !== decision ||
      !["stage", "fence", "catchUp"].includes(move.step)
    )
      unavailable();
    return this.commit(state, {
      ...record,
      transition: { ...move, step: "discard" },
    });
  }

  async purge(resource: IndexResource): Promise<IndexOwnershipRecord> {
    const state = this.journal.read();
    const record = this.record(state, resource);
    if (record.transition && "pending" in record.transition)
      return snapshot(record);
    const epoch = (record.transition?.epoch ?? record.epoch) + 1;
    return this.commit(
      state,
      {
        ...record,
        epoch,
        transition: {
          step: "erase",
          decision: crypto.randomUUID(),
          epoch,
          pending: record.copies,
        },
      },
      false,
      { kind: "purge", documentId: resource.documentId },
    );
  }

  async advance(
    resource: IndexResource,
    decision: string,
  ): Promise<IndexOwnershipRecord> {
    const state = this.journal.read();
    const record = this.record(state, resource);
    const transition = record.transition;
    if (
      !transition ||
      transition.decision !== decision ||
      transition.step === "erased"
    )
      unavailable();
    const owner = participant(transition);
    if (!Object.hasOwn(this.participants, owner)) unavailable();
    const requestId = indexDigest([
      state.tenant,
      state.incarnation,
      keyOf(record),
      owner,
      transition,
    ]);
    const current = () => {
      const latest = this.journal.read();
      const active = this.record(latest, resource).transition;
      return (
        latest.incarnation === state.incarnation &&
        active?.decision === decision &&
        active.step === transition.step &&
        participant(active) === owner
      );
    };
    const receipt = await this.participants[owner].apply(
      immutable({
        branch: record.branch,
        documentId: record.documentId,
        tenant: state.tenant,
        incarnation: state.incarnation,
        requestId,
        owner,
        current,
        ...transition,
      }),
    );
    if (receipt.requestId !== requestId || !current()) unavailable();
    const next = nextRecord(record, receipt);
    return this.commit(state, next, transition.step === "catchUp");
  }

  async recover(resource: IndexResource): Promise<IndexOwnershipRecord> {
    let record = this.record(this.journal.read(), resource);
    const decision = record.transition?.decision;
    while (
      decision &&
      record.transition &&
      record.transition.step !== "erased"
    ) {
      record = await this.advance(resource, decision);
    }
    return snapshot(record);
  }

  capture(request: IndexRouteRequest): IndexPlacementCut {
    const state = this.journal.read();
    if (
      !state.incarnation ||
      state.tenant !== request.tenant ||
      !request.owners.every((owner) => state.owners.includes(owner))
    )
      unavailable();
    const records = new Map<string, IndexOwnershipRecord>();
    for (const row of state.records) {
      if (row.branch !== request.query.branch) continue;
      const key = keyOf(row);
      if (
        records.has(key) ||
        !state.owners.includes(row.owner) ||
        !row.copies.includes(row.owner)
      )
        unavailable();
      const move = row.transition;
      if (
        move &&
        "from" in move &&
        (move.step === "depart" || move.step === "arrive") &&
        (request.owners.includes(move.from) || request.owners.includes(move.to))
      )
        unavailable();
      records.set(key, row);
    }
    const observed = new Set<string>();
    return {
      tenant: state.tenant,
      owners: request.owners,
      epoch: indexDigest([state.incarnation, state.epoch]),
      current: () => {
        const latest = this.journal.read();
        if (
          latest.incarnation !== state.incarnation ||
          latest.epoch !== state.epoch
        )
          return false;
        if (latest.revision === state.revision) return true;
        let checked = 0;
        for (const row of latest.records) {
          const key = keyOf(row);
          if (!observed.has(key)) continue;
          if (row.epoch !== records.get(key)?.epoch) return false;
          checked++;
        }
        return checked === observed.size;
      },
      ownerOf(documentId, branch) {
        const key = keyOf({ documentId, branch });
        const row = records.get(key);
        if (!row) return;
        observed.add(key);
        if (
          (row.transition && "pending" in row.transition) ||
          (request.owners.length === 1 &&
            !request.owners.includes(row.owner) &&
            row.copies.includes(request.owners[0]))
        ) {
          return INDEX_INPUT_WITHDRAWN;
        }
        return row.owner;
      },
    };
  }
}
