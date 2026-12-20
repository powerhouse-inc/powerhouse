import {
  addDocument,
  dispatchActions,
  useDocumentModelModules,
  useDocumentOperations,
  useDocumentsByIds,
  useRenownAuth,
  useSelectedNode,
  useSetSelectedNode,
} from "@powerhousedao/reactor-browser";
import type {
  DocumentDriveDocument,
  Node,
} from "@powerhousedao/shared/document-drive";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { DocumentModelModule } from "document-model";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { layoutFolderId } from "../../drive-layout/index.js";
import { EnvironmentHostProvider } from "../environment-editor/host-slot.js";
import {
  create as createEnvironment,
  run,
} from "../../document-models/environment/v2/tests/helpers.js";
import {
  NO_SPECIFICATIONS,
  NOTHING_SELECTED,
  VetraExplorer,
} from "./Explorer.js";
import { EXPLORER_DOCUMENT_TYPES } from "./layout.js";

type TypeOption = { documentType: string; name: string };
type ModalProps = {
  open: boolean;
  documentTypes: TypeOption[];
  onCreate: (input: { name: string; documentType: string }) => void;
};
const modal = vi.hoisted(() => ({ props: undefined as unknown }));

vi.mock("@powerhousedao/design-system/connect", () => ({
  CreateDocumentWithTypeModal: (props: unknown) => {
    modal.props = props;
    return null;
  },
}));

vi.mock("@powerhousedao/reactor-browser", () => ({
  addDocument: vi.fn(),
  dispatchActions: vi.fn(),
  preloadEditorModule: vi.fn(),
  useDocumentModelModules: vi.fn(),
  useDocumentOperations: vi.fn(),
  useDocumentsByIds: vi.fn(() => []),
  useRenownAuth: vi.fn(() => ({ address: undefined })),
  useEditorModules: vi.fn(() => []),
  useSelectedNode: vi.fn(),
  useSetSelectedNode: vi.fn(),
  useUserPermissions: vi.fn(() => ({ isAllowedToCreateDocuments: true })),
}));

const file = (id: string, name: string, documentType: string): Node =>
  ({ kind: "file", id, name, documentType, parentFolder: null }) as Node;

const drive = (nodes: Node[]) =>
  ({
    header: { id: "drive-1" },
    state: { global: { name: "Vetra", nodes } },
  }) as unknown as DocumentDriveDocument;

const model = (id: string) =>
  ({ documentModel: { global: { id } } }) as DocumentModelModule;

const order = file("dm", "Order", "powerhouse/document-model");
const pkg = file("p", "pizza-plaza", "powerhouse/package");
const select = vi.fn();
const modalProps = () => modal.props as ModalProps;
/** What useDocumentOperations gives back: the operations it loaded, no more pages. */
const loaded = (operations: readonly unknown[]) =>
  ({
    operations,
    isLoading: false,
    error: undefined,
    hasNextPage: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
  }) as never;

