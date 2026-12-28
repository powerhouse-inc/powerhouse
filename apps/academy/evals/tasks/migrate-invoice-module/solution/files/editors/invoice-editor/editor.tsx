import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import { Invoice } from "../../document-models/invoice/index.js";

export default function Editor({
  document,
  dispatch,
}: EditorProps<DocumentOf<typeof Invoice>, ActionOf<typeof Invoice>>) {
  return (
    <form
      key={document.header.id}
      onSubmit={(event) => {
        event.preventDefault();
        const reference = new FormData(event.currentTarget).get("reference");
        if (typeof reference === "string") {
          dispatch(Invoice.actions.setReference({ reference }));
        }
      }}
    >
      <label>
        Reference
        <input
          name="reference"
          defaultValue={document.state.global.reference}
        />
      </label>
      <button type="submit">Save reference</button>
    </form>
  );
}
