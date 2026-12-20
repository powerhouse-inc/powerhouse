import {
  AddOutcomePriorityInput,
  AddSegmentEvidenceInput,
  AddSegmentInput,
  AddSegmentRoleInput,
  audienceSheetModel,
  RemoveOutcomePriorityInput,
  RemoveSegmentEvidenceInput,
  RemoveSegmentInput,
  RemoveSegmentRoleInput,
  ReorderOutcomePrioritiesInput,
  ReorderSegmentRolesInput,
  ReorderSegmentsInput,
  UpdateOutcomePriorityInput,
  UpdateOutcomePrioritySnippetInput,
  UpdateSegmentEvidenceInput,
  UpdateSegmentInput,
  UpdateSegmentRoleSnippetInput,
} from "../definition.js";
import {
  DuplicateEvidenceIdError,
  DuplicateOutcomePriorityIdError,
  DuplicateSegmentIdError,
  DuplicateSegmentRoleIdError,
  EvidenceNotFoundError,
  OutcomePriorityNotFoundError,
  SegmentNotFoundError,
  SegmentRoleNotFoundError,
} from "../errors.js";

import { insertItem, opportunity, reorderById } from "../reorder.js";
import type { ModelState } from "document-model";
import type * as declared from "../definition.js";

type AudienceSheetGlobalState = ModelState<
  typeof declared.AudienceSheetState,
  null
>["global"];
type Segment = AudienceSheetGlobalState["segments"][number];

function findSegment(
  state: AudienceSheetGlobalState,
  segmentId: string,
): Segment {
  const segment = state.segments.find((s) => s.id === segmentId);
  if (!segment) {
    throw new SegmentNotFoundError(`Segment ${segmentId} not found.`);
  }
  return segment;
}

