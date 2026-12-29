import {
  driveCreateDocument,
  initialGlobalState,
  initialLocalState,
} from "../../utils.js";
import { describe, expect, it } from "vitest";

describe("Document Drive Document Model", () => {
  it("should create a new Document Drive document", () => {
    const document = driveCreateDocument();

    expect(document).toBeDefined();
    expect(document.header.documentType).toBe("powerhouse/document-drive");
  });

  it("should create a new Document Drive document with a valid initial state", () => {
    const document = driveCreateDocument();
    expect(document.state.global).toStrictEqual(initialGlobalState);
    expect(document.state.local).toStrictEqual(initialLocalState);
  });
});
