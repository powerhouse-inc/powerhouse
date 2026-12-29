// @vitest-environment happy-dom

import type { EditorModule } from "@powerhousedao/shared/document-model";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAppDriveBadge } from "./drive-badge.js";

vi.mock(
  "@powerhousedao/connect/utils",
  () => import("../utils/drive-badge-total.js"),
);

const drive = {
  header: { id: "d1", name: "Team chat", meta: { preferredEditor: "chat" } },
  state: { global: { name: "Team chat" } },
} as never;

const app = (useDriveBadge?: EditorModule["useDriveBadge"]): EditorModule => ({
  Component: () => null,
  documentTypes: ["powerhouse/document-drive"],
  config: { id: "chat", name: "Chat" },
  useDriveBadge,
});

function Item({ module }: { module: EditorModule | undefined }) {
  const { badge, probe } = useAppDriveBadge(drive, module);
  return (
    <>
      <span data-testid="badge">{JSON.stringify(badge)}</span>
      {probe}
    </>
  );
}
const shown = (): unknown =>
  JSON.parse(screen.getByTestId("badge").textContent!);

afterEach(() => vi.restoreAllMocks());

describe("useAppDriveBadge", () => {
  it("gives the drive the badge its app's hook returns, for that drive", () => {
    const hook = vi.fn(() => ({ count: 2, unread: true, label: "2 mentions" }));
    render(<Item module={app(hook)} />);
    expect(shown()).toEqual({ count: 2, unread: true, label: "2 mentions" });
    expect(hook).toHaveBeenCalledWith(drive);
  });

  it("shows no badge when the app has no hook, or there is no app", () => {
    const { rerender } = render(<Item module={app()} />);
    expect(shown()).toBeNull();
    rerender(<Item module={undefined} />);
    expect(shown()).toBeNull();
  });

  it("shows no badge for a zero count that isn't unread", () => {
    render(<Item module={app(() => ({ count: 0, unread: false }))} />);
    expect(shown()).toBeNull();
  });

  it("follows the hook as its badge changes", () => {
    let count = 1;
    const module = app(() => ({ count }));
    const { rerender } = render(<Item module={module} />);
    expect(shown()).toEqual({ count: 1 });
    count = 4;
    rerender(<Item module={module} />);
    expect(shown()).toEqual({ count: 4 });
    count = 0;
    rerender(<Item module={module} />);
    expect(shown()).toBeNull();
  });

  // A package's bug must not take Connect's home page or sidebar down with it.
  it("shows no badge, and keeps the item, when the app's hook throws", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <Item
        module={app(() => {
          throw new Error("offline");
        })}
      />,
    );
    expect(shown()).toBeNull();
  });

  it("drops the badge when the drive's app changes to one without a hook", () => {
    const { rerender } = render(<Item module={app(() => ({ count: 3 }))} />);
    expect(shown()).toEqual({ count: 3 });
    rerender(<Item module={app()} />);
    expect(shown()).toBeNull();
  });
});
