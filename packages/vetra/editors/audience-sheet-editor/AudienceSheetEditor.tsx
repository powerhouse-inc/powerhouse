import type { ActionOf, DocumentOf } from "document-model";
import { AudienceSheetV1 } from "../../document-models/audience-sheet/index.js";
import type { DocumentDispatch } from "@powerhousedao/reactor-browser";
import { AgentFeedbackSection } from "../shared/AgentFeedback.js";
import { SegmentsSection } from "./components/sections.js";

const { actions } = AudienceSheetV1;

export function AudienceSheetEditor({
  document,
  dispatch,
}: {
  document: DocumentOf<typeof AudienceSheetV1>;
  dispatch: DocumentDispatch<ActionOf<typeof AudienceSheetV1>>;
}) {
  const state = document.state.global;
  return (
    <div className="flex flex-col gap-8 text-foreground">
      <SegmentsSection segments={state.segments} dispatch={dispatch} />
      <AgentFeedbackSection
        feedback={state.agentFeedback}
        onToggleReady={(ready) =>
          dispatch(actions.setReadyForFeedback({ ready }))
        }
        onResolve={(id, decision) =>
          dispatch(
            actions.resolveSuggestion({
              id,
              decision,
              changeApplied: decision === "ACCEPTED",
              resolvedAt: new Date().toISOString(),
            }),
          )
        }
        onRemove={(id) => dispatch(actions.removeSuggestion({ id }))}
      />
    </div>
  );
}
