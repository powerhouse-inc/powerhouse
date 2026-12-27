// @vitest-environment happy-dom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveLauncher } from "./drive-launcher.js";
import type * as DriveOrderModule from "./drive-order.js";

const mocks = vi.hoisted(() => ({
  setDriveOrder: vi.fn(),
  open: vi.fn(),
  showPHModal: vi.fn(),
  ask: vi.fn(),
  canRemove: true,
}));
vi.mock("./drive-order.js", async (importOriginal) => ({
  ...(await importOriginal<typeof DriveOrderModule>()),
  setDriveOrder: mocks.setDriveOrder,
}));
vi.mock("@powerhousedao/connect/services", () => ({ toast: vi.fn() }));
vi.mock("../drive-removal.js", () => ({
  useDriveRemoval: () => ({
    canRemove: mocks.canRemove,
    isRemoving: false,
    ask: mocks.ask,
    dialog: null,
  }),
}));
vi.mock("@powerhousedao/reactor-browser", () => ({
  makeDriveSlug: (drive: { header: { id: string } }) => drive.header.id,
  setSelectedDrive: mocks.open,
  showPHModal: mocks.showPHModal,
  useLinkProps: () => ({ href: "/d/x" }),
  useSelectedDriveSafe: () => [undefined],
}));

const drives = ["a", "b", "c"].map((id) => ({ header: { id } })) as never[];
const followed = vi.fn();

// Slots of 100 px side by side, in the order of the page.
beforeEach(() => {
  vi.clearAllMocks();
  mocks.canRemove = true;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      const slot = this.closest("[data-drive-id]");
      const index = slot ? [...slot.parentElement!.children].indexOf(slot) : 0;
      const isTile = slot?.firstElementChild === this;
      const moved = isTile
        ? Number(
            /translate3d\((-?[\d.]+)px/.exec(this.style.transform)?.[1] ?? 0,
          )
        : 0;
      return new DOMRect(index * 100 + moved, 0, 100, 100);
    },
  );
  render(
    <DriveLauncher drives={drives}>
      {(drive) => (
        <a
          href="/d"
          onClick={(event) => {
            event.preventDefault();
            followed();
          }}
        >
          {drive.header.id}
        </a>
      )}
    </DriveLauncher>,
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const tile = (id: string) => screen.getByRole("link", { name: id });
const shown = () => screen.getAllByRole("link").map((a) => a.textContent);
const pointer = (
  type: string,
  target: Element | Window,
  x: number,
  kind: string,
) =>
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        isPrimary: true,
        button: 0,
        pointerType: kind,
        clientX: x,
        clientY: 50,
      }),
    );
  });
const frame = () =>
  act(
    () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );

describe("arranging drives", () => {
  it("drags the last to the front, saves the order once, and opens nothing", async () => {
    pointer("pointerdown", tile("c"), 250, "mouse");
    pointer("pointermove", window, 40, "mouse");
    await frame();
    await waitFor(() => expect(shown()).toEqual(["c", "a", "b"]));
    expect(mocks.setDriveOrder).not.toHaveBeenCalled();

    pointer("pointerup", window, 40, "mouse");
    fireEvent.click(tile("c"));
    expect(mocks.setDriveOrder.mock.calls).toEqual([[["c", "a", "b"]]]);
    expect(followed).not.toHaveBeenCalled();
  });

  it("sorts in a flick that ends before the next frame", () => {
    pointer("pointerdown", tile("a"), 50, "mouse");
    pointer("pointermove", window, 270, "mouse");
    pointer("pointerup", window, 270, "mouse");
    expect(mocks.setDriveOrder.mock.calls).toEqual([[["b", "c", "a"]]]);
  });

  it("goes back on Escape", async () => {
    pointer("pointerdown", tile("c"), 250, "mouse");
    pointer("pointermove", window, 40, "mouse");
    await waitFor(() => expect(shown()).toEqual(["c", "a", "b"]));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(shown()).toEqual(["a", "b", "c"]);
    expect(mocks.setDriveOrder).not.toHaveBeenCalled();
  });

  it("still opens a drive on a plain click", () => {
    pointer("pointerdown", tile("a"), 50, "mouse");
    pointer("pointerup", window, 51, "mouse");
    fireEvent.click(tile("a"));
    expect(followed).toHaveBeenCalledTimes(1);
  });

  it("leaves a swipe to the page\x27s scrolling", () => {
    vi.useFakeTimers();
    pointer("pointerdown", tile("a"), 50, "touch");
    pointer("pointermove", window, 80, "touch");
    act(() => vi.advanceTimersByTime(1000));
    pointer("pointerup", window, 80, "touch");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(mocks.setDriveOrder).not.toHaveBeenCalled();
  });

  it("opens the menu when a finger holds a tile and lets go", async () => {
    vi.useFakeTimers();
    pointer("pointerdown", tile("b"), 150, "touch");
    act(() => vi.advanceTimersByTime(500));
    vi.useRealTimers();
    pointer("pointerup", window, 150, "touch");
    expect(
      await screen.findByRole("menu", undefined, { timeout: 5000 }),
    ).toBeTruthy();
  });
});

describe("a drive\x27s menu", () => {
  const openMenu = async (id: string) => {
    fireEvent.contextMenu(tile(id), { clientX: 10, clientY: 10 });
    await screen.findByRole("menu", undefined, { timeout: 5000 });
  };
  const item = (name: string) => screen.getByRole("menuitem", { name });

  it("moves a drive to the first position", async () => {
    await openMenu("c");
    fireEvent.click(item("Move to first position"));
    expect(mocks.setDriveOrder).toHaveBeenCalledWith(["c", "a", "b"]);
  });

  it("does not offer to move the first further to the front", async () => {
    await openMenu("a");
    expect(item("Move left").hasAttribute("data-disabled")).toBe(true);
    expect(item("Move right").hasAttribute("data-disabled")).toBe(false);
  });

  it("opens the drive, its settings, and asks before removing it", async () => {
    await openMenu("b");
    fireEvent.click(item("Open"));
    expect(mocks.open).toHaveBeenCalledWith(drives[1]);
    await openMenu("b");
    fireEvent.click(item("Drive settings…"));
    expect(mocks.showPHModal).toHaveBeenCalledWith({
      type: "driveSettings",
      driveId: "b",
    });
    await openMenu("b");
    fireEvent.click(item("Remove from this browser…"));
    expect(mocks.ask).toHaveBeenCalled();
  });

  it("has no Remove where the drive cannot be removed", async () => {
    mocks.canRemove = false;
    await openMenu("b");
    expect(screen.queryByRole("menuitem", { name: /Remove/ })).toBeNull();
  });
});
