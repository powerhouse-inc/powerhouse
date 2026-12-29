// @vitest-environment happy-dom

import { primeRuntimeConfig } from "@powerhousedao/connect-core/runtime-config";
import type { RuntimePowerhouseConfig } from "@powerhousedao/shared/connect";
import { DEFAULT_CONNECT_CONFIG } from "@powerhousedao/shared/connect";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  driveOrderStorageKey,
  moveId,
  readDriveOrder,
  setDriveOrder,
  sortDrives,
  useDriveOrder,
} from "./drive-order.js";

primeRuntimeConfig({
  connect: DEFAULT_CONNECT_CONFIG,
} as RuntimePowerhouseConfig);

const drives = ["a", "b", "c"].map((id) => ({ header: { id } }));
const idsOf = (sorted: typeof drives) => sorted.map(({ header }) => header.id);

beforeEach(() => setDriveOrder([]));

describe("the order of the drives", () => {
  it("is the person\x27s, with drives it does not name after them as they came", () => {
    expect(idsOf(sortDrives(drives, ["c", "gone"]))).toEqual(["c", "a", "b"]);
    expect(sortDrives(drives, [])).toBe(drives);
  });

  it("moves one drive and keeps the others in line", () => {
    expect(moveId(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
    expect(moveId(["a", "b", "c"], "a", 1)).toEqual(["b", "a", "c"]);
    expect(moveId(["a", "b", "c"], "a", 9)).toEqual(["b", "c", "a"]);
  });

  it("is kept for the next visit, and another tab\x27s change shows here", () => {
    const { result } = renderHook(() => useDriveOrder());
    act(() => setDriveOrder(["b", "a"]));
    expect(result.current).toEqual(["b", "a"]);
    expect(localStorage.getItem(driveOrderStorageKey())).toBe('["b","a"]');
    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: driveOrderStorageKey(),
          newValue: '["c"]',
        }),
      );
    });
    expect(result.current).toEqual(["c"]);
  });

  it("is none when what is stored cannot be read", () => {
    for (const raw of [null, "{", "{}", "[1]"])
      expect(readDriveOrder(raw)).toEqual([]);
  });
});
