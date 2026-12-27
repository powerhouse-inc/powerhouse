// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Account } from "./account.js";

const state = vi.hoisted(() => ({
  person: undefined as object | undefined,
  consent: true,
  cookies: { analytics: false, marketing: false, functional: true },
  logout: vi.fn(() => Promise.resolve()),
  login: vi.fn(),
}));

vi.mock("../hooks/use-person.js", () => ({ usePerson: () => state.person }));
vi.mock("../hooks/use-renown-login.js", () => ({
  useOpenRenownLogin: () => state.login,
}));
vi.mock("@powerhousedao/reactor-browser", () => ({ logout: state.logout }));
vi.mock("@powerhousedao/design-system/connect", () => ({
  ENSAvatar: () => null,
}));
vi.mock("@powerhousedao/connect/hooks", () => ({
  useAcceptedCookies: () => [
    state.cookies,
    (update: (prev: typeof state.cookies) => typeof state.cookies) => {
      state.cookies = update(state.cookies);
    },
  ],
}));
vi.mock("@powerhousedao/connect-core/plugins", () => ({
  getConnectPluginUi: () => ({ consent: state.consent }),
}));
vi.mock("@powerhousedao/connect-core/runtime-config", () => ({
  getRuntimeConfig: () => ({ connect: { app: {} } }),
}));

beforeEach(() => {
  state.person = undefined;
  state.consent = true;
  state.cookies = { analytics: false, marketing: false, functional: true };
});
afterEach(cleanup);

it("offers to sign in when signed out", () => {
  render(<Account />);
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(state.login).toHaveBeenCalled();
});

it("shows the person, their Renown page and a way to sign out", () => {
  state.person = {
    address: "0x1234567890abcdef1234567890abcdef12345678",
    name: "Ann",
    profileUrl: "https://renown.example/profile/0x1",
  };
  render(<Account />);
  expect(screen.getByText("Ann")).toBeTruthy();
  expect(screen.getByText("0x1234…5678")).toBeTruthy();
  expect(
    screen.getByRole("link", { name: "View on Renown" }).getAttribute("href"),
  ).toBe("https://renown.example/profile/0x1");
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(state.logout).toHaveBeenCalled();
});

it("changes the analytics choice and leaves the others", () => {
  render(<Account />);
  fireEvent.click(screen.getByRole("switch", { name: /Analytics cookies/ }));
  expect(state.cookies).toEqual({
    analytics: true,
    marketing: false,
    functional: true,
  });
});

it("has no analytics choice where nothing asks for consent", () => {
  state.consent = false;
  render(<Account />);
  expect(screen.queryByRole("switch")).toBeNull();
});
