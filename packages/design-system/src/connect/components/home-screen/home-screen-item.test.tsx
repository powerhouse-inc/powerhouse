import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HomeScreenAddDriveItem } from "./home-screen-add-drive-item.js";
import { HomeScreenItem } from "./home-screen-item.js";

const glyph = <svg data-testid="glyph" width={32} height={32} />;
// The box that holds the icon is the glyph's parent.
const iconBox = () => screen.getByTestId("glyph").parentElement!;

describe("HomeScreenItem", () => {
  it("renders today's tile at the default size", () => {
    render(<HomeScreenItem title="Finance" icon={glyph} href="/finance" />);
    const tile = screen.getByRole("link", { name: "Finance" });
    expect(tile.className).toContain("h-24");
    expect(tile.className).toContain("w-40");
    expect(iconBox().className).not.toMatch(/(^|\s)size-/);
  });

  it("sizes the icon box for medium", () => {
    render(<HomeScreenItem title="Finance" icon={glyph} size="medium" />);
    expect(iconBox().className.split(" ")).toEqual(
      expect.arrayContaining(["size-12", "sm:size-16"]),
    );
  });

  it("sizes the icon box for large, by screen width", () => {
    render(<HomeScreenItem title="Finance" icon={glyph} size="large" />);
    expect(iconBox().className.split(" ")).toEqual(
      expect.arrayContaining(["size-16", "sm:size-24", "lg:size-32"]),
    );
  });

  // Built-in glyphs (the design system's Icon) size themselves with inline
  // styles, which only an !important class outranks.
  it("scales a built-in glyph to fill the box at large, over its inline size", () => {
    render(
      <HomeScreenItem
        title="Finance"
        size="large"
        icon={<svg data-testid="glyph" style={{ width: 32, height: 32 }} />}
      />,
    );
    expect(iconBox().className.split(" ")).toContain("*:size-full!");
  });

  it("drops the fixed tile height at medium and large", () => {
    render(
      <HomeScreenItem title="Finance" href="/f" icon={glyph} size="large" />,
    );
    expect(
      screen.getByRole("link", { name: "Finance" }).className,
    ).not.toContain("h-24");
  });

  it("lets a name wrap onto two lines at medium and large, and truncates at small", () => {
    const { rerender } = render(
      <HomeScreenItem title="Create New Drive" size="large" />,
    );
    const title = () =>
      screen.getByRole("heading", { name: "Create New Drive" });
    expect(title().className).toContain("line-clamp-2");
    expect(title().className).not.toContain("truncate");
    rerender(<HomeScreenItem title="Create New Drive" />);
    expect(title().className).toContain("truncate");
  });

  it("shows the description only when one is given", () => {
    const { rerender } = render(
      <HomeScreenItem title="Finance" description="Drive Explorer App" />,
    );
    expect(screen.getByText("Drive Explorer App")).toBeTruthy();
    rerender(<HomeScreenItem title="Finance" />);
    expect(screen.queryByText("Drive Explorer App")).toBeNull();
  });
});

describe("HomeScreenAddDriveItem", () => {
  it("keeps today's plus glyph at the default size", () => {
    const { container } = render(<HomeScreenAddDriveItem />);
    expect(container.querySelector(".border-dashed")).toBeNull();
  });

  it.each(["medium", "large"] as const)(
    "scales the plus with the square at %s, over the glyph's inline size",
    (size) => {
      const { container } = render(<HomeScreenAddDriveItem size={size} />);
      const square = container.querySelector(".border-dashed")!;
      expect(square.className.split(" ")).toContain("*:size-1/3!");
    },
  );

  it.each(["medium", "large"] as const)(
    "shows a dashed square the size of a drive icon at %s",
    (size) => {
      const { container } = render(<HomeScreenAddDriveItem size={size} />);
      expect(container.querySelector(".border-dashed")).not.toBeNull();
    },
  );
});
