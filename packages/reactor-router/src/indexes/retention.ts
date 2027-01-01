import { indexRetentionBytes } from "@powerhousedao/reactor";
import { IndexQueryError } from "document-model";
import type { Cut, RoutedRead } from "./cut.js";
import type { RoutedIndexChange, RoutingIndexOptions } from "./types.js";

export class RetentionWatch {
  private readonly positions = new Set<string>();
  private readonly disconnect: (() => void)[] = [];
  private readonly documents = new Set<string>();
  private readonly authority = new Set<string>();
  private pending?: Set<string> = new Set();
  private withdrawn = false;
  private covered = true;

  constructor(
    private readonly remove: (id: string) => void,
    readonly expires: number,
  ) {}

  observe(options: RoutingIndexOptions, cut: Cut, signal: AbortSignal): void {
    try {
      if (options.watch) this.disconnect.push(options.watch(this.change));
      if (options.placement.watch)
        this.disconnect.push(options.placement.watch(this.change));
      for (const { partition } of cut.partitions) {
        if (partition.watchRetention)
          this.disconnect.push(partition.watchRetention(this.change));
        else if (!options.watch) this.covered = false;
      }
      if (cut.query.snapshot) this.requireCoverage();
      if (this.disconnect.some((close) => typeof close !== "function"))
        throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
      signal.addEventListener("abort", this.finish, { once: true });
    } catch (error) {
      this.finish();
      throw error;
    }
  }

  requireCoverage(): void {
    if (!this.covered) throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
    if (this.withdrawn) throw new IndexQueryError("INDEX_UNAVAILABLE");
  }

  confirm(cut: Cut, reads: readonly RoutedRead[]): boolean {
    if (this.withdrawn) throw new IndexQueryError("INDEX_UNAVAILABLE");
    this.addDependencies(cut, reads);
    for (const read of reads) {
      for (const id of read.retainedAuthority ?? []) this.authority.add(id);
      for (const input of read.inputs) this.documents.add(input.documentId);
    }
    const pending = this.pending;
    this.pending = undefined;
    if (pending) for (const id of pending) if (this.dependsOn(id)) return false;
    return true;
  }

  private addDependencies(cut: Cut, reads: readonly RoutedRead[]) {
    for (const id of Object.values(cut.query.containers))
      this.documents.add(id);
    for (const read of reads)
      for (const id of read.retainedDocuments ?? []) this.documents.add(id);
  }

  // A live model page discards rows other than its anchor, but authorization
  // can still depend on drives outside the result and requested containers.
  keepAnchor(cut: Cut, reads: readonly RoutedRead[], documentId?: string) {
    this.documents.clear();
    this.addDependencies(cut, reads);
    if (documentId) this.documents.add(documentId);
  }

  bytes(): number {
    return indexRetentionBytes([this.documents, this.disconnect]);
  }

  // Hidden permission ancestry must never influence a caller's quota.
  privateBytes(): number {
    return indexRetentionBytes(this.authority);
  }

  private dependsOn(id: string) {
    return this.documents.has(id) || this.authority.has(id);
  }

  private readonly change = (change?: RoutedIndexChange) => {
    if (!change) return;
    if (change.kind === "purge") {
      if (this.pending) {
        this.pending.add(change.documentId);
        return;
      }
      if (!this.dependsOn(change.documentId)) return;
    }
    this.invalidate();
  };

  invalidate(): void {
    this.withdrawn = true;
    for (const id of this.positions) this.remove(id);
  }

  retain(id: string): void {
    this.positions.add(id);
  }

  release(id: string): void {
    this.positions.delete(id);
    this.finish();
  }

  detach(signal: AbortSignal): void {
    signal.removeEventListener("abort", this.finish);
    this.finish();
  }

  readonly finish = () => {
    if (this.positions.size) return;
    for (const close of this.disconnect.splice(0)) {
      try {
        close();
      } catch {
        continue;
      }
    }
  };
}
