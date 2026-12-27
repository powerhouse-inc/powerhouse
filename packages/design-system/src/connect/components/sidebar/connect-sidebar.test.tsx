import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectTooltipProvider } from "../tooltip/tooltip.js";
import { SidebarItem } from "./sidebar-item.js";
import type { ConnectSidebarProps } from "./sidebar.js";
import { ConnectSidebar } from "./sidebar.js";

afterEach(cleanup);

function mount(props: Partial<ConnectSidebarProps> = {}) {
  render(
    <ConnectTooltipProvider>
      <ConnectSidebar
        id="sidebar"
        address={undefined}
        onLogin={vi.fn()}
        onDisconnect={vi.fn()}
        onClickSettings={vi.fn()}
        phone="top"
        phoneTitle="Power Chat"
        {...props}
      >
        <SidebarItem title="Billing" onClick={vi.fn()} />
      </ConnectSidebar>
    </ConnectTooltipProvider>,
  );
  return document.getElementById("sidebar")!;
}
const switcher = () => screen.queryByRole("button", { name: /, switch$/ });

describe("ConnectSidebar on a phone", () => {
  it("opens the items from the title and closes with a choice", () => {
    const sidebar = mount();
    expect(sidebar.dataset.open).toBeUndefined();
    fireEvent.click(switcher()!);
    expect(sidebar.dataset.open).toBe("");
    expect(switcher()!.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Billing" }));
    expect(sidebar.dataset.open).toBeUndefined();
  });

  it("closes with Escape and beside the items", () => {
    const sidebar = mount();
    fireEvent.click(switcher()!);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(sidebar.dataset.open).toBeUndefined();
    fireEvent.click(switcher()!);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(sidebar.dataset.open).toBeUndefined();
  });

  // Placed in the page, the layer behind the items made it scroll.
  it("covers the page without making it longer", () => {
    mount();
    fireEvent.click(switcher()!);
    const behind = screen.getByRole("button", { name: "Close" });
    expect(behind.className.split(" ")).toContain("fixed");
  });

  // An app's own drawer covered them: apps stack up to 60.
  it("opens the items over whatever the app has open", () => {
    const sidebar = mount();
    expect(sidebar.className.split(" ")).toContain("max-sm:data-open:z-70!");
  });

  it("only names the page where its items show already", () => {
    mount({ phoneItems: false });
    expect(switcher()).toBeNull();
    expect(screen.getByRole("heading", { name: "Power Chat" })).toBeTruthy();
  });

  it("has no title in the dock, whose items show already", () => {
    mount({ phone: "dock" });
    expect(switcher()).toBeNull();
    expect(screen.getByRole("button", { name: "Billing" })).toBeTruthy();
  });
});

// People and tests find things by their text: a hidden copy is one too many.
it("writes no name that only a phone shows", () => {
  const sidebar = mount();
  expect(sidebar.textContent).not.toContain("Power Chat");
  expect(sidebar.textContent).not.toContain("Billing");
});

describe("ConnectSidebar's logo", () => {
  it("leads home and says when home shows", () => {
    const onClick = vi.fn();
    mount({ onClick, homeCurrent: true });
    const home = screen.getByRole("button", { name: "Home" });
    expect(home.getAttribute("aria-current")).toBe("page");
    fireEvent.click(home);
    expect(onClick).toHaveBeenCalledOnce();
  });
});