describe("vetra explorer", () => {
  beforeEach(() => {
    select.mockClear();
    vi.mocked(addDocument).mockReset();
    vi.mocked(dispatchActions).mockReset();
    vi.mocked(dispatchActions).mockResolvedValue({} as never);
    vi.mocked(useSetSelectedNode).mockReturnValue(select);
    vi.mocked(useSelectedNode).mockReturnValue(undefined);
    vi.mocked(useDocumentsByIds).mockReturnValue([]);
    vi.mocked(useDocumentOperations).mockReturnValue(loaded([]));
    vi.mocked(useRenownAuth).mockReturnValue({ address: undefined } as never);
    vi.mocked(useDocumentModelModules).mockReturnValue(
      EXPLORER_DOCUMENT_TYPES.map(model),
    );
  });

  it("tells a new project it has no specifications yet", () => {
    render(<VetraExplorer document={drive([])} packageName="pizza-plaza" />);
    expect(screen.getByText(NO_SPECIFICATIONS)).toBeInTheDocument();
    expect(screen.getByText("pizza-plaza")).toBeInTheDocument();
  });

  it("asks to select a document when none is open", () => {
    render(<VetraExplorer document={drive([pkg, order])} />);
    expect(screen.getByText(NOTHING_SELECTED)).toBeInTheDocument();
  });

  it("opens a document row's node and the package row's document", () => {
    render(<VetraExplorer document={drive([pkg, order])} />);
    fireEvent.click(screen.getByRole("button", { name: "Order" }));
    expect(select).toHaveBeenLastCalledWith(order);
    fireEvent.click(screen.getByRole("button", { name: "pizza-plaza" }));
    expect(select).toHaveBeenLastCalledWith(pkg);
  });

  it("shows the open document's editor in place of the empty state", () => {
    vi.mocked(useSelectedNode).mockReturnValue(order);
    render(
      <VetraExplorer document={drive([order])}>
        <div>the editor</div>
      </VetraExplorer>,
    );
    expect(screen.getByText("the editor")).toBeInTheDocument();
    expect(screen.queryByText(NOTHING_SELECTED)).toBeNull();
    expect(screen.getByRole("button", { name: "Order" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("shows a Build row's page with the link to Labs", () => {
    render(
      <VetraExplorer
        document={drive([order])}
        labsUrl="https://labs.example"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Versions" }));
    expect(
      screen.getByRole("heading", { name: "Build · Versions" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Open in Vetra Labs ↗" }),
    ).toHaveAttribute("href", "https://labs.example");
    // Not a document: nothing is selected in the drive.
    expect(select).not.toHaveBeenCalled();
  });

  it("closes the open document when a placeholder row is chosen", () => {
    vi.mocked(useSelectedNode).mockReturnValue(order);
    render(
      <VetraExplorer document={drive([order])}>
        <div>the editor</div>
      </VetraExplorer>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Environments" }));
    expect(select).toHaveBeenLastCalledWith(undefined);
  });

  describe("the Environments page", () => {
    const OWNER = "0x00000000000000000000000000000000000000a1";
    const folders = [
      { kind: "folder", id: "d", name: "deploy", parentFolder: null },
      { kind: "folder", id: "envs", name: "environments", parentFolder: "d" },
    ] as Node[];
    const envFile = (id: string, name: string, parentFolder = "envs"): Node =>
      ({
        kind: "file",
        id,
        name,
        documentType: "vetra-labs/environment",
        parentFolder,
      }) as Node;
    const open = (nodes: Node[], props: Record<string, unknown> = {}) => {
      render(
        <VetraExplorer
          document={drive([...folders, ...nodes])}
          packageName="@acme/pizza"
          {...props}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Environments" }));
    };

    it("lists Environment documents in deploy/environments", () => {
      const adm = run(createEnvironment({ name: "prod", subdomain: "prod" }));
      adm.state.global.verdicts = [
        {
          operationId: adm.operations.global[0].id,
          accepted: true,
          reason: null,
          at: "2026-11-18T10:00:00.000Z",
        } as never,
      ];
      adm.state.global.admitted = true;
      adm.header.id = "e1";
      const refused = run(
        createEnvironment({ name: "stage", subdomain: "stage" }),
      );
      refused.state.global.verdicts = [
        {
          operationId: refused.operations.global[0].id,
          accepted: false,
          reason: "taken",
          at: "2026-11-18T10:00:00.000Z",
        } as never,
      ];
      refused.header.id = "e2";
      const pending = run(createEnvironment({ name: "dev", subdomain: "dev" }));
      pending.header.id = "e3";
      vi.mocked(useDocumentsByIds).mockReturnValue([
        adm,
        refused,
        pending,
      ] as never);
      open([
        order,
        envFile("e1", "prod"),
        envFile("e2", "stage"),
        envFile("e3", "dev"),
      ]);
      expect(
        screen.getByRole("heading", { name: "Deploy · Environments" }),
      ).toBeInTheDocument();
      const row = (name: string) =>
        screen.getByRole("button", { name: new RegExp(name) }).closest("li")!;
      expect(row("prod")).toHaveTextContent("prod");
      // Admitted, nothing rolled out yet.
      expect(row("prod")).toHaveTextContent("Starting");
      expect(row("stage")).toHaveTextContent("Refused by Labs");
      expect(row("dev")).toHaveTextContent("Waiting for Labs");
      fireEvent.click(screen.getByRole("button", { name: /stage/ }));
      expect(select).toHaveBeenLastCalledWith(envFile("e2", "stage"));
    });

    it("shows what an admitted environment runs, what it follows and its address", () => {
      const admitted = (name: string, id: string) => {
        const env = run(createEnvironment({ name, subdomain: name }));
        env.state.global.admitted = true;
        env.header.id = id;
        return env;
      };
      const live = admitted("prod", "e1");
      live.state.global.rollout.running = {
        version: "1.0.5",
        image: "cli:1.0.5",
      };
      const moving = admitted("stage", "e2");
      moving.state.global.follow = { kind: "VERSION", value: "1.0.6" };
      moving.state.global.rollout = {
        ...moving.state.global.rollout,
        phase: "APPLYING",
        running: { version: "1.0.5", image: "cli:1.0.5" },
        target: { version: "1.0.6", image: "cli:1.0.6" },
      } as never;
      const broken = admitted("dev", "e3");
      broken.state.global.rollout.failed = {
        version: "1.0.6",
        message: "The image could not be pulled.",
        at: "2026-12-17T10:00:00.000Z",
      };
      vi.mocked(useDocumentsByIds).mockReturnValue([
        live,
        moving,
        broken,
      ] as never);
      render(
        <EnvironmentHostProvider host={{ labsDomain: "launchframe.example" }}>
          <VetraExplorer
            document={drive([
              ...folders,
              order,
              envFile("e1", "prod"),
              envFile("e2", "stage"),
              envFile("e3", "dev"),
            ])}
            packageName="@acme/pizza"
          />
        </EnvironmentHostProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: "Environments" }));
      const row = (name: string) =>
        screen.getByRole("button", { name: new RegExp(name) }).closest("li")!;
      expect(row("prod")).toHaveTextContent("Running");
      expect(row("prod")).toHaveTextContent("1.0.5");
      expect(row("prod")).toHaveTextContent("Follows latest");
      expect(
        within(row("prod")).getByRole("link", {
          name: "prod.launchframe.example",
        }),
      ).toHaveAttribute("href", "https://prod.launchframe.example");
      expect(row("stage")).toHaveTextContent("Updating");
      expect(row("stage")).toHaveTextContent("1.0.5 to 1.0.6");
      expect(row("stage")).toHaveTextContent("Pinned to 1.0.6");
      expect(row("dev")).toHaveTextContent("Failed");
      expect(row("dev")).toHaveTextContent(
        "1.0.6 failed: The image could not be pulled.",
      );
    });

    it("says why Labs holds an admitted environment back", () => {
      const env = run(createEnvironment({ name: "prod", subdomain: "prod" }));
      env.state.global.admitted = true;
      env.state.global.rollout.waitingFor =
        "The image of 1.0.3 is not in Harbor yet.";
      env.header.id = "e1";
      vi.mocked(useDocumentsByIds).mockReturnValue([env] as never);
      open([order, envFile("e1", "prod")]);
      const row = screen.getByRole("button", { name: /prod/ }).closest("li")!;
      expect(row).toHaveTextContent("Waiting");
      expect(row).not.toHaveTextContent("Starting");
      expect(row).toHaveTextContent("The image of 1.0.3 is not in Harbor yet.");
    });

    it("gives no address without the domain environments are served under", () => {
      const env = run(createEnvironment({ name: "prod", subdomain: "prod" }));
      env.state.global.admitted = true;
      env.header.id = "e1";
      vi.mocked(useDocumentsByIds).mockReturnValue([env] as never);
      open([order, envFile("e1", "prod")]);
      const row = screen.getByRole("button", { name: /prod/ }).closest("li")!;
      expect(within(row).queryByRole("link")).toBeNull();
    });

    it("reads each create's verdict from the operations cache: documents come without operations", () => {
      const refused = run(
        createEnvironment({ name: "stage", subdomain: "stage" }),
      );
      const operations = refused.operations.global;
      refused.state.global.verdicts = [
        {
          operationId: operations[0].id,
          accepted: false,
          reason: "The subdomain stage is taken.",
          at: "2026-11-18T10:00:00.000Z",
        } as never,
      ];
      refused.header.id = "e2";
      // As the document cache serves it: state, no operations.
      const served = {
        ...refused,
        operations: { ...refused.operations, global: [] },
      };
      vi.mocked(useDocumentsByIds).mockReturnValue([served] as never);
      vi.mocked(useDocumentOperations).mockImplementation((id, scope) =>
        loaded(id === "e2" && scope === "global" ? operations : []),
      );
      open([order, envFile("e2", "stage")]);
      const row = screen.getByRole("button", { name: /stage/ }).closest("li")!;
      expect(row).toHaveTextContent("Refused");
    });

    it("New environment creates the document there and dispatches create with the signed-in owner", async () => {
      vi.mocked(useRenownAuth).mockReturnValue({ address: OWNER } as never);
      const created = envFile("new", "staging");
      const createDocument = vi.fn().mockResolvedValue(created);
      const user = userEvent.setup();
      open([], { createDocument });
      await user.click(screen.getByRole("button", { name: "New environment" }));
      await user.type(screen.getByLabelText("Name"), "staging");
      await user.type(screen.getByLabelText("Subdomain"), "staging");
      expect(screen.getByLabelText("Host")).toHaveValue("cli");
      expect(screen.getByLabelText("Follow")).toHaveValue("latest");
      expect(screen.getByLabelText("Size")).toHaveValue("SMALL");
      expect(screen.getByLabelText("Database of its own")).not.toBeChecked();
      await user.click(screen.getByRole("button", { name: "Create" }));
      await waitFor(() => expect(select).toHaveBeenCalledWith(created));
      const folder = "envs";
      expect(createDocument).toHaveBeenCalledWith({
        name: "staging",
        documentType: "vetra-labs/environment",
        version: 2,
        parentFolder: folder,
      });
      const [action, id] = vi.mocked(dispatchActions).mock.calls.at(-1)!;
      expect(id).toBe("new");
      expect(action).toMatchObject({
        type: "CREATE",
        input: {
          name: "staging",
          subdomain: "staging",
          owner: OWNER,
          package: "@acme/pizza",
          host: "cli",
          followKind: "TAG",
          followValue: "latest",
          size: "SMALL",
          dedicatedDatabase: false,
        },
      });
    });

    const fill = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByRole("button", { name: "New environment" }));
      await user.type(screen.getByLabelText("Name"), "staging");
      await user.type(screen.getByLabelText("Subdomain"), "staging");
    };

    it("an Environment document outside deploy/environments is not listed", () => {
      const elsewhere = run(
        createEnvironment({ name: "away", subdomain: "away" }),
      );
      elsewhere.header.id = "e9";
      vi.mocked(useDocumentsByIds).mockReturnValue([elsewhere] as never);
      open([envFile("e9", "away", "other")]);
      expect(screen.queryByRole("button", { name: /away/ })).toBeNull();
    });

    it("a failed create shows its reason and leaves no empty document", async () => {
      vi.mocked(useRenownAuth).mockReturnValue({ address: OWNER } as never);
      const created = envFile("new", "staging");
      const createDocument = vi.fn().mockResolvedValue(created);
      vi.mocked(dispatchActions).mockRejectedValue(new Error("offline"));
      const user = userEvent.setup();
      open([], { createDocument });
      await fill(user);
      await user.click(screen.getByRole("button", { name: "Create" }));
      expect(
        await screen.findByText(
          "The environment could not be created: offline",
        ),
      ).toBeInTheDocument();
      expect(select).not.toHaveBeenCalled();
      expect(vi.mocked(dispatchActions).mock.calls.at(-1)).toMatchObject([
        { type: "DELETE_NODE", input: { id: "new" } },
        "drive-1",
      ]);
      expect(screen.getByLabelText("Name")).toHaveValue("staging");
    });

    it("a create that makes no document shows a problem", async () => {
      vi.mocked(useRenownAuth).mockReturnValue({ address: OWNER } as never);
      const createDocument = vi.fn().mockResolvedValue(undefined);
      const user = userEvent.setup();
      open([], { createDocument });
      await fill(user);
      await user.click(screen.getByRole("button", { name: "Create" }));
      expect(
        await screen.findByText("The environment could not be created."),
      ).toBeInTheDocument();
      expect(select).not.toHaveBeenCalled();
    });

    it("New environment needs the drive's package name", async () => {
      vi.mocked(useRenownAuth).mockReturnValue({ address: OWNER } as never);
      const user = userEvent.setup();
      open([], { packageName: undefined });
      await fill(user);
      expect(
        screen.getByText("This drive has no package name yet."),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();
    });

    it("New environment asks to sign in when no one is", async () => {
      const user = userEvent.setup();
      open([]);
      await user.click(screen.getByRole("button", { name: "New environment" }));
      expect(
        screen.getByText("Sign in to create an environment."),
      ).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Create" })).toBeNull();
    });

    it("New environment shows a name problem before creating anything", async () => {
      vi.mocked(useRenownAuth).mockReturnValue({ address: OWNER } as never);
      const createDocument = vi.fn();
      const user = userEvent.setup();
      open([], { createDocument });
      await user.click(screen.getByRole("button", { name: "New environment" }));
      await user.type(screen.getByLabelText("Name"), "Not Valid!");
      await user.type(screen.getByLabelText("Subdomain"), "ok");
      expect(screen.getByRole("button", { name: "Create" })).toBeDisabled();
      expect(
        screen.getByText(/must be 2 to 31 characters/),
      ).toBeInTheDocument();
      expect(createDocument).not.toHaveBeenCalled();
    });
  });

  it("limits + to the folder's types and opens what it creates", async () => {
    const created = file("new", "Recipe", "powerhouse/document-model");
    vi.mocked(addDocument).mockResolvedValue(created as never);
    render(<VetraExplorer document={drive([order])} />);
    expect(modalProps().open).toBe(false);

    fireEvent.click(
      screen.getByRole("button", { name: "New Specify document" }),
    );
    expect(modalProps().open).toBe(true);
    expect(modalProps().documentTypes.map((t) => t.documentType)).toEqual([
      "powerhouse/document-model",
      "powerhouse/document-editor",
      "powerhouse/app",
      "powerhouse/subgraph",
      "powerhouse/processor",
      "powerhouse/agent",
    ]);

    fireEvent.click(
      screen.getByRole("button", { name: "New Ideate document" }),
    );
    expect(modalProps().documentTypes).toHaveLength(5);
    expect(modalProps().documentTypes[0]).toEqual({
      documentType: "powerhouse/problem-sheet",
      name: "Problem",
    });

    modalProps().onCreate({
      name: "Recipe",
      documentType: "powerhouse/document-model",
    });
    await vi.waitFor(() => expect(select).toHaveBeenLastCalledWith(created));
    // The drive had no layout folders: both are made, the document goes in.
    const [actions, target] = vi.mocked(dispatchActions).mock.calls[0];
    expect(target).toBe("drive-1");
    expect(
      (actions as { type: string; input: { name: string } }[]).map((action) => [
        action.type,
        action.input.name,
      ]),
    ).toEqual([
      ["ADD_FOLDER", "specify"],
      ["ADD_FOLDER", "document-models"],
    ]);
    expect(vi.mocked(addDocument).mock.calls[0].slice(0, 4)).toEqual([
      "drive-1",
      "Recipe",
      "powerhouse/document-model",
      layoutFolderId("drive-1", "specify/document-models"),
    ]);
  });

  it("files a new document in the folder the drive already has", async () => {
    const created = file("new", "Recipe", "powerhouse/feature");
    vi.mocked(addDocument).mockResolvedValue(created as never);
    const folders = [
      { kind: "folder", id: "i", name: "ideate", parentFolder: null },
      { kind: "folder", id: "f", name: "features", parentFolder: "i" },
    ] as Node[];
    render(<VetraExplorer document={drive(folders)} />);
    fireEvent.click(
      screen.getByRole("button", { name: "New Ideate document" }),
    );
    modalProps().onCreate({
      name: "Recipe",
      documentType: "powerhouse/feature",
    });
    await vi.waitFor(() => expect(select).toHaveBeenLastCalledWith(created));
    expect(dispatchActions).not.toHaveBeenCalled();
    expect(vi.mocked(addDocument).mock.calls[0][3]).toBe("f");
  });

  it("files at the drive root when the drive refuses the folders", async () => {
    const created = file("new", "Recipe", "powerhouse/feature");
    vi.mocked(addDocument).mockResolvedValue(created as never);
    vi.mocked(dispatchActions).mockResolvedValue(undefined);
    render(<VetraExplorer document={drive([])} />);
    fireEvent.click(
      screen.getByRole("button", { name: "New Ideate document" }),
    );
    modalProps().onCreate({
      name: "Recipe",
      documentType: "powerhouse/feature",
    });
    await vi.waitFor(() => expect(select).toHaveBeenLastCalledWith(created));
    expect(vi.mocked(addDocument).mock.calls[0][3]).toBeUndefined();
  });

  it("creates through the host's function when it is given one", async () => {
    const created = file("new", "Recipe", "powerhouse/feature");
    const createDocument = vi.fn().mockResolvedValue(created);
    render(
      <VetraExplorer document={drive([])} createDocument={createDocument} />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "New Ideate document" }),
    );
    modalProps().onCreate({
      name: "Recipe",
      documentType: "powerhouse/feature",
    });
    await vi.waitFor(() => expect(select).toHaveBeenLastCalledWith(created));
    expect(createDocument).toHaveBeenCalledWith({
      name: "Recipe",
      documentType: "powerhouse/feature",
      parentFolder: layoutFolderId("drive-1", "ideate/features"),
    });
    expect(addDocument).not.toHaveBeenCalled();
  });

  it("has no + on Build and Deploy, nor where nothing can be created", () => {
    vi.mocked(useDocumentModelModules).mockReturnValue([]);
    render(<VetraExplorer document={drive([order])} />);
    expect(screen.queryByRole("button", { name: /^New / })).toBeNull();
  });
});
