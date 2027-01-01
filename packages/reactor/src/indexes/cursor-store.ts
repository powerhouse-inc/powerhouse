import { scheduleMaintenance } from "./deadline.js";
import {
  defaultIndexLimits,
  IndexQueryError,
  type IndexLimits,
} from "document-model";

interface Pin {
  /** Total reservation including server-only evidence. Never part of a reader's quota. */
  readonly internalBytes?: number;
  readonly identity: object;
  readonly bytes: number;
}

interface Budget {
  readonly reader: string;
  readonly limits: IndexLimits;
  readonly bytes: number;
  readonly internalBytes?: number;
  readonly pin?: Pin;
  /** In addition to previously delivered reads, this walk can rotate its current cursor. */
  readonly replace?: string;
  /** A transport will commit delivery or discard the provisional replacement. */
  readonly defer?: boolean;
}

interface SharedPin {
  references: number;
  readonly bytes: number;
  readonly internalBytes: number;
}

interface Usage {
  bytes: number;
  /** Each provisional replacement shares a slot with its predecessor. */
  rotations: number;
  holds: number;
  holdBytes: number;
  readonly positions: Set<string>;
  readonly pins: Map<object, SharedPin>;
}

function cursorCount(usage: Usage) {
  return usage.positions.size - usage.holds - usage.rotations;
}

interface Rotation {
  readonly previous: string;
  readonly next: string;
  readonly sharedBytes: number;
}

interface Stored<T> {
  rotation?: Rotation;
  pending?: boolean;
  handoffOnly?: boolean;
  previous?: string;
  consumed?: boolean;
  readonly value: T;
  readonly reader: string;
  readonly bytes: number;
  readonly pin?: object;
  readonly internalBytes: number;
}

interface Options<T> {
  readonly onDelete?: (value: T) => void;
  readonly maxCursors?: number;
  readonly maxCursorBytes?: number;
  readonly maxHoldsPerReader?: number;
  readonly maxHoldBytesPerReader?: number;
  readonly onEmpty?: () => void;
}

/** @internal Deterministic charge for owned data. Account captured evidence separately. */
export function indexRetentionBytes(value: unknown): number {
  const objects = new WeakSet<object>();
  function measure(v: unknown): number {
    if (typeof v === "string") return 24 + 2 * v.length;
    if (typeof v !== "object" || v === null) return 16;
    if (objects.has(v)) return 8;
    objects.add(v);
    if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer)
      return 64 + v.byteLength;
    let bytes = 64;
    if (Array.isArray(v) || v instanceof Set) {
      for (const item of v) bytes += 8 + measure(item);
    } else if (v instanceof Map) {
      for (const [key, item] of v) bytes += 32 + measure(key) + measure(item);
    } else {
      for (const [key, item] of Object.entries(v))
        bytes += 16 + 2 * key.length + measure(item);
    }
    return bytes;
  }
  return measure(value);
}

/**
 * @internal Shared local and routed cursor accounting. Each reader/plan owns a
 * quota. A cut shared by many pages is charged once until its last reference
 * expires. Refusing a new position never invalidates another page.
 */
export class IndexCursorStore<T extends { readonly expires: number }> {
  private readonly entries = new Map<string, Stored<T>>();
  private readonly usage = new Map<string, Usage>();
  private bytes = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private alarm = Infinity;

  constructor(private readonly options: Options<T> = {}) {}

  get size() {
    return this.entries.size;
  }

  *[Symbol.iterator](): IterableIterator<[string, T]> {
    for (const [key, entry] of this.entries) yield [key, entry.value];
  }

  *forReader(reader: string): IterableIterator<[string, T]> {
    const slots = this.usage.get(reader);
    if (!slots) return;
    for (const id of slots.positions) {
      const item = this.entries.get(id);
      if (item) yield [id, item.value];
    }
  }

  get(key: string, state: "delivered" | "proposed" = "delivered") {
    const entry = this.entries.get(key);
    if (!!entry?.pending !== (state === "proposed")) return;
    const value = entry?.value;
    if (value && value.expires <= Date.now()) {
      this.delete(key);
      return;
    }
    return value;
  }

  consume(key: string) {
    const entry = this.entries.get(key);
    if (entry && !entry.pending) entry.consumed = true;
  }

