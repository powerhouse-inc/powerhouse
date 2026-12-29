import type { OperationWithContext } from "@powerhousedao/shared/document-model";
import { describe, expect, it } from "vitest";
import { createOwnChangeFilter } from "./own-change.js";

const START = Date.parse("2026-01-02T10:00:00.000Z");
const isOwn = createOwnChangeFilter(START, () => "did:key:mine");

function change(timestampUtcMs: string, key?: string): OperationWithContext {
  const context = key ? { signer: { app: { name: "connect", key } } } : {};
  return {
    operation: { timestampUtcMs, action: { type: "ADD_FILE", context } },
  } as unknown as OperationWithContext;
}

describe("createOwnChangeFilter", () => {
  it("reports a change this browser signed in this session", () => {
    expect(isOwn(change("2026-01-02T10:00:01.000Z", "did:key:mine"))).toBe(
      true,
    );
    expect(isOwn(change(String(START + 1), "did:key:mine"))).toBe(true);
  });

  it("leaves out history, also this browser's own", () => {
    expect(isOwn(change("2026-01-01T10:00:00.000Z", "did:key:mine"))).toBe(
      false,
    );
    expect(isOwn(change("2026-01-01T10:00:00.000Z"))).toBe(false);
  });

  it("leaves out what others change meanwhile", () => {
    expect(isOwn(change("2026-01-02T10:00:01.000Z", "did:key:theirs"))).toBe(
      false,
    );
  });

  it("reports an unsigned change of this session, and none without a time", () => {
    expect(isOwn(change("2026-01-02T10:00:01.000Z"))).toBe(true);
    expect(isOwn(change("not a time"))).toBe(false);
  });
});
