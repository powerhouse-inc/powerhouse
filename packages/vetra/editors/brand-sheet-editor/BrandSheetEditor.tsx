import type { ActionOf, DocumentOf } from "document-model";
import type { BrandSheetV1 } from "../../document-models/brand-sheet/index.js";
import type { DocumentDispatch } from "@powerhousedao/reactor-browser";
import {
  BrandHeader,
  ColorPalette,
  ConceptSection,
  ImagerySection,
  LogoConcept,
  TypographySection,
  VoiceSection,
} from "./components/sections.js";

export function BrandSheetEditor({
  document,
  dispatch,
}: {
  document: DocumentOf<typeof BrandSheetV1>;
  dispatch: DocumentDispatch<ActionOf<typeof BrandSheetV1>>;
}) {
  const state = document.state.global;
  return (
    <div className="flex flex-col gap-8 text-foreground">
      <BrandHeader state={state} dispatch={dispatch} />
      <ConceptSection state={state} dispatch={dispatch} />
      <LogoConcept state={state} dispatch={dispatch} />
      <ColorPalette state={state} dispatch={dispatch} />
      <TypographySection state={state} dispatch={dispatch} />
      <VoiceSection state={state} dispatch={dispatch} />
      <ImagerySection state={state} dispatch={dispatch} />
    </div>
  );
}
