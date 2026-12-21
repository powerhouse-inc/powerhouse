import { describe, expect, it } from "vitest";
import { isPackageEntry, isPinnedPackagePath } from "./cdn-routes.js";

describe("the package files the service worker caches from the registry CDN", () => {
  it.each([
    "/-/cdn/@powerhousedao/invoice@2.0.4/browser/index.js",
    "/-/cdn/@powerhousedao/knowledge-note@1.0.54-dev.72/style.css",
    "/-/cdn/atelier@1.0.12/package.json",
    // A registry served under a path of its own.
    "/registry/-/cdn/atelier@1.0.12/browser/index.js",
  ])("%s names one exact version, whose files never change", (path) => {
    expect(isPinnedPackagePath(path)).toBe(true);
  });

  it.each([
    // A tag moves on to each new build: a cached copy goes stale.
    "/-/cdn/@powerhousedao/invoice@latest/browser/index.js",
    "/-/cdn/atelier@next/package.json",
    // No version at all is the latest, too.
    "/-/cdn/@powerhousedao/invoice/browser/index.js",
    "/-/cdn/atelier/style.css",
  ])("%s names no exact version", (path) => {
    expect(isPinnedPackagePath(path)).toBe(false);
  });

  it("knows the entry points Connect imports by the package's address", () => {
    for (const file of ["browser/index.js", "style.css", "package.json"]) {
      expect(isPackageEntry(`/-/cdn/atelier@latest/${file}`)).toBe(true);
    }
    // A content-hashed chunk an entry point imports is not one.
    expect(
      isPackageEntry("/-/cdn/atelier@latest/browser/editor-CMxqbmPX.js"),
    ).toBe(false);
    expect(isPackageEntry("/assets/index.js")).toBe(false);
  });
});
