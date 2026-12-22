// @vitest-environment happy-dom
import type { EditorModule } from "@powerhousedao/shared/document-model";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BadgeTotal, titleWithBadge } from "./badge-total.js";
import { useAppDriveBadge } from "../generic/drive-badge.js";

vi.mock(
  "@powerhousedao/connect/utils",
  () => import("../utils/drive-badge-total.js"),
);

const setAppBadge = vi.fn((_count: number) => Promise.resolve());
const clearAppBadge = vi.fn(() => Promise.resolve());

beforeEach(() => {
  Object.assign(navigator, { setAppBadge, clearAppBadge });
  document.title = "Chat · Connect";
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const app = (badge: { count?: number; unread?: boolean }): EditorModule => ({
  Component: () => null,
  documentTypes: ["powerhouse/document-drive"],
  config: { id: "chat", name: "Chat" },
  useDriveBadge: () => badge,
});

function Item(props: { id: string; count?: number; unread?: boolean }) {
  const { id, ...badge } = props;
  const drive = { header: { id } } as never;
  return useAppDriveBadge(drive, app(badge)).probe;
}

describe("the badge total", () => {
  it("adds up the drives, and counts one shown twice once", async () => {
    render(
      <>
        <BadgeTotal />
        <Item id="d1" count={2} />
        <Item id="d1" count={2} />
        <Item id="d2" count={3} />
        <Item id="d3" unread />
      </>,
    );
    await waitFor(() => expect(document.title).toBe("(5) Chat · Connect"));
    expect(setAppBadge).toHaveBeenLastCalledWith(5);
  });

  it("drops a drive that is gone, and clears the icon at zero", async () => {
    const { rerender } = render(
      <>
        <BadgeTotal />
        <Item id="d1" count={2} />
      </>,
    );
    await waitFor(() => expect(document.title).toBe("(2) Chat · Connect"));
    clearAppBadge.mockClear();
    rerender(<BadgeTotal />);
    await waitFor(() => expect(document.title).toBe("Chat · Connect"));
    expect(clearAppBadge).toHaveBeenCalled();
  });

  it("stays in front as pages change the title", async () => {
    render(
      <>
        <BadgeTotal />
        <Item id="d1" count={1} />
      </>,
    );
    await waitFor(() => expect(document.title).toBe("(1) Chat · Connect"));
    document.title = "Settings · Connect";
    await waitFor(() => expect(document.title).toBe("(1) Settings · Connect"));
  });

  it("works without app badges in the browser", async () => {
    Object.assign(navigator, {
      setAppBadge: undefined,
      clearAppBadge: undefined,
    });
    render(
      <>
        <BadgeTotal />
        <Item id="d1" count={1} />
      </>,
    );
    await waitFor(() => expect(document.title).toBe("(1) Chat · Connect"));
  });
});

it("writes the count before the title, 99+ at most", () => {
  expect(titleWithBadge("Chat", 0)).toBe("Chat");
  expect(titleWithBadge("(3) Chat", 0)).toBe("Chat");
  expect(titleWithBadge("(3) Chat", 4)).toBe("(4) Chat");
  expect(titleWithBadge("(99+) Chat", 100)).toBe("(99+) Chat");
  // A drive's own name may start with a number in brackets.
  expect(titleWithBadge("(2024) Plans", 1)).toBe("(1) (2024) Plans");
});
