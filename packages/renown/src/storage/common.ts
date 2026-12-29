/**
 * A typed key-value store. Each method is generic in its key, so a map with
 * several keys (a user and the Renown that issued it) reads each at its own type.
 */
export interface IStorage<
  T extends Record<string, unknown> = Record<string, unknown>,
  Key extends keyof T = keyof T,
> {
  get<K extends Key>(key: K): T[K] | undefined;
  set<K extends Key>(key: K, value?: T[K]): void;
  delete(key: Key): void;
}

export abstract class BaseStorage<
  T extends Record<string, unknown> = Record<string, unknown>,
  Key extends keyof T = keyof T,
> implements IStorage<T, Key> {
  abstract get<K extends Key>(key: K): T[K] | undefined;
  abstract set<K extends Key>(key: K, value?: T[K]): void;
  abstract delete(key: Key): void;
}

export class MemoryStorage<
  T extends Record<string, unknown> = Record<string, unknown>,
  Key extends keyof T = keyof T,
> extends BaseStorage<T, Key> {
  private readonly data = new Map<Key, T[Key]>();

  get<K extends Key>(key: K): T[K] | undefined {
    return this.data.get(key) as T[K] | undefined;
  }

  set<K extends Key>(key: K, value?: T[K]): void {
    if (value === undefined) {
      this.data.delete(key);
    } else {
      this.data.set(key, value);
    }
  }

  delete(key: Key): void {
    this.data.delete(key);
  }
}
