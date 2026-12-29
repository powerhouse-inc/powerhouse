// @vitest-environment happy-dom

import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSharedDepWarnings } from "./useSharedDepWarnings.js";

vi.mock("../shared-deps.js", () => ({
  getSharedDeps: () =>
    Promise.resolve({ imports: {}, versions: { "document-model": "6.3.14" } }),
}));

const REGISTRY = "https://registry.example";
const fetchMock = vi.fn((url: string) => {
  // The registry serves its newest version, 6.3.6, when none is named.
  const version = /workflow@([\d.]+)\//.exec(url)?.[1] ?? "6.3.6";
  return Promise.resolve(
    Response.json({ dependencies: { "document-model": version } }),
  );
});

beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row = (version: string) => ({ name: "@powerhousedao/workflow", version });

it("checks the version of the row, not the newest one in the registry", async () => {
  const rows = [row("6.3.14")];
  const { result } = renderHook(() => useSharedDepWarnings(rows, REGISTRY));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  expect(fetchMock).toHaveBeenCalledWith(
    "https://registry.example/-/cdn/%40powerhousedao%2Fworkflow@6.3.14/package.json",
  );
  await Promise.resolve();
  expect(result.current(rows[0])).toBeUndefined();
});

it("checks again after an update, and drops the old version's warning", async () => {
  const before = [row("6.3.6")];
  const after = [row("6.3.14")];
  const { result, rerender } = renderHook(
    ({ rows }) => useSharedDepWarnings(rows, REGISTRY),
    { initialProps: { rows: before } },
  );
  await waitFor(() =>
    expect(result.current(before[0])).toEqual([
      "document-model: requires 6.3.6, Connect provides 6.3.14",
    ]),
  );
  rerender({ rows: after });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(result.current(after[0])).toBeUndefined();
});
