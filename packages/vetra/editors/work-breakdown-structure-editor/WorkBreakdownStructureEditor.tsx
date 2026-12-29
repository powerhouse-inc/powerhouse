import type { ActionOf, DocumentOf } from "document-model";
import type { WorkBreakdownStructureV1 } from "../../document-models/work-breakdown-structure/index.js";
import type { DocumentDispatch } from "@powerhousedao/reactor-browser";
import { WbsHeader, WorkSection } from "./components/sections.js";

export function WorkBreakdownStructureEditor({
  document,
  dispatch,
}: {
  document: DocumentOf<typeof WorkBreakdownStructureV1>;
  dispatch: DocumentDispatch<ActionOf<typeof WorkBreakdownStructureV1>>;
}) {
  const state = document.state.global;
  return (
    <div className="flex flex-col gap-8 text-foreground">
      <WbsHeader state={state} dispatch={dispatch} />
      <WorkSection state={state} dispatch={dispatch} />
    </div>
  );
}
