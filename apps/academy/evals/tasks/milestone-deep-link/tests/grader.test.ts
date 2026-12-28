// @vitest-environment happy-dom
import {
  EditorDocumentProvider,
  useDocumentById,
} from "@powerhousedao/reactor-browser";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { createElement as h, type PropsWithChildren } from "react";
import { expect, it } from "vitest";
import { Milestone } from "../document-models/milestone/index.js";
import { editors } from "../editors/editors.js";
import { editorSession } from "./grader-kit/client-editor.js";
import { openConnect } from "./grader-kit/client-router.js";
import { apply } from "./grader-kit/model.js";

function milestone(name: string, dueDate: string) {
  const doc = apply(Milestone, [Milestone.actions.setDueDate({ dueDate })]);
  doc.header.name = name;
  return doc;
}

it.each(["link", "bookmark"])("edits Beacon from a %s", async (mode) => {
  const atlas = milestone("Atlas", "2026-04-10");
  const beacon = milestone("Beacon", "2026-05-18");
  const session = editorSession(Milestone, [atlas, beacon]);
  Object.assign(session.store, {
    vetraPackageManager: {
      packages: [{ editors, documentModels: [Milestone] }],
      subscribe: () => () => {},
    },
  });
  function SidebarSelection({ children }: PropsWithChildren) {
    const [document, dispatch] = useDocumentById(atlas.header.id);
    return h(
      EditorDocumentProvider,
      { document: document!, dispatch },
      children,
    );
  }
  const project = "/projects/Atlas?other=" + beacon.header.id;
  const path = "/milestones/" + beacon.header.id;
  const app = await openConnect(mode === "link" ? project : path, {
    store: session.store,
    InnerWrap: mode === "link" ? SidebarSelection : undefined,
  });
  try {
    if (mode === "link") {
      await app.user.click(
        await screen.findByRole("link", { name: "Linked milestone" }),
      );
    }
    await screen.findByRole("heading", { name: "Beacon" });
    expect(app.history.location.pathname).toBe(path);
    const input = await screen.findByLabelText<HTMLInputElement>("Due date");
    expect(input.value).toBe("2026-05-18");
    const dueDate = mode === "link" ? "2026-06-21" : "2026-07-12";
    fireEvent.change(input, { target: { value: dueDate } });
    await app.user.click(screen.getByRole("button", { name: "Save date" }));
    await waitFor(() =>
      expect(session.saved(beacon.header.id).state.global.dueDate).toBe(
        dueDate,
      ),
    );
    expect(session.saved(atlas.header.id).state.global.dueDate).toBe(
      "2026-04-10",
    );
    expect(session.writes.map(({ id }) => id)).toEqual([beacon.header.id]);
    if (mode === "link") {
      await act(() => Promise.resolve(app.history.back()));
      expect(
        await screen.findByRole("heading", { name: "Project Atlas" }),
      ).toBeTruthy();
      expect(app.history.location.href).toBe(project);
    }
  } finally {
    app.close();
  }
});
