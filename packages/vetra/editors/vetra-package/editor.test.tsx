import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Editor from "./editor.js";
import { PackageGithubSlotProvider } from "./github-slot.js";
import * as entry from "./index.js";

// What the host passes the editor: the package document and its dispatch.
let hosted: [unknown, unknown] = [undefined, undefined];
const setPackage = (value: unknown[]) => {
  hosted = value as [unknown, unknown];
};
// A document always has a header; the fixtures below give only its state.
const props = () => ({
  document: { header: { id: "pkg-test" }, ...(hosted[0] as object) } as never,
  dispatch: hosted[1] as never,
});

vi.mock("@powerhousedao/design-system/connect", () => ({
  DocumentToolbar: () => null,
}));

const drive = vi.hoisted(() => ({
  renameDriveNode: vi.fn(),
  useSelectedDriveId: vi.fn(),
}));

vi.mock("@powerhousedao/reactor-browser", () => ({
  useSetPHDocumentEditorConfig: vi.fn(),
  renameDriveNode: drive.renameDriveNode,
  useSelectedDriveId: drive.useSelectedDriveId,
}));

describe("VetraPackage Editor", () => {
  let mockDispatch: (...args: any[]) => any;

  beforeEach(() => {
    mockDispatch = vi.fn();
    drive.renameDriveNode.mockReset().mockResolvedValue(undefined);
    drive.useSelectedDriveId.mockReset().mockReturnValue(undefined);
    setPackage([
      {
        state: {
          global: {
            name: null,
            description: null,
            category: null,
            author: {
              name: null,
              website: null,
            },
            keywords: [],
            githubUrl: null,
            npmUrl: null,
          },
        },
      },
      mockDispatch,
    ] as any);
  });

  describe("Core Rendering", () => {
    it("should render all main form sections and labels", () => {
      render(<Editor {...props()} />);

      expect(screen.getByText("Name")).toBeInTheDocument();
      expect(screen.getByText("Description")).toBeInTheDocument();
      expect(screen.getByText("Category")).toBeInTheDocument();
      expect(screen.getByText("Publisher")).toBeInTheDocument();
      expect(screen.getByText("Publisher URL")).toBeInTheDocument();
      expect(screen.getByText("Keywords")).toBeInTheDocument();
      expect(screen.getByText("Github Repository")).toBeInTheDocument();
      expect(screen.getByText("NPM-package")).toBeInTheDocument();
    });
  });

  describe("Initial Data Display", () => {
    it("should display existing package data when document has values", () => {
      setPackage([
        {
          state: {
            global: {
              name: "test-package",
              description: "A test package",
              category: "Productivity",
              author: {
                name: "John Doe",
                website: "https://johndoe.com",
              },
              keywords: [
                { id: "kw-1", label: "react" },
                { id: "kw-2", label: "typescript" },
              ],
              githubUrl: "https://github.com/test/package",
              npmUrl: "https://npmjs.com/package/test",
            },
          },
        },
        mockDispatch,
      ] as any);

      render(<Editor {...props()} />);

      expect(screen.getByDisplayValue("test-package")).toBeInTheDocument();
      expect(screen.getByDisplayValue("A test package")).toBeInTheDocument();
      expect(screen.getByDisplayValue("Productivity")).toBeInTheDocument();
      expect(screen.getByDisplayValue("John Doe")).toBeInTheDocument();
      expect(
        screen.getByDisplayValue("https://johndoe.com"),
      ).toBeInTheDocument();
      expect(screen.getByText("react")).toBeInTheDocument();
      expect(screen.getByText("typescript")).toBeInTheDocument();
      expect(
        screen.getByDisplayValue("https://github.com/test/package"),
      ).toBeInTheDocument();
      expect(
        screen.getByDisplayValue("https://npmjs.com/package/test"),
      ).toBeInTheDocument();
    });
  });

  describe("Text Input Fields - Dispatch Verification", () => {
    it("should dispatch setPackageName when name changes", async () => {
      const user = userEvent.setup();
      render(<Editor {...props()} />);

      const nameInput = screen.getByLabelText("Name");
      await user.type(nameInput, "new-package");

      await waitFor(
        () => {
          expect(mockDispatch).toHaveBeenCalledWith(
            expect.objectContaining({
              type: "SET_PACKAGE_NAME",
              input: { name: "new-package" },
            }),
          );
        },
        { timeout: 500 },
      );
    });

    it("should dispatch setPackageDescription when description changes", async () => {
      const user = userEvent.setup();
      render(<Editor {...props()} />);

      const descriptionInput = screen.getByLabelText("Description");
      await user.type(descriptionInput, "New description");

      await waitFor(
        () => {
          expect(mockDispatch).toHaveBeenCalledWith(
            expect.objectContaining({
              type: "SET_PACKAGE_DESCRIPTION",
              input: { description: "New description" },
            }),
          );
        },
        { timeout: 500 },
      );
    });

    it("should dispatch setPackageAuthorName when publisher changes", async () => {
      const user = userEvent.setup();
      render(<Editor {...props()} />);

      const publisherInput = screen.getByLabelText("Publisher");
      await user.type(publisherInput, "Acme Corp");

      await waitFor(
        () => {
          expect(mockDispatch).toHaveBeenCalledWith(
            expect.objectContaining({
              type: "SET_PACKAGE_AUTHOR_NAME",
              input: { name: "Acme Corp" },
            }),
          );
        },
        { timeout: 500 },
      );
    });

    it("should dispatch setPackageAuthorWebsite when publisher URL changes", async () => {
      const user = userEvent.setup();
      render(<Editor {...props()} />);

      const publisherUrlInput = screen.getByLabelText("Publisher URL");
      await user.type(publisherUrlInput, "https://acme.com");

      await waitFor(
        () => {
          expect(mockDispatch).toHaveBeenCalledWith(
            expect.objectContaining({
              type: "SET_PACKAGE_AUTHOR_WEBSITE",
              input: { website: "https://acme.com" },
            }),
          );
        },
        { timeout: 500 },
      );
    });

    it("should dispatch setPackageGithubUrl when Github repository changes", async () => {
      const user = userEvent.setup();
      render(<Editor {...props()} />);

      const githubInput = screen.getByLabelText("Github Repository");
      await user.type(githubInput, "https://github.com/acme/test");

      await waitFor(
        () => {
          expect(mockDispatch).toHaveBeenCalledWith(
            expect.objectContaining({
              type: "SET_PACKAGE_GITHUB_URL",
              input: { url: "https://github.com/acme/test" },
            }),
          );
        },
        { timeout: 500 },
      );
    });

    it("should dispatch setPackageNpmUrl when NPM package changes", async () => {
      const user = userEvent.setup();
      render(<Editor {...props()} />);

      const npmInput = screen.getByLabelText("NPM-package");
      await user.type(npmInput, "https://npmjs.com/package/acme");

      await waitFor(
        () => {
          expect(mockDispatch).toHaveBeenCalledWith(
            expect.objectContaining({
              type: "SET_PACKAGE_NPM_URL",
              input: { url: "https://npmjs.com/package/acme" },
            }),
          );
        },
        { timeout: 500 },
      );
    });
  });

  describe("Conditional Dispatch Logic", () => {
    it("should dispatch when clearing a non-empty field", async () => {
      setPackage([
        {
          state: {
            global: {
              name: "existing-package",
              description: null,
              category: null,
              author: { name: null, website: null },
              keywords: [],
              githubUrl: null,
              npmUrl: null,
            },
          },
        },
        mockDispatch,
      ] as any);

      const user = userEvent.setup();
      render(<Editor {...props()} />);

      const nameInput = screen.getByLabelText("Name");
      await user.clear(nameInput);

      await waitFor(
        () => {
          expect(mockDispatch).toHaveBeenCalledWith(
            expect.objectContaining({
              type: "SET_PACKAGE_NAME",
              input: { name: "" },
            }),
          );
        },
        { timeout: 500 },
      );
    });

    it("should NOT dispatch when typing identical value without clearing", async () => {
      setPackage([
        {
          state: {
            global: {
              name: "test",
              description: null,
              category: null,
              author: { name: null, website: null },
              keywords: [],
              githubUrl: null,
              npmUrl: null,
            },
          },
        },
        mockDispatch,
      ] as any);

      const user = userEvent.setup();
      render(<Editor {...props()} />);

      const nameInput = screen.getByLabelText("Name");
      // Simulate user selecting all text and typing the same value
      await user.tripleClick(nameInput); // Select all
      await user.type(nameInput, "test");

      await waitFor(() => {
        expect(mockDispatch).not.toHaveBeenCalled();
      });
    });

    it("should NOT dispatch when both old and new values are empty", async () => {
      const user = userEvent.setup();
      render(<Editor {...props()} />);

      const nameInput = screen.getByLabelText("Name");
      await user.click(nameInput);
      await user.tab(); // Focus and blur without typing

      await waitFor(() => {
        expect(mockDispatch).not.toHaveBeenCalled();
      });
    });
  });

  describe("Category Selection", () => {
    it("should dispatch category change immediately (no debounce)", async () => {
      const user = userEvent.setup();
      render(<Editor {...props()} />);

      const categorySelect = screen.getByLabelText("Category");
      await user.selectOptions(categorySelect, "Productivity");

      // Should dispatch immediately without waiting for debounce
      expect(mockDispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "SET_PACKAGE_CATEGORY",
          input: { category: "Productivity" },
        }),
      );
    });
  });

  describe("Debounce Behavior", () => {
    it("should debounce text input changes (300ms delay)", async () => {
      const user = userEvent.setup();
      render(<Editor {...props()} />);

      const nameInput = screen.getByLabelText("Name");

      // Type multiple characters quickly
      await user.type(nameInput, "test");

      // Should not dispatch immediately
      expect(mockDispatch).not.toHaveBeenCalled();

      // Should dispatch after debounce delay
      await waitFor(
        () => {
          expect(mockDispatch).toHaveBeenCalledWith(
            expect.objectContaining({
              type: "SET_PACKAGE_NAME",
              input: { name: "test" },
            }),
          );
        },
        { timeout: 500 },
      );
    });
  });

  describe("Keywords Management", () => {
    it("should add keyword on Enter with valid input", async () => {
      const user = userEvent.setup();
      render(<Editor {...props()} />);

      const keywordInput = screen.getByPlaceholderText(
        "Type a keyword and press Enter",
      );
      await user.type(keywordInput, "react{Enter}");

      expect(screen.getByText("react")).toBeInTheDocument();
      expect(mockDispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "ADD_PACKAGE_KEYWORD",
          input: expect.objectContaining({
            label: "react",
          }),
        }),
      );
    });

    it("should NOT add empty or whitespace-only keyword", async () => {
      const user = userEvent.setup();
      render(<Editor {...props()} />);

      const keywordInput = screen.getByPlaceholderText(
        "Type a keyword and press Enter",
      );

      // Try to add empty keyword
      await user.type(keywordInput, "{Enter}");
      expect(mockDispatch).not.toHaveBeenCalled();

      // Try to add whitespace-only keyword
      await user.type(keywordInput, "   {Enter}");
      expect(mockDispatch).not.toHaveBeenCalled();
    });

    it("should display keywords and allow removal", async () => {
      setPackage([
        {
          state: {
            global: {
              name: null,
              description: null,
              category: null,
              author: { name: null, website: null },
              keywords: [
                { id: "kw-1", label: "react" },
                { id: "kw-2", label: "typescript" },
              ],
              githubUrl: null,
              npmUrl: null,
            },
          },
        },
        mockDispatch,
      ] as any);

      const user = userEvent.setup();
      render(<Editor {...props()} />);

      expect(screen.getByText("react")).toBeInTheDocument();
      expect(screen.getByText("typescript")).toBeInTheDocument();

      // Find and click the remove button for "react"
      const reactKeyword = screen.getByText("react").closest("span");
      const removeButton = reactKeyword?.querySelector("button");
      if (removeButton) {
        await user.click(removeButton);
      }

      expect(mockDispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "REMOVE_PACKAGE_KEYWORD",
          input: { id: "kw-1" },
        }),
      );
    });

    it("should dispatch addKeyword action with correct payload", async () => {
      const user = userEvent.setup();
      render(<Editor {...props()} />);

      // Add keyword
      const keywordInput = screen.getByPlaceholderText(
        "Type a keyword and press Enter",
      );
      await user.type(keywordInput, "testing{Enter}");

      expect(mockDispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "ADD_PACKAGE_KEYWORD",
          input: expect.objectContaining({
            label: "testing",
            id: expect.any(String),
          }),
        }),
      );
    });
  });

  describe("Following the document", () => {
    const doc = (global: Record<string, unknown> = {}) => ({
      header: { id: "pkg-1" },
      state: {
        global: {
          name: null,
          description: null,
          category: null,
          author: { name: null, website: null },
          keywords: [],
          githubUrl: null,
          npmUrl: null,
          ...global,
        },
      },
    });
    const settle = (ms = 400) => new Promise((r) => setTimeout(r, ms));

    it("shows values written elsewhere while a field is not being edited", () => {
      setPackage([doc(), mockDispatch]);
      const { rerender } = render(<Editor {...props()} />);
      setPackage([
        doc({
          name: "Pizza Plaza",
          githubUrl: "https://github.com/acme/pizza",
        }),
        mockDispatch,
      ]);
      rerender(<Editor {...props()} />);
      expect(screen.getByLabelText("Name")).toHaveValue("Pizza Plaza");
      expect(screen.getByLabelText("Github Repository")).toHaveValue(
        "https://github.com/acme/pizza",
      );
    });

    it("never writes back a value it received", async () => {
      setPackage([doc(), mockDispatch]);
      const { rerender } = render(<Editor {...props()} />);
      setPackage([
        doc({
          name: "Pizza Plaza",
          githubUrl: "https://github.com/acme/pizza",
        }),
        mockDispatch,
      ]);
      rerender(<Editor {...props()} />);
      await settle();
      expect(mockDispatch).not.toHaveBeenCalled();
    });

    it("keeps the person's typing when the document changes underneath", async () => {
      setPackage([doc(), mockDispatch]);
      const user = userEvent.setup();
      const { rerender } = render(<Editor {...props()} />);
      await user.type(screen.getByLabelText("Name"), "Pizza");
      setPackage([doc({ name: "Other" }), mockDispatch]);
      rerender(<Editor {...props()} />);
      expect(screen.getByLabelText("Name")).toHaveValue("Pizza");
      await waitFor(
        () =>
          expect(mockDispatch).toHaveBeenCalledWith(
            expect.objectContaining({
              type: "SET_PACKAGE_NAME",
              input: { name: "Pizza" },
            }),
          ),
        { timeout: 600 },
      );
    });

    it.each([
      ["Github Repository", "https://github.com/acme/old"],
      ["NPM-package", "https://www.npmjs.com/package/old"],
      ["Publisher URL", "https://acme.example"],
    ])(
      "keeps invalid text in %s and says so, without dispatching",
      async (label, saved) => {
        setPackage([
          doc({
            githubUrl: "https://github.com/acme/old",
            npmUrl: "https://www.npmjs.com/package/old",
            author: { name: null, website: "https://acme.example" },
          }),
          mockDispatch,
        ]);
        const user = userEvent.setup();
        render(<Editor {...props()} />);
        const input = screen.getByLabelText(label);
        await user.clear(input);
        await user.type(input, "not a url");
        await settle();
        expect(screen.getByText("Not a valid URL")).toBeInTheDocument();
        expect(mockDispatch).not.toHaveBeenCalled();
        await user.tab();
        expect(screen.getByText("Not a valid URL")).toBeInTheDocument();
        expect(input).toHaveValue("not a url");
        await user.clear(input);
        await user.tab();
        await settle();
        expect(screen.queryByText("Not a valid URL")).toBeNull();
        expect(mockDispatch).not.toHaveBeenCalled();
        expect(input).toHaveValue(saved);
      },
    );
  });

  describe("The name names the document", () => {
    const named = {
      header: { id: "pkg-1" },
      state: {
        global: {
          name: null,
          description: null,
          category: null,
          author: { name: null, website: null },
          keywords: [],
          githubUrl: null,
          npmUrl: null,
        },
      },
    };
    const nameSaved = () =>
      waitFor(
        () =>
          expect(mockDispatch).toHaveBeenCalledWith(
            expect.objectContaining({
              type: "SET_PACKAGE_NAME",
              input: { name: "Pizza Plaza" },
            }),
          ),
        { timeout: 600 },
      );

    it("renames the document with the name", async () => {
      drive.useSelectedDriveId.mockReturnValue("drive-1");
      setPackage([named, mockDispatch]);
      const user = userEvent.setup();
      render(<Editor {...props()} />);
      await user.type(screen.getByLabelText("Name"), "Pizza Plaza");
      await user.tab();
      await nameSaved();
      expect(drive.renameDriveNode).toHaveBeenCalledWith(
        "drive-1",
        "pkg-1",
        "Pizza Plaza",
      );
    });

    it("renames once, when the Name field is left, with the trimmed name", async () => {
      drive.useSelectedDriveId.mockReturnValue("drive-1");
      setPackage([named, mockDispatch]);
      const user = userEvent.setup();
      render(<Editor {...props()} />);
      const input = screen.getByLabelText("Name");
      await user.type(input, "Pizza ");
      await new Promise((r) => setTimeout(r, 350));
      await user.type(input, "Plaza ");
      await new Promise((r) => setTimeout(r, 350));
      expect(drive.renameDriveNode).not.toHaveBeenCalled();
      await user.tab();
      await waitFor(() =>
        expect(drive.renameDriveNode).toHaveBeenCalledTimes(1),
      );
      expect(drive.renameDriveNode).toHaveBeenCalledWith(
        "drive-1",
        "pkg-1",
        "Pizza Plaza",
      );
    });

    it("saves the name when the rename is refused or there is no drive", async () => {
      drive.useSelectedDriveId.mockReturnValue("drive-1");
      drive.renameDriveNode.mockRejectedValue(
        new Error("User is not allowed to rename documents"),
      );
      setPackage([named, mockDispatch]);
      const user = userEvent.setup();
      const { unmount } = render(<Editor {...props()} />);
      await user.type(screen.getByLabelText("Name"), "Pizza Plaza");
      await user.tab();
      await nameSaved();
      unmount();

      mockDispatch = vi.fn();
      drive.renameDriveNode.mockClear();
      drive.useSelectedDriveId.mockReturnValue(undefined);
      setPackage([named, mockDispatch]);
      render(<Editor {...props()} />);
      await user.type(screen.getByLabelText("Name"), "Pizza Plaza");
      await user.tab();
      await nameSaved();
      expect(drive.renameDriveNode).not.toHaveBeenCalled();
    });
  });

  describe("The GitHub slot", () => {
    const withGithub = {
      header: { id: "pkg-1" },
      state: {
        global: {
          name: null,
          description: null,
          category: null,
          author: { name: null, website: null },
          keywords: [],
          githubUrl: "https://github.com/acme/pizza",
          npmUrl: null,
        },
      },
    };

    it("renders the host's GitHub instead of the field", () => {
      setPackage([withGithub, mockDispatch]);
      render(
        <PackageGithubSlotProvider
          slot={({ githubUrl }) => <p>Host GitHub: {githubUrl ?? "none"}</p>}
        >
          <Editor {...props()} />
        </PackageGithubSlotProvider>,
      );
      expect(
        screen.getByText("Host GitHub: https://github.com/acme/pizza"),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText("Github Repository")).toBeNull();
      expect(screen.getByText("Github Repository")).toBeInTheDocument();
    });

    it("keeps the field without a host", () => {
      setPackage([withGithub, mockDispatch]);
      render(<Editor {...props()} />);
      expect(screen.getByLabelText("Github Repository")).toHaveValue(
        "https://github.com/acme/pizza",
      );
    });

    it("exports the slot", () => {
      expect(typeof entry.PackageGithubSlotProvider).toBe("function");
      expect(typeof entry.usePackageGithubSlot).toBe("function");
    });
  });

  describe("Under a host whose writes land later, as Connect's do", () => {
    type Doc = {
      header: { id: string };
      state: { global: Record<string, unknown> };
    };
    const start: Doc = {
      header: { id: "pkg-1" },
      state: {
        global: {
          name: "Old",
          description: null,
          category: "Finance",
          author: { name: null, website: null },
          keywords: [],
          githubUrl: null,
          npmUrl: null,
        },
      },
    };
    const fields: Record<
      string,
      (input: Record<string, unknown>) => Record<string, unknown>
    > = {
      SET_PACKAGE_NAME: (input) => ({ name: input.name }),
      SET_PACKAGE_CATEGORY: (input) => ({ category: input.category }),
      SET_PACKAGE_GITHUB_URL: (input) => ({ githubUrl: input.url }),
    };
    function AsyncHost() {
      const [doc, setDoc] = useState(start);
      const dispatch = (action: {
        type: string;
        input: Record<string, unknown>;
      }) => {
        mockDispatch(action);
        setTimeout(() => {
          setDoc((d) => ({
            ...d,
            state: {
              global: {
                ...d.state.global,
                ...(action.type in fields
                  ? fields[action.type](action.input)
                  : {}),
              },
            },
          }));
        }, 100);
      };
      return <Editor document={doc as never} dispatch={dispatch as never} />;
    }

    it("shows what was typed after leaving the field, before the write lands", async () => {
      const user = userEvent.setup();
      render(<AsyncHost />);
      const input = screen.getByLabelText("Name");
      await user.clear(input);
      await user.type(input, "Pizza");
      await user.tab();
      expect(input).toHaveValue("Pizza");
      await new Promise((r) => setTimeout(r, 200));
      expect(input).toHaveValue("Pizza");
    });

    it("shows the chosen category before the write lands", async () => {
      const user = userEvent.setup();
      render(<AsyncHost />);
      await user.selectOptions(screen.getByLabelText("Category"), "Legal");
      expect(screen.getByLabelText("Category")).toHaveValue("Legal");
      await new Promise((r) => setTimeout(r, 200));
      expect(screen.getByLabelText("Category")).toHaveValue("Legal");
    });

    it("waits for the edit to settle before saying it is not a URL", async () => {
      const user = userEvent.setup();
      render(<AsyncHost />);
      await user.type(screen.getByLabelText("Github Repository"), "h");
      expect(screen.queryByText("Not a valid URL")).toBeNull();
      await new Promise((r) => setTimeout(r, 400));
      expect(screen.getByText("Not a valid URL")).toBeInTheDocument();
    });

    it("saves a pasted address without surrounding spaces", async () => {
      const user = userEvent.setup();
      render(<AsyncHost />);
      await user.type(
        screen.getByLabelText("Github Repository"),
        "https://github.com/acme/pizza ",
      );
      await waitFor(
        () =>
          expect(mockDispatch).toHaveBeenCalledWith(
            expect.objectContaining({
              type: "SET_PACKAGE_GITHUB_URL",
              input: { url: "https://github.com/acme/pizza" },
            }),
          ),
        { timeout: 600 },
      );
    });
  });
});
