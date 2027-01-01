import { stat, statSync, type BigIntStats } from "node:fs";

type Change = (event: "change" | "add" | "unlink", file: string) => void;

type Source = {
  physical: string;
  stamp: string | undefined;
  users: number;
};
export type MissingImport = {
  importer: string;
  specifier: string;
  resolve: () => Promise<{ file: string; missed: boolean } | undefined>;
};

type Resolution = MissingImport & {
  folder: string;
  reported?: string;
};

type Graph = {
  entry: string | undefined;
  imports: Set<string>;
  loaded: Set<string>;
};

function stamp(stats: BigIntStats | undefined) {
  if (!stats?.isFile()) return;
  return `${stats.dev}:${stats.ino}:${stats.mtimeNs}:${stats.ctimeNs}:${stats.size}`;
}

function readStamp(file: string, started?: bigint) {
  try {
    const stats = statSync(file, { bigint: true, throwIfNoEntry: false });
    // Vite may have read a dependency before its first watcher was
    // attached. Reopen it once if it changed or vanished during evaluation.
    if (
      started !== undefined &&
      (!stats || stats.ctimeNs >= started || stats.mtimeNs >= started)
    )
      return "during-load";
    return stamp(stats);
  } catch {
    // A native watch may still report this file.
    return undefined;
  }
}

/**
 * Chokidar can lose an entire save, including an unlink followed by a new
 * file at the same path. Reconcile local SSR imports and missing package
 * entries. Shared imports use one observation across subscriptions.
 */
export class ViteSourceFiles {
  readonly #graphs = new Map<string, Graph>();
  readonly #sources = new Map<string, Source>();
  readonly #spellings = new Map<string, Set<string>>();
  readonly #resolutions = new Map<string, Resolution>();
  readonly #physicalKey: (file: string) => string;
  readonly #changed: Change;
  #active: (() => boolean) | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  #cursor: MapIterator<[string, Source]> | undefined;
  readonly #resolving = new Set<string>();
  #pending = 0;

  constructor(changed: Change, physicalKey: (file: string) => string) {
    this.#changed = changed;
    this.#physicalKey = physicalKey;
  }

  includes(folder: string, key: string): boolean {
    return this.#graphs.get(folder)?.imports.has(key) ?? false;
  }

