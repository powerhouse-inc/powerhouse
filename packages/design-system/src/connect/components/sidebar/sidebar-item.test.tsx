import { render, screen } from "@testing-library/react";
import { Box } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { ConnectTooltipProvider } from "../tooltip/tooltip.js";
import { SidebarItem } from "./sidebar-item.js";

const inSidebar = (item: React.ReactNode) =>
  render(<ConnectTooltipProvider>{item}</ConnectTooltipProvider>);

describe("SidebarItem", () => {
  // The strip shows only an icon, so the name and description come from props.
  it("names a link by its title and describes it by its description", () => {
    inSidebar(
      <SidebarItem
        title="Inventory"
        description="Stock across warehouses"
        href="/inventory"
        icon={<Box />}
      />,
    );
    const link = screen.getByRole("link", { name: "Inventory" });
    expect(link.getAttribute("aria-description")).toBe(
      "Stock across warehouses",
    );
  });

  it("shows a badge's count on the icon, marks the item unread and says what it means", () => {
    const { container } = inSidebar(
      <SidebarItem
        title="Inventory"
        href="/inventory"
        icon={<Box />}
        badge={{ count: 3, unread: true, label: "3 mentions" }}
      />,
    );
    expect(
      screen.getByRole("link", { name: "Inventory, 3 mentions" }),
    ).toBeTruthy();
    expect(
      container.querySelector("[data-slot=drive-badge]")?.textContent,
    ).toBe("3");
    expect(container.querySelector("[data-slot=unread-mark]")).not.toBeNull();
  });

  // As Discord marks a server: a bar at the strip's edge, no number.
  it("marks an unread item at the strip's edge when there is no count", () => {
    const { container } = inSidebar(
      <SidebarItem title="Inventory" href="/i" badge={{ unread: true }} />,
    );
    expect(
      screen.getByRole("link", { name: "Inventory, unread" }),
    ).toBeTruthy();
    expect(container.querySelector("[data-slot=unread-mark]")).not.toBeNull();
    expect(
      container.querySelector("[data-slot=drive-badge]")?.textContent ?? "",
    ).toBe("");
  });

  // A flex row shrinks its items: with many drives the icons became specks.
  it("keeps its size in a phone's row", () => {
    inSidebar(<SidebarItem title="Inventory" href="/i" icon={<Box />} />);
    expect(screen.getByRole("link", { name: "Inventory" }).className).toContain(
      "max-sm:shrink-0",
    );
  });

  it("brings the open item into view, and only that one", () => {
    const scrolled: (string | null)[] = [];
    // jsdom has none
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.getAttribute("aria-label"));
    };
    try {
      inSidebar(
        <>
          <SidebarItem title="Inventory" href="/i" />
          <SidebarItem title="Billing" href="/b" aria-current="page" />
        </>,
      );
      expect(scrolled).toEqual(["Billing"]);
    } finally {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  it("doesn't mark the item that is open", () => {
    const { container } = inSidebar(
      <SidebarItem title="Inventory" active badge={{ unread: true }} />,
    );
    expect(container.querySelector("[data-slot=unread-mark]")).toBeNull();
  });

  it("is a button when it only takes clicks, named without its fallback letter", () => {
    inSidebar(<SidebarItem title="Forecasts" onClick={vi.fn()} />);
    const button = screen.getByRole("button", { name: "Forecasts" });
    expect(button.getAttribute("type")).toBe("button");
    expect(button.querySelector("[aria-hidden]")?.textContent).toBe("F");
  });
});
