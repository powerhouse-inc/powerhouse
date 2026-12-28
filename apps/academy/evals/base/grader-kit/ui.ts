// UI harness: render an editor as Connect does, in happy-dom, and drive it
// with Testing Library. A test that uses it starts with the line
// `// @vitest-environment happy-dom`. happy-dom and Testing Library live in
// /opt/ph-evals/ui, outside the project, and base/test.sh links them to
// /app/node_modules before the hidden tests run, so the project resolves them
// and its own dependencies stay as the agent left them.
import {
  createPHStore,
  type DispatchFn,
  EditorDocumentProvider,
  PHStoreProvider,
} from "@powerhousedao/reactor-browser";
import { act, render } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { Action, PHDocument } from "document-model";
import {
  createElement,
  useCallback,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { bindEditorModels } from "./editor-models.js";

export { screen, within, waitFor } from "@testing-library/react";

type Reducer<D extends PHDocument> = (document: D, action: Action) => D;
type OnErrors = (errors: Error[]) => void;
type OnSuccess<D> = (document: D, outcome: { rejected: Error[] }) => void;

/**
 * Renders `Editor` with `document` inside `PHStoreProvider` and
 * `EditorDocumentProvider`. Its `dispatch` runs each action through `reducer`,
 * renders the editor again with the new document, and calls `onErrors` with an
 * error per operation the reducer rejected, then `onSuccess`, as Connect does.
 */
export async function renderEditor<D extends PHDocument>(
  Editor: ComponentType<any>,
  document: D,
  reducer: Reducer<D>,
) {
  const dispatched: Action[] = [];
  let latest = document;
  const store = createPHStore();
  const { documentModels } =
    await import("../../document-models/document-models.js");
  bindEditorModels(store, documentModels);

  function Host() {
    const [current, setCurrent] = useState(document);
    const ref = useRef(document);
    const dispatch = useCallback(
      (
        actionOrActions: Parameters<DispatchFn<Action>>[0],
        onErrors?: OnErrors,
        onSuccess?: OnSuccess<D>,
      ) => {
        const actions = [actionOrActions ?? []].flat();
        const rejected: Error[] = [];
        let next = ref.current;
        for (const action of actions) {
          dispatched.push(action);
          next = reducer(next, action);
          const error = next.operations[action.scope]?.at(-1)?.error;
          if (error) rejected.push(new Error(error));
        }
        ref.current = next;
        latest = next;
        setCurrent(next);
        if (rejected.length > 0) onErrors?.(rejected);
        onSuccess?.(next, { rejected });
      },
      [],
    );
    return createElement(PHStoreProvider, {
      store,
      children: createElement(EditorDocumentProvider, {
        document: current,
        dispatch: dispatch as never,
        children: createElement(Editor, { document: current, dispatch }),
      }),
    });
  }

  const user = userEvent.setup();
  // An async act, so the toolbar's suspended data loads before it returns.
  const result = await act(() => Promise.resolve(render(createElement(Host))));
  return {
    ...result,
    /** Types, clicks and submits as a person does. */
    user,
    /** Every action the editor dispatched, in order. */
    dispatched,
    /** The document after the actions dispatched so far. */
    document: () => latest,
  };
}