  replace(
    folder: string,
    entry: string | undefined,
    files: ReadonlySet<string>,
    options: {
      state: "loaded" | "missing" | "failed";
      unresolved?: ReadonlySet<string>;
      missingImports?: readonly MissingImport[];
      started?: bigint;
    },
  ) {
    const previous = this.#graphs.get(folder);
    const { state, unresolved, missingImports, started } = options;
    // Retain the last working graph plus the current attempt. Repeated
    // failed edits must not grow an unbounded list of obsolete imports.
    const imports = new Set(files);
    const loaded =
      state === "failed" ? (previous?.loaded ?? new Set<string>()) : imports;
    if (state === "failed") {
      for (const key of loaded) imports.add(key);
    }
    for (const key of previous?.imports ?? []) {
      if (imports.has(key)) continue;
      const source = this.#sources.get(key);
      if (source && --source.users === 0) {
        this.#forget(source.physical, key);
        this.#sources.delete(key);
      }
    }
    for (const file of files) {
      if (previous?.imports.has(file)) continue;
      const source = this.#sources.get(file);
      if (source) source.users++;
      else
        this.#sources.set(file, {
          physical: this.#remember(file),
          stamp:
            state === "missing" || unresolved?.has(file)
              ? undefined
              : readStamp(file, started),
          users: 1,
        });
    }
    this.#trackMissing(folder, missingImports);
    this.#graphs.set(folder, { entry, imports, loaded });
    this.#updateTimer();
  }

  // A temporarily missing entry must still be observed for recreation.
  missing(folder: string, candidates: Set<string>) {
    const entry = this.#graphs.get(folder)?.entry;
    if (entry) candidates.add(entry);
    // Resolution observed an absence. Do not take a second baseline that
    // could erase a creation between resolving and subscribing.
    this.replace(folder, entry, candidates, { state: "missing" });
  }

  #remember(file: string, key = this.#physicalKey(file)) {
    const spellings = this.#spellings.get(key) ?? new Set<string>();
    spellings.add(file);
    this.#spellings.set(key, spellings);
    return key;
  }

  #forget(key: string, file: string) {
    const spellings = this.#spellings.get(key);
    spellings?.delete(file);
    if (!spellings?.size) this.#spellings.delete(key);
  }

  // Vite uses the exact spelling of each import for invalidation, even
  // when several of them refer to the same file on disk.
  observed(physical: string, changed: string) {
    const files = new Set(this.#spellings.get(physical));
    files.add(changed);
    for (const file of files) {
      const source = this.#sources.get(file);
      if (!source) continue;
      if (source.physical !== physical) {
        this.#forget(source.physical, file);
        this.#remember(file, physical);
      }
      // Supersede any pending stat for the old state.
      this.#sources.set(file, { ...source, physical, stamp: readStamp(file) });
    }
    return files;
  }

  #trackMissing(folder: string, missing: readonly MissingImport[] = []) {
    const keep = new Set<string>();
    for (const item of missing) {
      const key = JSON.stringify([folder, item.importer, item.specifier]);
      keep.add(key);
      if (!this.#resolutions.has(key))
        this.#resolutions.set(key, { ...item, folder });
    }
    for (const [key, item] of this.#resolutions) {
      if (item.folder === folder && !keep.has(key))
        this.#resolutions.delete(key);
    }
  }

  // Failed path aliases have no file to stat. Ask Vite to resolve a
  // bounded, rotating batch. Only notify on a transition to resolvable.
  #retryImports(active: () => boolean) {
    const count = this.#resolutions.size;
    const next = this.#resolutions.entries();
    for (let i = 0; i < count && this.#resolving.size < 4; i++) {
      const item = next.next();
      if (item.done) break;
      const [key, lookup] = item.value;
      this.#resolutions.delete(key);
      this.#resolutions.set(key, lookup);
      if (this.#resolving.has(key)) continue;
      this.#resolving.add(key);
      void lookup
        .resolve()
        .catch(() => undefined)
        .then((found) => {
          this.#resolving.delete(key);
          if (
            this.#active !== active ||
            this.#resolutions.get(key) !== lookup ||
            !active()
          )
            return;
          if (lookup.reported === found?.file) return;
          lookup.reported = found?.file;
          if (!found) return;
          if (found.missed) this.#changed("add", found.file);
          this.#changed("change", lookup.importer);
        });
    }
  }

  start(active: () => boolean) {
    this.#active = active;
    this.#updateTimer();
  }

  // The same loader may be subscribed again without a new package load.
  // Keep the last observation, but run no work while it has no listeners.
  pause() {
    this.#active = undefined;
    this.#updateTimer();
  }

  #updateTimer() {
    if (!this.#active || !this.#sources.size) {
      clearInterval(this.#timer);
      this.#timer = undefined;
      this.#cursor = undefined;
    } else if (!this.#timer) {
      // Sample up to 128 tracked paths per second per loader. A slow volume
      // cannot accumulate work across ticks or block the dev server.
      this.#timer = setInterval(() => this.#sample(), 500);
      this.#timer.unref();
    }
  }

  #sample() {
    if (!this.#active?.()) return this.pause();
    this.#retryImports(this.#active);
    if (this.#pending) return;
    const active = this.#active;
    this.#cursor ??= this.#sources.entries();
    for (let i = 0; i < 64; i++) {
      let next = this.#cursor.next();
      if (next.done) {
        this.#cursor = undefined;
        if (i > 0) break;
        this.#cursor = this.#sources.entries();
        next = this.#cursor.next();
        if (next.done) break;
      }
      const [key, source] = next.value;
      this.#pending++;
      stat(key, { bigint: true }, (error, stats) => {
        this.#pending--;
        if (this.#active !== active || this.#sources.get(key) !== source)
          return;
        if (error && error.code !== "ENOENT" && error.code !== "ENOTDIR")
          return;
        const current = error ? undefined : stamp(stats);
        if (source.stamp === current) return;
        const event =
          current === undefined
            ? "unlink"
            : source.stamp === undefined
              ? "add"
              : "change";
        if (!active()) return this.pause();
        source.stamp = current;
        this.#changed(event, key);
      });
    }
  }
}
