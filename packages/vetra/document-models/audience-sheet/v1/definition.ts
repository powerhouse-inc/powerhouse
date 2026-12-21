/**
 * Version 1 of the Audience Sheet document model: its metadata, its state
 * types and its operations' inputs. Migrated from the stored specification by
 * ph migrate; with the modules, this file is now the model's source of truth.
 */
import { defineDocumentModel, ph } from "document-model";

export const RoleRef = ph.object("RoleRef", {
  fields: {
    id: ph.OID({ required: true }),
    documentId: ph.PHID({ required: true }),
    objectId: ph.OID({ required: true }),
    name: ph.String(),
    kind: ph.String(),
  },
});

export const OutcomeRef = ph.object("OutcomeRef", {
  fields: {
    documentId: ph.PHID({ required: true }),
    objectId: ph.OID({ required: true }),
    statement: ph.String(),
    scope: ph.String(),
  },
});

export const EvidenceSource = ph.enum("EvidenceSource", {
  values: ["BUILDER", "AI_SIMULATION", "USER_RESEARCH"],
});

export const OutcomePriority = ph.object("OutcomePriority", {
  fields: {
    id: ph.OID({ required: true }),
    outcome: ph.ref(OutcomeRef, { required: true }),
    importance: ph.Int({ required: true }),
    satisfaction: ph.Int({ required: true }),
    opportunity: ph.Float({ required: true }),
    source: ph.ref(EvidenceSource, { required: true }),
    notes: ph.String(),
  },
});

export const Evidence = ph.object("Evidence", {
  fields: {
    id: ph.OID({ required: true }),
    source: ph.ref(EvidenceSource, { required: true }),
    recordedAt: ph.DateTime(),
    content: ph.String({ required: true }),
  },
});

export const Segment = ph.object("Segment", {
  fields: {
    id: ph.OID({ required: true }),
    name: ph.String({ required: true }),
    description: ph.String(),
    roles: ph.list(ph.ref(RoleRef, { required: true }), { required: true }),
    outcomePriorities: ph.list(ph.ref(OutcomePriority, { required: true }), {
      required: true,
    }),
    evidence: ph.list(ph.ref(Evidence, { required: true }), { required: true }),
  },
});

export const SuggestionDecision = ph.enum("SuggestionDecision", {
  values: ["ACCEPTED", "DISMISSED"],
});

export const SuggestionResolution = ph.object("SuggestionResolution", {
  fields: {
    resolvedAt: ph.DateTime({ required: true }),
    decision: ph.ref(SuggestionDecision, { required: true }),
    comment: ph.String(),
    changeApplied: ph.Boolean({ required: true }),
  },
});

export const Suggestion = ph.object("Suggestion", {
  fields: {
    id: ph.OID({ required: true }),
    createdAt: ph.DateTime({ required: true }),
    agent: ph.String({ required: true }),
    content: ph.String({ required: true }),
    resolution: ph.ref(SuggestionResolution),
  },
});

export const AgentFeedback = ph.object("AgentFeedback", {
  fields: {
    readyForFeedback: ph.Boolean({ required: true }),
    suggestions: ph.list(ph.ref(Suggestion, { required: true }), {
      required: true,
    }),
  },
});

export const AudienceSheetState = ph.object("AudienceSheetState", {
  fields: {
    segments: ph.list(ph.ref(Segment, { required: true }), { required: true }),
    agentFeedback: ph.ref(AgentFeedback, { required: true }),
  },
});

export const AddSegmentInput = ph.input("AddSegmentInput", {
  fields: {
    id: ph.OID({ required: true }),
    name: ph.String({ required: true }),
    description: ph.String(),
    insertBefore: ph.OID(),
  },
});

export const UpdateSegmentInput = ph.input("UpdateSegmentInput", {
  fields: {
    id: ph.OID({ required: true }),
    name: ph.String(),
    description: ph.String(),
  },
});

export const RemoveSegmentInput = ph.input("RemoveSegmentInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const ReorderSegmentsInput = ph.input("ReorderSegmentsInput", {
  fields: {
    ids: ph.list(ph.OID({ required: true }), { required: true }),
    insertBefore: ph.OID(),
  },
});

export const AddSegmentRoleInput = ph.input("AddSegmentRoleInput", {
  fields: {
    segmentId: ph.OID({ required: true }),
    id: ph.OID({ required: true }),
    documentId: ph.PHID({ required: true }),
    objectId: ph.OID({ required: true }),
    name: ph.String(),
    kind: ph.String(),
    insertBefore: ph.OID(),
  },
});

export const UpdateSegmentRoleSnippetInput = ph.input(
  "UpdateSegmentRoleSnippetInput",
  {
    fields: {
      segmentId: ph.OID({ required: true }),
      id: ph.OID({ required: true }),
      name: ph.String(),
      kind: ph.String(),
    },
  },
);

export const RemoveSegmentRoleInput = ph.input("RemoveSegmentRoleInput", {
  fields: {
    segmentId: ph.OID({ required: true }),
    id: ph.OID({ required: true }),
  },
});

