/**
 * Version 1 of the Problem Sheet document model: its metadata, its state
 * types and its operations' inputs. Migrated from the stored specification by
 * ph migrate; with the modules, this file is now the model's source of truth.
 */
import { defineDocumentModel, ph } from "document-model";

export const Motivation = ph.enum("Motivation", {
  values: ["LOVE_TO", "WANT_TO", "NEED_TO", "HAVE_TO", "HATE_TO", "CANNOT"],
});

export const JobStatement = ph.object("JobStatement", {
  fields: {
    motivation: ph.ref(Motivation, { required: true }),
    verb: ph.String({ required: true }),
    object: ph.String({ required: true }),
    clarifier: ph.String(),
  },
});

export const JobMapStep = ph.enum("JobMapStep", {
  values: [
    "DEFINE",
    "LOCATE",
    "PREPARE",
    "CONFIRM",
    "EXECUTE",
    "MONITOR",
    "MODIFY",
    "CONCLUDE",
  ],
});

export const JobStep = ph.object("JobStep", {
  fields: {
    id: ph.OID({ required: true }),
    name: ph.String({ required: true }),
    category: ph.ref(JobMapStep, { required: true }),
    description: ph.String(),
  },
});

export const RoleKind = ph.enum("RoleKind", { values: ["PRIMARY", "SUPPORT"] });

export const SpecializedJob = ph.object("SpecializedJob", {
  fields: {
    motivation: ph.ref(Motivation, { required: true }),
    verb: ph.String({ required: true }),
    object: ph.String({ required: true }),
    clarifier: ph.String(),
    steps: ph.list(ph.ref(JobStep, { required: true }), { required: true }),
  },
});

export const Role = ph.object("Role", {
  fields: {
    id: ph.OID({ required: true }),
    name: ph.String({ required: true }),
    description: ph.String(),
    context: ph.String(),
    kind: ph.ref(RoleKind, { required: true }),
    specializedJob: ph.ref(SpecializedJob),
  },
});

export const OutcomeDirection = ph.enum("OutcomeDirection", {
  values: ["INCREASE", "DECREASE", "SATISFY", "AVOID"],
});

export const OutcomeScope = ph.enum("OutcomeScope", {
  values: ["CORE", "SPECIALIZED", "OPERATIONAL"],
});

export const Outcome = ph.object("Outcome", {
  fields: {
    id: ph.OID({ required: true }),
    direction: ph.ref(OutcomeDirection, { required: true }),
    metric: ph.String(),
    object: ph.String({ required: true }),
    clarifier: ph.String(),
    scope: ph.ref(OutcomeScope, { required: true }),
    role: ph.OID(),
    relatedStep: ph.OID(),
    notes: ph.String(),
  },
});

export const Severity = ph.enum("Severity", {
  values: ["LOW", "MEDIUM", "HIGH"],
});

