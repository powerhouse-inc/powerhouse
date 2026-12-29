import type { ActionOf, DocumentOf, EditorProps } from "document-model";
import type { Environment } from "../../../document-models/environment/index.js";

/** The dispatch the host gives the editor; the forms hand it the model's actions. */
export type Dispatch = EditorProps<
  DocumentOf<typeof Environment>,
  ActionOf<typeof Environment>
>["dispatch"];