export const ReorderSegmentRolesInput = ph.input("ReorderSegmentRolesInput", {
  fields: {
    segmentId: ph.OID({ required: true }),
    ids: ph.list(ph.OID({ required: true }), { required: true }),
    insertBefore: ph.OID(),
  },
});

export const AddOutcomePriorityInput = ph.input("AddOutcomePriorityInput", {
  fields: {
    segmentId: ph.OID({ required: true }),
    id: ph.OID({ required: true }),
    outcomeDocumentId: ph.PHID({ required: true }),
    outcomeObjectId: ph.OID({ required: true }),
    outcomeStatement: ph.String(),
    outcomeScope: ph.String(),
    importance: ph.Int({ required: true }),
    satisfaction: ph.Int({ required: true }),
    source: ph.ref(EvidenceSource, { required: true }),
    notes: ph.String(),
    insertBefore: ph.OID(),
  },
});

export const UpdateOutcomePriorityInput = ph.input(
  "UpdateOutcomePriorityInput",
  {
    fields: {
      segmentId: ph.OID({ required: true }),
      id: ph.OID({ required: true }),
      importance: ph.Int(),
      satisfaction: ph.Int(),
      source: ph.ref(EvidenceSource),
      notes: ph.String(),
    },
  },
);

export const UpdateOutcomePrioritySnippetInput = ph.input(
  "UpdateOutcomePrioritySnippetInput",
  {
    fields: {
      segmentId: ph.OID({ required: true }),
      id: ph.OID({ required: true }),
      statement: ph.String(),
      scope: ph.String(),
    },
  },
);

export const RemoveOutcomePriorityInput = ph.input(
  "RemoveOutcomePriorityInput",
  {
    fields: {
      segmentId: ph.OID({ required: true }),
      id: ph.OID({ required: true }),
    },
  },
);

export const ReorderOutcomePrioritiesInput = ph.input(
  "ReorderOutcomePrioritiesInput",
  {
    fields: {
      segmentId: ph.OID({ required: true }),
      ids: ph.list(ph.OID({ required: true }), { required: true }),
      insertBefore: ph.OID(),
    },
  },
);

export const AddSegmentEvidenceInput = ph.input("AddSegmentEvidenceInput", {
  fields: {
    segmentId: ph.OID({ required: true }),
    id: ph.OID({ required: true }),
    source: ph.ref(EvidenceSource, { required: true }),
    content: ph.String({ required: true }),
    recordedAt: ph.DateTime(),
    insertBefore: ph.OID(),
  },
});

export const UpdateSegmentEvidenceInput = ph.input(
  "UpdateSegmentEvidenceInput",
  {
    fields: {
      segmentId: ph.OID({ required: true }),
      id: ph.OID({ required: true }),
      source: ph.ref(EvidenceSource),
      content: ph.String(),
      recordedAt: ph.DateTime(),
    },
  },
);

export const RemoveSegmentEvidenceInput = ph.input(
  "RemoveSegmentEvidenceInput",
  {
    fields: {
      segmentId: ph.OID({ required: true }),
      id: ph.OID({ required: true }),
    },
  },
);

export const SetReadyForFeedbackInput = ph.input("SetReadyForFeedbackInput", {
  fields: { ready: ph.Boolean({ required: true }) },
});

export const AddSuggestionInput = ph.input("AddSuggestionInput", {
  fields: {
    id: ph.OID({ required: true }),
    createdAt: ph.DateTime({ required: true }),
    agent: ph.String({ required: true }),
    content: ph.String({ required: true }),
  },
});

export const ResolveSuggestionInput = ph.input("ResolveSuggestionInput", {
  fields: {
    id: ph.OID({ required: true }),
    resolvedAt: ph.DateTime({ required: true }),
    decision: ph.ref(SuggestionDecision, { required: true }),
    comment: ph.String(),
    changeApplied: ph.Boolean({ required: true }),
  },
});

export const RemoveSuggestionInput = ph.input("RemoveSuggestionInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const audienceSheetModel = defineDocumentModel({
  id: "powerhouse/audience-sheet",
  name: "Audience Sheet",
  description:
    "The Audience Sheet is used by product builders in Vetra Studio to define the market segments a product targets and how each segment prioritizes the product's outcomes. For each segment the builder records the roles that operate in it (referenced from the Problem Sheet as cached snippets) and scores the Problem Sheet's outcomes by importance and satisfaction (1-10); the opportunity score is derived. Segments and priorities can carry evidence tagged by source (builder, AI simulation, user research). Agents may attach feedback suggestions that the builder accepts or dismisses.\n\nMarket segment is a strategic concept: it does not change what the product does (Problem Sheet) or its identity (Brand Sheet), only who it is for and which outcomes matter most. The same outcome scored very differently across segments is how segments are distinguished.",
  extension: "aus",
  version: 1,
  author: { name: "Claude", website: "https://powerhouse.inc" },

  scopes: {
    global: {
      schema: AudienceSheetState,
      initialValue: {
        segments: [],
        agentFeedback: {
          readyForFeedback: false,
          suggestions: [],
        },
      },
    },
  },
});
