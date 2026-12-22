// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { followThemeOnPage } from "./page-color.js";

const root = document.documentElement;
const themeColor = () =>
  document.head
    .querySelector('meta[name="theme-color"]')
    ?.getAttribute("content");
let stop: () => void;

beforeEach(() => {
  document.head.innerHTML = `<style>
    :root { --background: rgb(252, 252, 252); }
    :root.dark { --background: rgb(21, 24, 25); }
  </style>`;
  root.className = "";
  stop = () => {};
});
afterEach(() => {
  stop();
  root.removeAttribute("style");
});

it("gives the phone's bars and the page the theme's background", async () => {
  stop = followThemeOnPage();
  expect(themeColor()).toBe("rgb(252, 252, 252)");
  expect(root.style.backgroundColor).toBe("rgb(252, 252, 252)");
  root.classList.add("dark");
  await vi.waitFor(() => expect(themeColor()).toBe("rgb(21, 24, 25)"));
  expect(root.style.backgroundColor).toBe("rgb(21, 24, 25)");
});

it("uses the one theme-color tag the boot script left", async () => {
  document.head.insertAdjacentHTML(
    "beforeend",
    '<meta name="theme-color" content="#151819">',
  );
  stop = followThemeOnPage();
  root.classList.add("dark");
  await vi.waitFor(() => expect(themeColor()).toBe("rgb(21, 24, 25)"));
  expect(document.querySelectorAll('meta[name="theme-color"]')).toHaveLength(1);
});

it("leaves the page alone without a theme background", () => {
  document.head.innerHTML = "";
  stop = followThemeOnPage();
  expect(themeColor()).toBeUndefined();
  expect(root.style.backgroundColor).toBe("");
});