  private reclaim(
    usage: Usage,
    internalBytes: number,
    budget?: Budget,
    rotate?: Stored<T>,
  ) {
    const { limits, pin, bytes = 0, replace, defer } = budget ?? {};
    const newPin = pin && !usage.pins.has(pin.identity) ? pin : undefined;
    const immediate = defer ? undefined : rotate;
    let slots = cursorCount(usage) + (budget && !rotate ? 1 : 0);
    let pins = usage.pins.size + (newPin ? 1 : 0);
    let charge =
      usage.bytes + bytes + (newPin?.bytes ?? 0) - (rotate?.bytes ?? 0);
    let hostSlots = this.entries.size + (immediate ? 0 : 1);
    let hostBytes =
      this.bytes +
      internalBytes +
      (newPin?.internalBytes ?? newPin?.bytes ?? 0) -
      (immediate?.internalBytes ?? 0);
    const withinQuota = () =>
      !limits ||
      (slots <= limits.maxCursors &&
        charge <= limits.maxCursorBytes &&
        pins <= limits.maxPinnedSnapshots);
    const hasCapacity = () => this.hasCapacity(hostSlots, hostBytes);
    if (withinQuota() && hasCapacity()) return [];

    // Simulate the entire refund before changing any retryable position. A
    // shared cut becomes refundable only after its last reader is finished.
    const retire: string[] = [];
    const released = new Map<object, number>();
    for (const id of usage.positions) {
      const entry = this.entries.get(id);
      if (id === replace || !entry?.consumed || entry.rotation) continue;
      retire.push(id);
      slots--;
      hostSlots--;
      charge -= entry.bytes;
      hostBytes -= entry.internalBytes;
      if (entry.pin && entry.pin !== pin?.identity) {
        const count = (released.get(entry.pin) ?? 0) + 1;
        released.set(entry.pin, count);
        const held = usage.pins.get(entry.pin)!;
        if (count === held.references) {
          pins--;
          charge -= held.bytes;
          hostBytes -= held.internalBytes;
        }
      }
      if (withinQuota() && hasCapacity()) return retire;
    }
    throw new IndexQueryError(
      withinQuota() ? "INDEX_UNAVAILABLE" : "INDEX_LIMIT",
    );
  }

  private hasCapacity(slots: number, bytes: number) {
    return (
      slots <= (this.options.maxCursors ?? 65_536) &&
      bytes <= (this.options.maxCursorBytes ?? 512 * 1024 * 1024)
    );
  }

  private usageFor(reader: string): Usage {
    return (
      this.usage.get(reader) ?? {
        bytes: 0,
        rotations: 0,
        holds: 0,
        holdBytes: 0,
        positions: new Set<string>(),
        pins: new Map<object, SharedPin>(),
      }
    );
  }

  private checkExpiry(value: T) {
    if (this.alarm <= Date.now()) this.expire();
    if (!Number.isFinite(value.expires) || value.expires <= Date.now())
      throw new IndexQueryError("INDEX_CURSOR_STALE");
  }

  private register(
    key: string,
    entry: Stored<T>,
    usage: Usage,
    total: number,
    allocated: number,
  ) {
    this.entries.set(key, entry);
    usage.positions.add(key);
    usage.bytes += total;
    this.bytes += allocated;
    this.usage.set(entry.reader, usage);
    this.schedule(entry.value.expires);
  }

  /** An in-flight result needs expiry and withdrawal but never a caller's cursor slot. */
  hold(key: string, value: T, reader: string, internalBytes: number) {
    this.checkExpiry(value);
    const usage = this.usageFor(reader);
    if (
      this.entries.has(key) ||
      !Number.isSafeInteger(internalBytes) ||
      internalBytes < 0 ||
      usage.holds >=
        (this.options.maxHoldsPerReader ?? defaultIndexLimits.maxCursors) ||
      usage.holdBytes + internalBytes >
        (this.options.maxHoldBytesPerReader ??
          defaultIndexLimits.maxCursorBytes)
    )
      throw new IndexQueryError("INDEX_UNAVAILABLE");
    const retire = this.reclaim(usage, internalBytes);
    usage.holds++;
    usage.holdBytes += internalBytes;
    this.register(
      key,
      {
        value,
        reader,
        bytes: 0,
        internalBytes,
        pending: true,
        handoffOnly: true,
      },
      usage,
      0,
      internalBytes,
    );
    for (const old of retire) this.delete(old);
  }

