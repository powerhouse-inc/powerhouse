import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "vitest-browser-react";
import { useRenownProfile } from "../../src/hooks/renown-profile.js";

vi.mock("../../src/hooks/renown.js", () => ({
  useRenown: () => ({ baseUrl: "https://renown.example.com" }),
}));

const profile = {
  documentId: "p",
  name: "Ann",
  avatarUrl: "data:image/svg+xml,x",
};
const answer = (body: unknown) =>
  Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("useRenownProfile", () => {
  it("asks Renown, and nobody else, once per person", async () => {
    fetchMock.mockImplementation(() => answer({ profile }));
    const first = await renderHook(() => useRenownProfile("0xAAA1"));
    const second = await renderHook(() => useRenownProfile("0xaaa1"));
    await vi.waitFor(() => expect(first.result.current).toEqual(profile));
    await vi.waitFor(() => expect(second.result.current).toEqual(profile));
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://renown.example.com/api/profile",
    ]);
  });

  it("asks again after an answer without a profile", async () => {
    fetchMock.mockImplementationOnce(() => answer({ profile: null }));
    const first = await renderHook(() => useRenownProfile("0xBBB2"));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await first.unmount();
    fetchMock.mockImplementation(() => answer({ profile }));
    const again = await renderHook(() => useRenownProfile("0xBBB2"));
    await vi.waitFor(() => expect(again.result.current).toEqual(profile));
  });

  it("asks nothing without an address", async () => {
    await renderHook(() => useRenownProfile(undefined));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
