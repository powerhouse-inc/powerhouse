// @vitest-environment happy-dom
import type { FileNode } from "@powerhousedao/shared/document-drive";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FileContentView } from "./file-content-view.js";

const drive = vi.hoisted(() => ({ nodes: [] as FileNode[] }));

vi.mock("@powerhousedao/reactor-browser", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useNodesInSelectedDriveOrFolder: () => drive.nodes,
}));

vi.mock("@powerhousedao/design-system/connect", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  FileItem: ({ fileNode }: { fileNode: FileNode }) => (
    <div>{fileNode.name}</div>
  ),
}));

const PHONE_WIDTH = 360;
const DESKTOP_WIDTH = 1280;

function makeFiles(...names: string[]): FileNode[] {
  return names.map((name) => ({
    id: name,
    name,
    kind: "file",
    documentType: "test/invoice",
    parentFolder: null,
  }));
}

function setWindowWidth(width: number) {
  vi.stubGlobal("innerWidth", width);
}

beforeEach(() => {
  // happy-dom has no layout. Versions of react-virtual differ in whether they
  // measure the offset or the client size, and render no rows in a size of 0.
  for (const size of [
    "offsetWidth",
    "offsetHeight",
    "clientWidth",
    "clientHeight",
  ] as const) {
    vi.spyOn(HTMLElement.prototype, size, "get").mockReturnValue(400);
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([PHONE_WIDTH, 419, 420, DESKTOP_WIDTH])(
  "shows the documents in a window %i pixels wide",
  (width) => {
    setWindowWidth(width);
    drive.nodes = makeFiles("Alpha", "Beta");

    render(<FileContentView />);

    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.getByText("Beta")).toBeTruthy();
  },
);

it("shows the first document that arrives in an empty drive on a phone", () => {
  setWindowWidth(PHONE_WIDTH);
  drive.nodes = [];
  const { rerender } = render(<FileContentView />);

  drive.nodes = makeFiles("Alpha");
  rerender(<FileContentView />);

  expect(screen.getByText("Alpha")).toBeTruthy();
});

it("keeps the documents when the window narrows to a phone's width", () => {
  setWindowWidth(DESKTOP_WIDTH);
  drive.nodes = makeFiles("Alpha", "Beta");
  render(<FileContentView />);

  act(() => {
    setWindowWidth(PHONE_WIDTH);
    window.dispatchEvent(new Event("resize"));
  });

  expect(screen.getByText("Alpha")).toBeTruthy();
  expect(screen.getByText("Beta")).toBeTruthy();
});
