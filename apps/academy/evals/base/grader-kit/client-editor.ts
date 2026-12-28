import {
  createPHStore,
  DocumentCache,
  EditorDocumentProvider,
  PHStoreProvider,
  useDocumentById,
  type IDocumentCacheReader,
  type PHStore,
} from "@powerhousedao/reactor-browser";
import { act, render } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { Action, PHDocument } from "document-model";
import { createElement as h, type ComponentType } from "react";
import { bindEditorModels, type EditorModel } from "./editor-models.js";

type Controls = {
  beforeWrite?: (id: string, actions: Action[]) => Promise<void>;
  beforePage?: (id: string, start: number) => Promise<void>;
};

export function editorSession<D extends PHDocument>(
  model: EditorModel & { reducer: (document: D, action: Action) => D },
  initial: D[],
  controls: Controls = {},
) {
  const documents = new Map(initial.map((doc) => [doc.header.id, doc]));
  const writes: { id: string; action: Action }[] = [];

  function saved(id: string) {
    const doc = documents.get(id);
    if (!doc) throw new Error("Unknown document " + id);
    return doc;
  }

  function get<T extends PHDocument = D>(id: string) {
    const doc = documents.get(id);
    if (!doc) return Promise.reject(new Error("Unknown document " + id));
    const operations = Object.fromEntries(
      Object.keys(doc.operations).map((scope) => [scope, []]),
    );
    const loaded: PHDocument = { ...doc, operations };
    return Promise.resolve(loaded as T);
  }

  const getOperations: IDocumentCacheReader["getOperations"] = async (
    id,
    view,
    _filter,
    paging,
  ) => {
    const start = Number(paging?.cursor || 0);
    const end = start + (paging?.limit ?? 100);
    await controls.beforePage?.(id, start);
    const rows = saved(id).operations[view?.scopes?.[0] ?? "global"] ?? [];
    return {
      results: rows.slice(start, end),
      nextCursor: end < rows.length ? String(end) : undefined,
      options: paging ?? { cursor: "", limit: 100 },
    };
  };

  const read: IDocumentCacheReader = {
    get,
    getOperations,
    subscribe: () => () => {},
    find: () => Promise.reject(new Error("Unexpected document search")),
  };
  const documentCache = new DocumentCache(read);
  async function execute(id: string, _branch: string, actions: Action[]) {
    for (const action of actions) writes.push({ id, action });
    await controls.beforeWrite?.(id, actions);
    let doc = saved(id);
    const outcomes = actions.map((action) => {
      doc = model.reducer(doc, action);
      const row = doc.operations[action.scope]!.at(-1)!;
      return {
        scope: action.scope,
        actionId: action.id,
        index: row.index,
        ...(row.error
          ? { kind: "reducer-error", message: row.error }
          : { kind: "applied" }),
      };
    });
    documents.set(id, doc);
    await documentCache.get(id, true);
    return {
      readable: Promise.resolve({
        documentId: id,
        job: { result: { actions: outcomes } },
      }),
      document: () => get(id),
    };
  }

  const store = createPHStore({
    documentCache,
    reactorClient: {
      read,
      get,
      write: { execute },
    } as PHStore["reactorClient"],
  });
  bindEditorModels(store, [model]);

  async function mount(Editor: ComponentType<any>, id = initial[0]!.header.id) {
    function Host({ documentId }: { documentId: string }) {
      const [document, dispatch] = useDocumentById(documentId);
      if (!document) throw new Error("Missing editor document");
      const props = { document, dispatch };
      return h(EditorDocumentProvider, {
        ...props,
        children: h(Editor, props),
      });
    }
    const view = (documentId: string) =>
      h(PHStoreProvider, { store, children: h(Host, { documentId }) });
    const ui = await act(() => Promise.resolve(render(view(id))));
    return {
      ...ui,
      user: userEvent.setup(),
      open: (documentId: string) =>
        act(() => Promise.resolve(ui.rerender(view(documentId)))),
    };
  }
  return { store, saved, writes, mount };
}
