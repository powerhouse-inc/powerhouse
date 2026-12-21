/**
 * Version 1 of the Feature document model: its metadata, its state
 * types and its operations' inputs. Migrated from the stored specification by
 * ph migrate; with the modules, this file is now the model's source of truth.
 */
import { defineDocumentModel, ph } from "document-model";

export const FeatureScope = ph.enum("FeatureScope", {
  values: ["MICRO_MVP", "MARKET_MVP", "INCREMENTAL", "MAINTENANCE"],
});

export const OutcomeRef = ph.object("OutcomeRef", {
  fields: {
    documentId: ph.PHID({ required: true }),
    objectId: ph.OID({ required: true }),
    statement: ph.String(),
    scope: ph.String(),
  },
});

export const OutcomeTarget = ph.object("OutcomeTarget", {
  fields: {
    id: ph.OID({ required: true }),
    outcome: ph.ref(OutcomeRef, { required: true }),
    expectedImportanceChange: ph.Int(),
    expectedSatisfactionChange: ph.Int(),
    notes: ph.String(),
  },
});

export const SegmentRef = ph.object("SegmentRef", {
  fields: {
    id: ph.OID({ required: true }),
    documentId: ph.PHID({ required: true }),
    objectId: ph.OID({ required: true }),
    name: ph.String(),
    description: ph.String(),
  },
});

export const RoleRef = ph.object("RoleRef", {
  fields: {
    documentId: ph.PHID({ required: true }),
    objectId: ph.OID({ required: true }),
    name: ph.String(),
    kind: ph.String(),
  },
});

export const JobStepRef = ph.object("JobStepRef", {
  fields: {
    documentId: ph.PHID({ required: true }),
    objectId: ph.OID({ required: true }),
    name: ph.String(),
    category: ph.String(),
  },
});

export const Confidence = ph.enum("Confidence", {
  values: ["LOW", "MEDIUM", "HIGH"],
});

export const Effort = ph.enum("Effort", {
  values: ["SMALL", "MEDIUM", "LARGE"],
});

export const Impact = ph.enum("Impact", { values: ["LOW", "MEDIUM", "HIGH"] });

export const EvidenceSource = ph.enum("EvidenceSource", {
  values: ["BUILDER", "AI_SIMULATION", "USER_RESEARCH"],
});

export const Evidence = ph.object("Evidence", {
  fields: {
    id: ph.OID({ required: true }),
    source: ph.ref(EvidenceSource, { required: true }),
    recordedAt: ph.DateTime(),
    content: ph.String({ required: true }),
  },
});

export const FeatureStatus = ph.enum("FeatureStatus", {
  values: [
    "PROPOSED",
    "EVALUATING",
    "COMMITTED",
    "IN_SPEC",
    "ARCHIVED",
    "PARKED",
  ],
});

export const PromotionEvent = ph.object("PromotionEvent", {
  fields: {
    promotedAt: ph.DateTime({ required: true }),
    promotedBy: ph.String(),
    rationale: ph.String(),
  },
});

export const FeatureRef = ph.object("FeatureRef", {
  fields: {
    documentId: ph.PHID({ required: true }),
    name: ph.String(),
    status: ph.String(),
  },
});

