import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EnvironmentV2 } from "../../document-models/environment/index.js";
import {
  actions,
  created,
  judge,
} from "../../document-models/environment/v2/tests/helpers.js";
import Editor from "./editor.js";
import { EnvironmentHostProvider } from "./host-slot.js";

vi.mock("@powerhousedao/design-system/connect", () => ({
  DocumentToolbar: () => null,
}));

const auth = vi.hoisted(() => ({
  address: undefined as string | undefined,
}));
/** What useDocumentOperations gives back; by default nothing, as a cache that serves no operations. */
const history = vi.hoisted(() => ({
  operations: [] as readonly unknown[],
  hasNextPage: false,
  isLoading: false,
  fetchNextPage: (() => undefined) as () => void,
}));

vi.mock("@powerhousedao/reactor-browser", () => ({
  useSetPHDocumentEditorConfig: vi.fn(),
  useRenownAuth: () => ({ address: auth.address }),
  useDocumentOperations: () => ({
    operations: history.operations,
    isLoading: history.isLoading,
    error: undefined,
    hasNextPage: history.hasNextPage,
    fetchNextPage: history.fetchNextPage,
    refetch: () => undefined,
  }),
}));

const { reducer, utils } = EnvironmentV2;
type Doc = ReturnType<typeof utils.createDocument>;
type Step = Parameters<typeof reducer>[1];

const apply = (doc: Doc, ...steps: Step[]): Doc =>
  steps.reduce((d, a) => reducer(d, a), doc);
const fresh = (...steps: Step[]): Doc =>
  apply(utils.createDocument(), ...steps);
const idOf = (doc: Doc, n: number) => doc.operations.global[n].id;

describe("Environment editor", () => {
  let dispatch: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    dispatch = vi.fn();
    auth.address = undefined;
    history.operations = [];
    history.hasNextPage = false;
    history.isLoading = false;
    history.fetchNextPage = () => undefined;
  });
  const show = (document: Doc) =>
    render(<Editor document={document} dispatch={dispatch as never} />);

  it("shows a refused create with Labs' reason", () => {
    const doc = fresh(created);
    const refused = apply(
      doc,
      judge({
        operationId: idOf(doc, 0),
        accepted: false,
        reason: "That subdomain is taken.",
      }),
    );
    show(refused);
    expect(screen.getByText(/refused/i)).toBeInTheDocument();
    expect(screen.getByText(/That subdomain is taken\./)).toBeInTheDocument();
  });

  it("reads the verdicts' operations from the operations cache: the document comes without them", () => {
    const doc = fresh(created);
    const refused = apply(
      doc,
      judge({
        operationId: idOf(doc, 0),
        accepted: false,
        reason: "The subdomain env-test is taken.",
      }),
    );
    history.operations = refused.operations.global;
    show({
      ...refused,
      operations: { ...refused.operations, global: [] },
    } as Doc);
    expect(
      screen.getByText(/Refused: The subdomain env-test is taken\./),
    ).toBeInTheDocument();
  });

  it("loads every page of the history: a long one holds the builder's operations too", () => {
    const fetchNextPage = vi.fn();
    history.hasNextPage = true;
    history.fetchNextPage = fetchNextPage;
    show(fresh(created));
    expect(fetchNextPage).toHaveBeenCalled();
  });

  it("shows an operation without a verdict as pending", () => {
    show(fresh(created));
    expect(screen.getByText(/pending/i)).toBeInTheDocument();
  });

  it("offers a new address only before admission", () => {
    const doc = fresh(created);
    const { unmount } = show(doc);
    expect(screen.getByLabelText("Subdomain")).toBeInTheDocument();
    unmount();
    show(
      apply(
        doc,
        judge({ operationId: idOf(doc, 0), accepted: true, admits: true }),
      ),
    );
    expect(screen.queryByLabelText("Subdomain")).not.toBeInTheDocument();
  });

  it("renders the host's secret field when a host provides one", () => {
    const SecretValueField = ({
      environment,
      secret,
    }: {
      environment: string;
      secret: string;
    }) => (
      <div>
        value field for {secret} of {environment}
      </div>
    );
    render(
      <EnvironmentHostProvider host={{ SecretValueField }}>
        <Editor
          document={fresh(created, actions.declareSecret({ name: "API_KEY" }))}
          dispatch={dispatch as never}
        />
      </EnvironmentHostProvider>,
    );
    expect(
      screen.getByText("value field for API_KEY of demo"),
    ).toBeInTheDocument();
  });

  it("says where to set a secret without a host", () => {
    show(fresh(created, actions.declareSecret({ name: "API_KEY" })));
    expect(screen.getByText("API_KEY")).toBeInTheDocument();
    expect(
      screen.getByText("Set its value in Vetra Labs."),
    ).toBeInTheDocument();
  });

  it("dispatches setSize when the size changes", async () => {
    show(fresh(created));
    await userEvent.selectOptions(screen.getByLabelText("Size"), "LARGE");
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "SET_SIZE", input: { size: "LARGE" } }),
    );
  });

  it("invite records the signed-in person as the inviter", async () => {
    auth.address = "0x00000000000000000000000000000000000000b2";
    show(fresh(created));
    await userEvent.type(
      screen.getByLabelText("Invite address"),
      "0x00000000000000000000000000000000000000c3",
    );
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "INVITE",
        input: expect.objectContaining({ by: auth.address }),
      }),
    );
  });

  it("disables the invite buttons when no one is signed in", async () => {
    const doc = fresh(
      created,
      actions.addWaiting({
        address: "0x00000000000000000000000000000000000000d4",
        at: "2026-11-18T10:00:00.000Z",
      }),
    );
    show(doc);
    await userEvent.type(
      screen.getByLabelText("Invite address"),
      "0x00000000000000000000000000000000000000c3",
    );
    expect(screen.getByRole("button", { name: "Invite" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Let in/ })).toBeDisabled();
  });

  it("shows the address with the Labs domain", () => {
    render(
      <EnvironmentHostProvider host={{ labsDomain: "labs.example" }}>
        <Editor document={fresh(created)} dispatch={dispatch as never} />
      </EnvironmentHostProvider>,
    );
    expect(screen.getByText("https://demo.labs.example")).toBeInTheDocument();
  });
});