export const Constraint = ph.object("Constraint", {
  fields: {
    id: ph.OID({ required: true }),
    description: ph.String({ required: true }),
    severity: ph.ref(Severity, { required: true }),
    notes: ph.String(),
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

export const ProblemSheetState = ph.object("ProblemSheetState", {
  fields: {
    context: ph.String(),
    coreJob: ph.ref(JobStatement),
    coreJobSteps: ph.list(ph.ref(JobStep, { required: true }), {
      required: true,
    }),
    roles: ph.list(ph.ref(Role, { required: true }), { required: true }),
    outcomes: ph.list(ph.ref(Outcome, { required: true }), { required: true }),
    constraints: ph.list(ph.ref(Constraint, { required: true }), {
      required: true,
    }),
    agentFeedback: ph.ref(AgentFeedback, { required: true }),
  },
});

export const SetContextInput = ph.input("SetContextInput", {
  fields: { context: ph.String({ required: true }) },
});

export const ClearContextInput = ph.input("ClearContextInput", {
  fields: { _: ph.Boolean() },
});

export const SetCoreJobInput = ph.input("SetCoreJobInput", {
  fields: {
    motivation: ph.ref(Motivation, { required: true }),
    verb: ph.String({ required: true }),
    object: ph.String({ required: true }),
    clarifier: ph.String(),
  },
});

export const UpdateCoreJobInput = ph.input("UpdateCoreJobInput", {
  fields: {
    motivation: ph.ref(Motivation),
    verb: ph.String(),
    object: ph.String(),
    clarifier: ph.String(),
  },
});

export const ClearCoreJobInput = ph.input("ClearCoreJobInput", {
  fields: { _: ph.Boolean() },
});

export const AddJobStepInput = ph.input("AddJobStepInput", {
  fields: {
    id: ph.OID({ required: true }),
    name: ph.String({ required: true }),
    category: ph.ref(JobMapStep, { required: true }),
    description: ph.String(),
    insertBefore: ph.OID(),
  },
});

export const UpdateJobStepInput = ph.input("UpdateJobStepInput", {
  fields: {
    id: ph.OID({ required: true }),
    name: ph.String(),
    category: ph.ref(JobMapStep),
    description: ph.String(),
  },
});

export const RemoveJobStepInput = ph.input("RemoveJobStepInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const ReorderJobStepsInput = ph.input("ReorderJobStepsInput", {
  fields: {
    ids: ph.list(ph.OID({ required: true }), { required: true }),
    insertBefore: ph.OID(),
  },
});

export const AddRoleInput = ph.input("AddRoleInput", {
  fields: {
    id: ph.OID({ required: true }),
    name: ph.String({ required: true }),
    kind: ph.ref(RoleKind, { required: true }),
    description: ph.String(),
    context: ph.String(),
    insertBefore: ph.OID(),
  },
});

export const UpdateRoleInput = ph.input("UpdateRoleInput", {
  fields: {
    id: ph.OID({ required: true }),
    name: ph.String(),
    kind: ph.ref(RoleKind),
    description: ph.String(),
    context: ph.String(),
  },
});

export const RemoveRoleInput = ph.input("RemoveRoleInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const ReorderRolesInput = ph.input("ReorderRolesInput", {
  fields: {
    ids: ph.list(ph.OID({ required: true }), { required: true }),
    insertBefore: ph.OID(),
  },
});

export const SetRoleSpecializedJobInput = ph.input(
  "SetRoleSpecializedJobInput",
  {
    fields: {
      roleId: ph.OID({ required: true }),
      motivation: ph.ref(Motivation, { required: true }),
      verb: ph.String({ required: true }),
      object: ph.String({ required: true }),
      clarifier: ph.String(),
    },
  },
);

export const UpdateRoleSpecializedJobInput = ph.input(
  "UpdateRoleSpecializedJobInput",
  {
    fields: {
      roleId: ph.OID({ required: true }),
      motivation: ph.ref(Motivation),
      verb: ph.String(),
      object: ph.String(),
      clarifier: ph.String(),
    },
  },
);

export const ClearRoleSpecializedJobInput = ph.input(
  "ClearRoleSpecializedJobInput",
  { fields: { roleId: ph.OID({ required: true }) } },
);

export const AddSpecializedJobStepInput = ph.input(
  "AddSpecializedJobStepInput",
  {
    fields: {
      roleId: ph.OID({ required: true }),
      id: ph.OID({ required: true }),
      name: ph.String({ required: true }),
      category: ph.ref(JobMapStep, { required: true }),
      description: ph.String(),
      insertBefore: ph.OID(),
    },
  },
);

export const UpdateSpecializedJobStepInput = ph.input(
  "UpdateSpecializedJobStepInput",
  {
    fields: {
      roleId: ph.OID({ required: true }),
      id: ph.OID({ required: true }),
      name: ph.String(),
      category: ph.ref(JobMapStep),
      description: ph.String(),
    },
  },
);

export const RemoveSpecializedJobStepInput = ph.input(
  "RemoveSpecializedJobStepInput",
  {
    fields: {
      roleId: ph.OID({ required: true }),
      id: ph.OID({ required: true }),
    },
  },
);

export const ReorderSpecializedJobStepsInput = ph.input(
  "ReorderSpecializedJobStepsInput",
  {
    fields: {
      roleId: ph.OID({ required: true }),
      ids: ph.list(ph.OID({ required: true }), { required: true }),
      insertBefore: ph.OID(),
    },
  },
);

export const AddOutcomeInput = ph.input("AddOutcomeInput", {
  fields: {
    id: ph.OID({ required: true }),
    direction: ph.ref(OutcomeDirection, { required: true }),
    object: ph.String({ required: true }),
    scope: ph.ref(OutcomeScope, { required: true }),
    metric: ph.String(),
    clarifier: ph.String(),
    role: ph.OID(),
    relatedStep: ph.OID(),
    notes: ph.String(),
    insertBefore: ph.OID(),
  },
});

export const UpdateOutcomeInput = ph.input("UpdateOutcomeInput", {
  fields: {
    id: ph.OID({ required: true }),
    direction: ph.ref(OutcomeDirection),
    object: ph.String(),
    scope: ph.ref(OutcomeScope),
    metric: ph.String(),
    clarifier: ph.String(),
    role: ph.OID(),
    relatedStep: ph.OID(),
    notes: ph.String(),
  },
});

export const RemoveOutcomeInput = ph.input("RemoveOutcomeInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const ReorderOutcomesInput = ph.input("ReorderOutcomesInput", {
  fields: {
    ids: ph.list(ph.OID({ required: true }), { required: true }),
    insertBefore: ph.OID(),
  },
});

