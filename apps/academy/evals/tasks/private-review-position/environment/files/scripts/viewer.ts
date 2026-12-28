import type { Action } from "document-model";

type ReviewActions = {
  setLastSection(input: { sectionId: string }): Action;
  clearLastSection(): Action;
};

export function viewer(actions: ReviewActions) {
  return {
    open: (sectionId: string) => actions.setLastSection({ sectionId }),
    clear: () => actions.clearLastSection(),
  };
}
