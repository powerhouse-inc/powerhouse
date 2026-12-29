import { describe, expect, it } from "vitest";
import {
  actions,
  DIGEST1,
  DIGEST2,
  image,
  installer,
  lastError,
  PACKAGE,
  record,
  run,
  SHA,
  SHA256A,
  SHA256B,
  T1,
  T2,
  T3,
} from "./helpers.js";

describe("RECORD_VERSION", () => {
  it("adds the version and sets the package", () => {
    const { global } = run(record()).state;
    expect(global.package).toBe(PACKAGE);
    expect(global.versions).toEqual([
      {
        version: "1.0.0",
        publishedAt: T1,
        commit: null,
        removedAt: null,
        images: [],
        installers: [],
      },
    ]);
  });

  it("orders versions newest publishedAt first", () => {
    const d = run(
      record({ version: "1.1.0", publishedAt: T2 }),
      record({ version: "1.0.0", publishedAt: T1 }),
      record({ version: "1.2.0", publishedAt: T3 }),
    );
    expect(d.state.global.versions.map((v) => v.version)).toEqual([
      "1.2.0",
      "1.1.0",
      "1.0.0",
    ]);
  });

  it("leaves one version for the same input twice", () => {
    const d = run(record(), record());
    expect(d.state.global.versions).toHaveLength(1);
    expect(lastError(d)).toBe("");
  });

  it("fills a null commit", () => {
    const d = run(record(), record({ commit: SHA }));
    expect(d.state.global.versions[0]?.commit).toBe(SHA);
  });

  it("keeps a set commit when a later report has none", () => {
    const d = run(record({ commit: SHA }), record());
    expect(d.state.global.versions[0]?.commit).toBe(SHA);
    expect(lastError(d)).toBe("");
  });

  it("refuses a different commit", () => {
    const d = run(record({ commit: SHA }), record({ commit: "bbb" }));
    expect(lastError(d)).toBe("VersionChanged");
    expect(d.state.global.versions[0]?.commit).toBe(SHA);
  });

  it("refuses a different publishedAt for a known version", () => {
    const d = run(record(), record({ publishedAt: T2 }));
    expect(lastError(d)).toBe("VersionChanged");
  });

  it("refuses a report for another package", () => {
    const d = run(record(), record({ package: "@acme/other", version: "2" }));
    expect(lastError(d)).toBe("OtherPackage");
    expect(d.state.global.versions).toHaveLength(1);
  });
});

describe("ADD_IMAGE", () => {
  it("refuses an unknown version", () => {
    expect(lastError(run(image()))).toBe("UnknownVersion");
  });

  it("adds an image", () => {
    const d = run(record(), image());
    expect(d.state.global.versions[0]?.images).toHaveLength(1);
  });

  it("leaves one image for the same tag and digest twice", () => {
    const d = run(record(), image(), image());
    expect(d.state.global.versions[0]?.images).toHaveLength(1);
    expect(lastError(d)).toBe("");
  });

  it("adds a second image for the same tag with another digest", () => {
    const d = run(record(), image(), image({ digest: DIGEST2 }));
    expect(d.state.global.versions[0]?.images.map((i) => i.digest)).toEqual([
      DIGEST1,
      DIGEST2,
    ]);
  });

  it("stores a missing size as null", () => {
    const d = run(record(), image({ sizeBytes: null }));
    expect(d.state.global.versions[0]?.images[0]?.sizeBytes).toBeNull();
  });
});

describe("ADD_INSTALLER", () => {
  it("refuses an unknown version", () => {
    expect(lastError(run(installer()))).toBe("UnknownVersion");
  });

  it("adds an installer", () => {
    const d = run(record(), installer());
    expect(d.state.global.versions[0]?.installers).toHaveLength(1);
  });

  it("leaves one installer for the same name and sha256 twice", () => {
    const d = run(record(), installer(), installer());
    expect(d.state.global.versions[0]?.installers).toHaveLength(1);
    expect(lastError(d)).toBe("");
  });

  it("refuses the same name with another sha256", () => {
    const d = run(record(), installer(), installer({ sha256: SHA256B }));
    expect(lastError(d)).toBe("InstallerReplaced");
    expect(d.state.global.versions[0]?.installers[0]?.sha256).toBe(SHA256A);
  });
});

describe("MARK_VERSION_REMOVED", () => {
  it("sets removedAt", () => {
    const d = run(
      record(),
      actions.markVersionRemoved({ version: "1.0.0", at: T2 }),
    );
    expect(d.state.global.versions[0]?.removedAt).toBe(T2);
  });

  it("keeps the first removedAt when repeated", () => {
    const d = run(
      record(),
      actions.markVersionRemoved({ version: "1.0.0", at: T2 }),
      actions.markVersionRemoved({ version: "1.0.0", at: T3 }),
    );
    expect(d.state.global.versions[0]?.removedAt).toBe(T2);
    expect(lastError(d)).toBe("");
  });

  it("refuses an unknown version", () => {
    const d = run(actions.markVersionRemoved({ version: "9", at: T2 }));
    expect(lastError(d)).toBe("UnknownVersion");
  });
});