  set(key: string, value: T, budget: Budget) {
    const {
      reader,
      limits,
      bytes,
      internalBytes: owned = bytes,
      pin,
      replace,
      defer,
    } = budget;
    this.checkExpiry(value);
    const previous =
      replace === undefined ? undefined : this.entries.get(replace);
    if (
      replace !== undefined &&
      (!previous ||
        previous.reader !== reader ||
        previous.pin !== pin?.identity ||
        previous.pending)
    )
      throw new IndexQueryError("INDEX_CURSOR_STALE");
    const usage = this.usageFor(reader);
    const shared = pin && usage.pins.get(pin.identity);
    const total = bytes + (shared ? 0 : (pin?.bytes ?? 0));
    const internalBytes = pin?.internalBytes ?? pin?.bytes ?? 0;
    const allocated = owned + (shared ? 0 : internalBytes);
    if (
      this.entries.has(key) ||
      !Number.isSafeInteger(bytes) ||
      bytes < 0 ||
      (pin &&
        (!Number.isSafeInteger(pin.bytes) ||
          pin.bytes < 0 ||
          (shared && shared.bytes !== pin.bytes)))
    )
      throw new IndexQueryError("INDEX_LIMIT");
    if (
      !Number.isSafeInteger(owned) ||
      owned < bytes ||
      !Number.isSafeInteger(internalBytes) ||
      internalBytes < (pin?.bytes ?? 0) ||
      (shared && shared.internalBytes !== internalBytes)
    )
      throw new IndexQueryError("INDEX_UNAVAILABLE");
    const full =
      cursorCount(usage) >= limits.maxCursors ||
      usage.bytes + total > limits.maxCursorBytes ||
      (!defer &&
        !this.hasCapacity(this.entries.size + 1, this.bytes + allocated));
    const rotate =
      full && previous && !previous.rotation ? previous : undefined;
    const retire = this.reclaim(usage, owned, budget, rotate);
    const entry: Stored<T> = {
      value,
      reader,
      bytes,
      internalBytes: owned,
      pin: pin?.identity,
      ...(defer && { pending: true, previous: replace }),
    };
    if (shared) shared.references++;
    else if (pin)
      usage.pins.set(pin.identity, {
        references: 1,
        bytes: pin.bytes,
        internalBytes,
      });
    this.register(key, entry, usage, total, allocated);
    for (const old of retire) this.delete(old);
    if (!defer && replace !== undefined) this.consume(replace);
    if (rotate && replace !== undefined) {
      if (!defer) this.delete(replace);
      else {
        const rotation = {
          previous: replace,
          next: key,
          sharedBytes: Math.min(bytes, rotate.bytes),
        };
        rotate.rotation = entry.rotation = rotation;
        usage.rotations++;
        usage.bytes -= rotation.sharedBytes;
      }
    }
  }

  private unlink(rotation: Rotation, usage: Usage) {
    usage.rotations--;
    usage.bytes += rotation.sharedBytes;
    delete this.entries.get(rotation.previous)!.rotation;
    delete this.entries.get(rotation.next)!.rotation;
  }

  commit(key: string) {
    const entry = this.entries.get(key);
    const rotation = entry?.rotation;
    if (!entry?.pending) return;
    if (entry.handoffOnly) {
      this.delete(key);
      return;
    }
    entry.pending = false;
    if (rotation) {
      this.unlink(rotation, this.usage.get(entry.reader)!);
      this.delete(rotation.previous);
    } else if (entry.previous !== undefined) this.consume(entry.previous);
    delete entry.previous;
  }

  delete(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return false;
    const usage = this.usage.get(entry.reader)!;
    if (entry.rotation) this.unlink(entry.rotation, usage);
    if (entry.handoffOnly) {
      usage.holds--;
      usage.holdBytes -= entry.internalBytes;
    }
    this.entries.delete(key);
    usage.positions.delete(key);
    let bytes = entry.bytes;
    let internalBytes = entry.internalBytes;
    if (entry.pin) {
      const pin = usage.pins.get(entry.pin)!;
      if (--pin.references === 0) {
        usage.pins.delete(entry.pin);
        bytes += pin.bytes;
        internalBytes += pin.internalBytes;
      }
    }
    usage.bytes -= bytes;
    this.bytes -= internalBytes;
    if (usage.positions.size === 0) this.usage.delete(entry.reader);
    this.options.onDelete?.(entry.value);
    if (this.entries.size === 0) this.reset();
    return true;
  }

  clear() {
    if (!this.options.onDelete) {
      this.reset();
      return;
    }
    for (const key of this.entries.keys()) this.delete(key);
  }

  private reset() {
    this.entries.clear();
    this.usage.clear();
    this.bytes = 0;
    this.alarm = Infinity;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.options.onEmpty?.();
  }

  private schedule(expires: number) {
    if (expires >= this.alarm) return;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.alarm = expires;
    this.timer = scheduleMaintenance(
      () => this.expire(),
      Math.max(0, expires - Date.now()),
    );
  }

  private expire() {
    const now = Date.now();
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.alarm = Infinity;
    let next = Infinity;
    for (const [id, { value }] of this.entries) {
      if (value.expires <= now) this.delete(id);
      else next = Math.min(next, value.expires);
    }
    this.schedule(next);
  }
}