export const audienceSheetSegments = audienceSheetModel.module("segments", {
  description:
    "Manage segments and their role references, outcome priorities, and evidence.",
  operations: (scopes) => ({
    addSegment: scopes.global({
      description: "Add a segment, optionally before another segment.",
      input: AddSegmentInput,
      errors: [DuplicateSegmentIdError],
      reduce(state, input) {
        if (state.segments.some((s) => s.id === input.id)) {
          throw new DuplicateSegmentIdError(
            `Segment ${input.id} already exists.`,
          );
        }
        insertItem(
          state.segments,
          {
            id: input.id,
            name: input.name,
            description: input.description ?? null,
            roles: [],
            outcomePriorities: [],
            evidence: [],
          },
          input.insertBefore ?? null,
        );
      },
    }),
    updateSegment: scopes.global({
      description: "Update a segment's name or description.",
      input: UpdateSegmentInput,
      errors: [SegmentNotFoundError],
      reduce(state, input) {
        const segment = findSegment(state, input.id);
        if (input.name) segment.name = input.name;
        if (input.description) segment.description = input.description;
      },
    }),
    removeSegment: scopes.global({
      description: "Remove a segment.",
      input: RemoveSegmentInput,
      reduce(state, input) {
        const index = state.segments.findIndex((s) => s.id === input.id);
        if (index === -1) {
          throw new SegmentNotFoundError(`Segment ${input.id} not found.`);
        }
        state.segments.splice(index, 1);
      },
    }),
    reorderSegments: scopes.global({
      description:
        "Reorder segments by moving the given ids before an anchor (or to the end when null).",
      input: ReorderSegmentsInput,
      reduce(state, input) {
        for (const id of input.ids) {
          if (!state.segments.some((s) => s.id === id)) {
            throw new SegmentNotFoundError(`Segment ${id} not found.`);
          }
        }
        reorderById(state.segments, input.ids, input.insertBefore ?? null);
      },
    }),
    addSegmentRole: scopes.global({
      description:
        "Add a cached reference to a Problem Sheet role operating in this segment.",
      input: AddSegmentRoleInput,
      errors: [DuplicateSegmentRoleIdError],
      reduce(state, input) {
        const segment = findSegment(state, input.segmentId);
        if (segment.roles.some((r) => r.id === input.id)) {
          throw new DuplicateSegmentRoleIdError(
            `Role reference ${input.id} already exists.`,
          );
        }
        insertItem(
          segment.roles,
          {
            id: input.id,
            documentId: input.documentId,
            objectId: input.objectId,
            name: input.name ?? null,
            kind: input.kind ?? null,
          },
          input.insertBefore ?? null,
        );
      },
    }),
    updateSegmentRoleSnippet: scopes.global({
      description:
        "Refresh the cached name/kind of a segment's role reference.",
      input: UpdateSegmentRoleSnippetInput,
      errors: [SegmentRoleNotFoundError],
      reduce(state, input) {
        const segment = findSegment(state, input.segmentId);
        const role = segment.roles.find((r) => r.id === input.id);
        if (!role) {
          throw new SegmentRoleNotFoundError(
            `Role reference ${input.id} not found.`,
          );
        }
        if (input.name) role.name = input.name;
        if (input.kind) role.kind = input.kind;
      },
    }),
    removeSegmentRole: scopes.global({
      description: "Remove a role reference from a segment.",
      input: RemoveSegmentRoleInput,
      reduce(state, input) {
        const segment = findSegment(state, input.segmentId);
        const index = segment.roles.findIndex((r) => r.id === input.id);
        if (index === -1) {
          throw new SegmentRoleNotFoundError(
            `Role reference ${input.id} not found.`,
          );
        }
        segment.roles.splice(index, 1);
      },
    }),
    reorderSegmentRoles: scopes.global({
      description: "Reorder a segment's role references.",
      input: ReorderSegmentRolesInput,
      reduce(state, input) {
        const segment = findSegment(state, input.segmentId);
        for (const id of input.ids) {
          if (!segment.roles.some((r) => r.id === id)) {
            throw new SegmentRoleNotFoundError(
              `Role reference ${id} not found.`,
            );
          }
        }
        reorderById(segment.roles, input.ids, input.insertBefore ?? null);
      },
    }),
    addOutcomePriority: scopes.global({
      description:
        "Add an outcome priority for a segment. Opportunity is derived from importance and satisfaction.",
      input: AddOutcomePriorityInput,
      errors: [DuplicateOutcomePriorityIdError],
      reduce(state, input) {
        const segment = findSegment(state, input.segmentId);
        if (segment.outcomePriorities.some((p) => p.id === input.id)) {
          throw new DuplicateOutcomePriorityIdError(
            `Outcome priority ${input.id} already exists.`,
          );
        }
        insertItem(
          segment.outcomePriorities,
          {
            id: input.id,
            outcome: {
              documentId: input.outcomeDocumentId,
              objectId: input.outcomeObjectId,
              statement: input.outcomeStatement ?? null,
              scope: input.outcomeScope ?? null,
            },
            importance: input.importance,
            satisfaction: input.satisfaction,
            opportunity: opportunity(input.importance, input.satisfaction),
            source: input.source,
            notes: input.notes ?? null,
          },
          input.insertBefore ?? null,
        );
      },
    }),
    updateOutcomePriority: scopes.global({
      description:
        "Update an outcome priority's scores or source. Opportunity is recomputed.",
      input: UpdateOutcomePriorityInput,
      errors: [OutcomePriorityNotFoundError],
      reduce(state, input) {
        const segment = findSegment(state, input.segmentId);
        const priority = segment.outcomePriorities.find(
          (p) => p.id === input.id,
        );
        if (!priority) {
          throw new OutcomePriorityNotFoundError(
            `Outcome priority ${input.id} not found.`,
          );
        }
        if (input.importance !== undefined && input.importance !== null) {
          priority.importance = input.importance;
        }
        if (input.satisfaction !== undefined && input.satisfaction !== null) {
          priority.satisfaction = input.satisfaction;
        }
        if (input.source) priority.source = input.source;
        if (input.notes) priority.notes = input.notes;
        priority.opportunity = opportunity(
          priority.importance,
          priority.satisfaction,
        );
      },
    }),
    updateOutcomePrioritySnippet: scopes.global({
      description:
        "Refresh the cached outcome statement/scope of an outcome priority.",
      input: UpdateOutcomePrioritySnippetInput,
      reduce(state, input) {
        const segment = findSegment(state, input.segmentId);
        const priority = segment.outcomePriorities.find(
          (p) => p.id === input.id,
        );
        if (!priority) {
          throw new OutcomePriorityNotFoundError(
            `Outcome priority ${input.id} not found.`,
          );
        }
        if (input.statement) priority.outcome.statement = input.statement;
        if (input.scope) priority.outcome.scope = input.scope;
      },
    }),
    removeOutcomePriority: scopes.global({
      description: "Remove an outcome priority from a segment.",
      input: RemoveOutcomePriorityInput,
      reduce(state, input) {
        const segment = findSegment(state, input.segmentId);
        const index = segment.outcomePriorities.findIndex(
          (p) => p.id === input.id,
        );
        if (index === -1) {
          throw new OutcomePriorityNotFoundError(
            `Outcome priority ${input.id} not found.`,
          );
        }
        segment.outcomePriorities.splice(index, 1);
      },
    }),
    reorderOutcomePriorities: scopes.global({
      description: "Reorder a segment's outcome priorities.",
      input: ReorderOutcomePrioritiesInput,
      reduce(state, input) {
        const segment = findSegment(state, input.segmentId);
        for (const id of input.ids) {
          if (!segment.outcomePriorities.some((p) => p.id === id)) {
            throw new OutcomePriorityNotFoundError(
              `Outcome priority ${id} not found.`,
            );
          }
        }
        reorderById(
          segment.outcomePriorities,
          input.ids,
          input.insertBefore ?? null,
        );
      },
    }),
    addSegmentEvidence: scopes.global({
      description: "Add a piece of evidence to a segment.",
      input: AddSegmentEvidenceInput,
      errors: [DuplicateEvidenceIdError],
      reduce(state, input) {
        const segment = findSegment(state, input.segmentId);
        if (segment.evidence.some((e) => e.id === input.id)) {
          throw new DuplicateEvidenceIdError(
            `Evidence ${input.id} already exists.`,
          );
        }
        insertItem(
          segment.evidence,
          {
            id: input.id,
            source: input.source,
            content: input.content,
            recordedAt: input.recordedAt ?? null,
          },
          input.insertBefore ?? null,
        );
      },
    }),
    updateSegmentEvidence: scopes.global({
      description: "Update a piece of a segment's evidence.",
      input: UpdateSegmentEvidenceInput,
      errors: [EvidenceNotFoundError],
      reduce(state, input) {
        const segment = findSegment(state, input.segmentId);
        const evidence = segment.evidence.find((e) => e.id === input.id);
        if (!evidence) {
          throw new EvidenceNotFoundError(`Evidence ${input.id} not found.`);
        }
        if (input.source) evidence.source = input.source;
        if (input.content) evidence.content = input.content;
        if (input.recordedAt) evidence.recordedAt = input.recordedAt;
      },
    }),
    removeSegmentEvidence: scopes.global({
      description: "Remove a piece of evidence from a segment.",
      input: RemoveSegmentEvidenceInput,
      reduce(state, input) {
        const segment = findSegment(state, input.segmentId);
        const index = segment.evidence.findIndex((e) => e.id === input.id);
        if (index === -1) {
          throw new EvidenceNotFoundError(`Evidence ${input.id} not found.`);
        }
        segment.evidence.splice(index, 1);
      },
    }),
  }),
});
