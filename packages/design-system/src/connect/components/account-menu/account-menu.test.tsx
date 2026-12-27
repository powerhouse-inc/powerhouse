import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountMenuProps } from "./account-menu.js";
import { AccountMenu } from "./account-menu.js";

const address = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";
let phone = false;

beforeEach(() => {
  phone = false;
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: media.includes("40rem") && phone,
    media,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(props: Partial<AccountMenuProps> = {}) {
  const calls = {
    onLogin: vi.fn(),
    onDisconnect: vi.fn(),
    onClickSettings: vi.fn((event: React.MouseEvent) => event.preventDefault()),
  };
  render(
    <AccountMenu
      address={undefined}
      settingsHref="/settings"
      {...calls}
      {...props}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Open Account" }));
  return calls;
}

describe.each([
  ["beside the page", false],
  ["on a phone", true],
])("AccountMenu %s", (_, isPhone) => {
  beforeEach(() => {
    phone = isPhone;
  });

  it("offers to sign in, not out, while signed out", () => {
    const { onLogin } = open();
    expect(screen.queryByText("Sign out")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Sign in with Renown" }),
    );
    expect(onLogin).toHaveBeenCalledOnce();
    expect(screen.queryByText("You are not signed in")).toBeNull();
  });

  it("shows the person, their Renown profile and the way out", () => {
    const { onDisconnect } = open({
      address,
      ensName: "Ada",
      profileUrl: "https://renown.example/ada",
    });
    expect(screen.getByText("Ada")).toBeTruthy();
    const [profile] = screen.getAllByRole("link", { name: /Renown/ });
    expect(profile.getAttribute("href")).toBe("https://renown.example/ada");
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(onDisconnect).toHaveBeenCalledOnce();
  });

  it("names a person without a name by their address", () => {
    open({ address });
    expect(screen.getAllByText("0xd8dA…6045").length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: /Renown/ })).toBeNull();
  });

  it("links to settings and closes", () => {
    const { onClickSettings } = open();
    const link = screen.getByRole("link", { name: "Settings" });
    expect(link.getAttribute("href")).toBe("/settings");
    fireEvent.click(link);
    expect(onClickSettings).toHaveBeenCalledOnce();
    expect(screen.queryByRole("link", { name: "Settings" })).toBeNull();
  });
});