export const ClearOutcomeMetricInput = ph.input("ClearOutcomeMetricInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const ClearOutcomeRoleInput = ph.input("ClearOutcomeRoleInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const ClearOutcomeStepInput = ph.input("ClearOutcomeStepInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const AddConstraintInput = ph.input("AddConstraintInput", {
  fields: {
    id: ph.OID({ required: true }),
    description: ph.String({ required: true }),
    severity: ph.ref(Severity, { required: true }),
    notes: ph.String(),
    insertBefore: ph.OID(),
  },
});

export const UpdateConstraintInput = ph.input("UpdateConstraintInput", {
  fields: {
    id: ph.OID({ required: true }),
    description: ph.String(),
    severity: ph.ref(Severity),
    notes: ph.String(),
  },
});

export const RemoveConstraintInput = ph.input("RemoveConstraintInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const ReorderConstraintsInput = ph.input("ReorderConstraintsInput", {
  fields: {
    ids: ph.list(ph.OID({ required: true }), { required: true }),
    insertBefore: ph.OID(),
  },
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

export const problemSheetModel = defineDocumentModel({
  id: "powerhouse/problem-sheet",
  name: "Problem Sheet",
  description:
    "The Problem Sheet is used by product builders in Vetra Studio to define the universal problem a product solves. The builder records the single core functional job as an Outcome-Driven Innovation job statement (motivation, verb, object, clarifier), the optional job steps drawn from ODI's universal job map, the roles that execute or support the job (primary roles may carry a specialized job), the measurable outcomes that define success (scoped CORE, SPECIALIZED, or OPERATIONAL), and the constraints that limit execution. Agents may attach feedback suggestions that the builder accepts or dismisses.\n\nThe Problem Sheet is deliberately segment-agnostic: outcome importance and satisfaction scores are not stored here — they live on the Audience Sheet, scored per segment. It does not hold positioning or visual identity (Brand Sheet) or proposed changes (Feature). It is the stable, universal definition of what the product does.",
  extension: "prs",
  version: 1,
  author: { name: "Claude", website: "https://powerhouse.inc" },

  scopes: {
    global: {
      schema: ProblemSheetState,
      initialValue: {
        context: null,
        coreJob: null,
        coreJobSteps: [],
        roles: [],
        outcomes: [],
        constraints: [],
        agentFeedback: {
          readyForFeedback: false,
          suggestions: [],
        },
      },
    },
  },
});