export const WbsRef = ph.object("WbsRef", {
  fields: {
    documentId: ph.PHID({ required: true }),
    name: ph.String(),
    status: ph.String(),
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

export const FeatureState = ph.object("FeatureState", {
  fields: {
    name: ph.String(),
    summary: ph.String(),
    scope: ph.ref(FeatureScope, { required: true }),
    premise: ph.String(),
    expectedEffect: ph.String(),
    reasoning: ph.String(),
    targets: ph.list(ph.ref(OutcomeTarget, { required: true }), {
      required: true,
    }),
    segments: ph.list(ph.ref(SegmentRef, { required: true }), {
      required: true,
    }),
    role: ph.ref(RoleRef),
    relatedStep: ph.ref(JobStepRef),
    confidence: ph.ref(Confidence),
    effort: ph.ref(Effort),
    impact: ph.ref(Impact),
    targetRelease: ph.String(),
    evidence: ph.list(ph.ref(Evidence, { required: true }), { required: true }),
    notes: ph.String(),
    status: ph.ref(FeatureStatus, { required: true }),
    promotion: ph.ref(PromotionEvent),
    parentFeature: ph.ref(FeatureRef),
    wbs: ph.ref(WbsRef),
    agentFeedback: ph.ref(AgentFeedback, { required: true }),
  },
});

export const SetFeatureNameInput = ph.input("SetFeatureNameInput", {
  fields: { name: ph.String({ required: true }) },
});

export const ClearFeatureNameInput = ph.input("ClearFeatureNameInput", {
  fields: { _: ph.Boolean() },
});

export const SetSummaryInput = ph.input("SetSummaryInput", {
  fields: { summary: ph.String({ required: true }) },
});

export const ClearSummaryInput = ph.input("ClearSummaryInput", {
  fields: { _: ph.Boolean() },
});

export const SetScopeInput = ph.input("SetScopeInput", {
  fields: { scope: ph.ref(FeatureScope, { required: true }) },
});

export const SetPremiseInput = ph.input("SetPremiseInput", {
  fields: { premise: ph.String({ required: true }) },
});

export const ClearPremiseInput = ph.input("ClearPremiseInput", {
  fields: { _: ph.Boolean() },
});

export const SetExpectedEffectInput = ph.input("SetExpectedEffectInput", {
  fields: { expectedEffect: ph.String({ required: true }) },
});

export const ClearExpectedEffectInput = ph.input("ClearExpectedEffectInput", {
  fields: { _: ph.Boolean() },
});

export const SetReasoningInput = ph.input("SetReasoningInput", {
  fields: { reasoning: ph.String({ required: true }) },
});

export const ClearReasoningInput = ph.input("ClearReasoningInput", {
  fields: { _: ph.Boolean() },
});

export const SetNotesInput = ph.input("SetNotesInput", {
  fields: { notes: ph.String({ required: true }) },
});

export const ClearNotesInput = ph.input("ClearNotesInput", {
  fields: { _: ph.Boolean() },
});

export const SetTargetReleaseInput = ph.input("SetTargetReleaseInput", {
  fields: { targetRelease: ph.String({ required: true }) },
});

export const ClearTargetReleaseInput = ph.input("ClearTargetReleaseInput", {
  fields: { _: ph.Boolean() },
});

export const SetConfidenceInput = ph.input("SetConfidenceInput", {
  fields: { confidence: ph.ref(Confidence, { required: true }) },
});

export const SetEffortInput = ph.input("SetEffortInput", {
  fields: { effort: ph.ref(Effort, { required: true }) },
});

export const SetImpactInput = ph.input("SetImpactInput", {
  fields: { impact: ph.ref(Impact, { required: true }) },
});

export const ClearEstimatesInput = ph.input("ClearEstimatesInput", {
  fields: { _: ph.Boolean() },
});

export const AddOutcomeTargetInput = ph.input("AddOutcomeTargetInput", {
  fields: {
    id: ph.OID({ required: true }),
    outcomeDocumentId: ph.PHID({ required: true }),
    outcomeObjectId: ph.OID({ required: true }),
    outcomeStatement: ph.String(),
    outcomeScope: ph.String(),
    expectedImportanceChange: ph.Int(),
    expectedSatisfactionChange: ph.Int(),
    notes: ph.String(),
    insertBefore: ph.OID(),
  },
});

export const UpdateOutcomeTargetInput = ph.input("UpdateOutcomeTargetInput", {
  fields: {
    id: ph.OID({ required: true }),
    expectedImportanceChange: ph.Int(),
    expectedSatisfactionChange: ph.Int(),
    notes: ph.String(),
  },
});

export const UpdateOutcomeTargetSnippetInput = ph.input(
  "UpdateOutcomeTargetSnippetInput",
  {
    fields: {
      id: ph.OID({ required: true }),
      statement: ph.String(),
      scope: ph.String(),
    },
  },
);

export const RemoveOutcomeTargetInput = ph.input("RemoveOutcomeTargetInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const ReorderOutcomeTargetsInput = ph.input(
  "ReorderOutcomeTargetsInput",
  {
    fields: {
      ids: ph.list(ph.OID({ required: true }), { required: true }),
      insertBefore: ph.OID(),
    },
  },
);

export const AddSegmentRefInput = ph.input("AddSegmentRefInput", {
  fields: {
    id: ph.OID({ required: true }),
    documentId: ph.PHID({ required: true }),
    objectId: ph.OID({ required: true }),
    name: ph.String(),
    description: ph.String(),
    insertBefore: ph.OID(),
  },
});

export const UpdateSegmentRefSnippetInput = ph.input(
  "UpdateSegmentRefSnippetInput",
  {
    fields: {
      id: ph.OID({ required: true }),
      name: ph.String(),
      description: ph.String(),
    },
  },
);

export const RemoveSegmentRefInput = ph.input("RemoveSegmentRefInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const ReorderSegmentRefsInput = ph.input("ReorderSegmentRefsInput", {
  fields: {
    ids: ph.list(ph.OID({ required: true }), { required: true }),
    insertBefore: ph.OID(),
  },
});

export const SetRoleInput = ph.input("SetRoleInput", {
  fields: {
    documentId: ph.PHID({ required: true }),
    objectId: ph.OID({ required: true }),
    name: ph.String(),
    kind: ph.String(),
  },
});

export const UpdateRoleSnippetInput = ph.input("UpdateRoleSnippetInput", {
  fields: { name: ph.String(), kind: ph.String() },
});

export const ClearRoleInput = ph.input("ClearRoleInput", {
  fields: { _: ph.Boolean() },
});

export const SetRelatedStepInput = ph.input("SetRelatedStepInput", {
  fields: {
    documentId: ph.PHID({ required: true }),
    objectId: ph.OID({ required: true }),
    name: ph.String(),
    category: ph.String(),
  },
});

export const UpdateRelatedStepSnippetInput = ph.input(
  "UpdateRelatedStepSnippetInput",
  { fields: { name: ph.String(), category: ph.String() } },
);

export const ClearRelatedStepInput = ph.input("ClearRelatedStepInput", {
  fields: { _: ph.Boolean() },
});

export const SetParentFeatureInput = ph.input("SetParentFeatureInput", {
  fields: {
    documentId: ph.PHID({ required: true }),
    name: ph.String(),
    status: ph.String(),
  },
});

export const UpdateParentFeatureSnippetInput = ph.input(
  "UpdateParentFeatureSnippetInput",
  { fields: { name: ph.String(), status: ph.String() } },
);

export const ClearParentFeatureInput = ph.input("ClearParentFeatureInput", {
  fields: { _: ph.Boolean() },
});

export const SetWbsInput = ph.input("SetWbsInput", {
  fields: {
    documentId: ph.PHID({ required: true }),
    name: ph.String(),
    status: ph.String(),
  },
});

export const UpdateWbsSnippetInput = ph.input("UpdateWbsSnippetInput", {
  fields: { name: ph.String(), status: ph.String() },
});

export const ClearWbsInput = ph.input("ClearWbsInput", {
  fields: { _: ph.Boolean() },
});

export const StartEvaluationInput = ph.input("StartEvaluationInput", {
  fields: { _: ph.Boolean() },
});

export const CommitFeatureInput = ph.input("CommitFeatureInput", {
  fields: { _: ph.Boolean() },
});

export const PromoteToSpecInput = ph.input("PromoteToSpecInput", {
  fields: {
    promotedAt: ph.DateTime({ required: true }),
    promotedBy: ph.String(),
    rationale: ph.String(),
  },
});

export const ArchiveFeatureInput = ph.input("ArchiveFeatureInput", {
  fields: { reason: ph.String() },
});

export const ParkFeatureInput = ph.input("ParkFeatureInput", {
  fields: { reason: ph.String() },
});

export const ReopenFeatureInput = ph.input("ReopenFeatureInput", {
  fields: { _: ph.Boolean() },
});

export const ClearPromotionInput = ph.input("ClearPromotionInput", {
  fields: { _: ph.Boolean() },
});

export const AddEvidenceInput = ph.input("AddEvidenceInput", {
  fields: {
    id: ph.OID({ required: true }),
    source: ph.ref(EvidenceSource, { required: true }),
    content: ph.String({ required: true }),
    recordedAt: ph.DateTime(),
    insertBefore: ph.OID(),
  },
});

export const UpdateEvidenceInput = ph.input("UpdateEvidenceInput", {
  fields: {
    id: ph.OID({ required: true }),
    source: ph.ref(EvidenceSource),
    content: ph.String(),
    recordedAt: ph.DateTime(),
  },
});

export const RemoveEvidenceInput = ph.input("RemoveEvidenceInput", {
  fields: { id: ph.OID({ required: true }) },
});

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

export const featureModel = defineDocumentModel({
  id: "powerhouse/feature",
  name: "Feature",
  description:
    "The Feature document is used by product builders in Vetra Studio to capture a single proposed change to the product as a testable bet: by building this, specified segments are expected to experience specified outcome changes, for stated reasons. It holds the premise / expected-effect / reasoning triad, outcome targets (cached references to Problem Sheet outcomes with optional projected importance and satisfaction deltas), the segments it serves (cached references to Audience Sheet segments), optional role and job-step references, coarse confidence/effort/impact estimates, evidence tagged by source, and a lifecycle status. Features decompose recursively via a parent-feature reference and link to a Work Breakdown Structure; both are cached snippets. Named lifecycle transitions carry the state-machine invariants.\n\nFeatures are the unit of work in Ideation once Brand, Problem, and Audience are settled. The four scopes (micro-MVP, market-MVP, incremental, maintenance) adjust how the studio treats the bet, not the schema. Cross-document references are stored as refreshable snippets so the document stays self-contained.",
  extension: "ftr",
  version: 1,
  author: { name: "Claude", website: "https://powerhouse.inc" },

  scopes: {
    global: {
      schema: FeatureState,
      initialValue: {
        name: null,
        summary: null,
        scope: "MICRO_MVP",
        premise: null,
        expectedEffect: null,
        reasoning: null,
        targets: [],
        segments: [],
        role: null,
        relatedStep: null,
        confidence: null,
        effort: null,
        impact: null,
        targetRelease: null,
        evidence: [],
        notes: null,
        status: "PROPOSED",
        promotion: null,
        parentFeature: null,
        wbs: null,
        agentFeedback: {
          readyForFeedback: false,
          suggestions: [],
        },
      },
    },
  },
});
