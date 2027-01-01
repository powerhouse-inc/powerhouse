// @vitest-environment happy-dom

import { createReactor } from "@powerhousedao/connect/store";
import type { PHStore } from "@powerhousedao/reactor-browser";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadComponent } from "../src/components/load.js";

vi.mock("@powerhousedao/connect/hooks", () => ({}));
vi.mock("@powerhousedao/connect/i18n", () => ({}));
vi.mock("@powerhousedao/connect/store", () => ({ createReactor: vi.fn() }));
vi.mock("@powerhousedao/connect/utils", () => ({
  seedPendingPgVersion: vi.fn(),
  detectReactorPgMajor: vi.fn(),
  detectMigrationMajor: vi.fn(),
}));
vi.mock("../src/load-runtime-config.js", () => ({
  loadRuntimeConfig: vi.fn(),
}));
vi.mock("@powerhousedao/reactor-browser", () => ({}));

describe("loading a local package", () => {
  const store = {} as PHStore;
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("offers a reload without starting an empty reactor when a model import fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const error = new TypeError("Importing a module script failed.");
    const { default: Loaded } = await loadComponent(
      Promise.reject(error),
      store,
    );
    render(<Loaded />);
    expect(screen.getByRole("alert").textContent).toContain(error.message);
    expect(screen.getByRole("button", { name: "Reload" })).toBeTruthy();
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("[connect:boot]"),
      error,
    );
    expect(createReactor).not.toHaveBeenCalled();
  });

  it("keeps reactor creation failures available to the stored-document error boundary", async () => {
    const error = new Error("Stored documents unavailable");
    vi.mocked(createReactor).mockRejectedValueOnce(error);
    await expect(loadComponent(undefined, store)).rejects.toBe(error);
  });
});
