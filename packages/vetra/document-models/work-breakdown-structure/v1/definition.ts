/**
 * Version 1 of the Work Breakdown Structure document model: its metadata, its state
 * types and its operations' inputs. Migrated from the stored specification by
 * ph migrate; with the modules, this file is now the model's source of truth.
 */
import { defineDocumentModel, ph } from "document-model";

export const FeatureRef = ph.object("FeatureRef", {
  fields: {
    documentId: ph.PHID({ required: true }),
    name: ph.String(),
    status: ph.String(),
  },
});

export const WorkPackage = ph.object("WorkPackage", {
  fields: {
    id: ph.OID({ required: true }),
    parentPackageId: ph.OID(),
    name: ph.String({ required: true }),
    description: ph.String(),
  },
});

export const TaskKind = ph.enum("TaskKind", {
  values: [
    "SPEC_CHANGE",
    "IMPLEMENTATION",
    "INTEGRATION",
    "TESTING",
    "REVIEW",
    "DOCUMENTATION",
    "MAINTENANCE",
  ],
});

export const SpecRef = ph.object("SpecRef", {
  fields: {
    documentId: ph.PHID({ required: true }),
    name: ph.String(),
    kind: ph.String(),
  },
});

export const OutcomeRef = ph.object("OutcomeRef", {
  fields: {
    id: ph.OID({ required: true }),
    documentId: ph.PHID({ required: true }),
    objectId: ph.OID({ required: true }),
    statement: ph.String(),
    scope: ph.String(),
  },
});

export const TaskStatus = ph.enum("TaskStatus", {
  values: ["TODO", "IN_PROGRESS", "REVIEW", "DONE", "BLOCKED", "DROPPED"],
});

export const SessionRef = ph.object("SessionRef", {
  fields: {
    documentId: ph.PHID({ required: true }),
    agent: ph.String(),
    model: ph.String(),
  },
});

export const TaskRef = ph.object("TaskRef", {
  fields: {
    id: ph.OID({ required: true }),
    documentId: ph.PHID({ required: true }),
    objectId: ph.OID({ required: true }),
    name: ph.String(),
    status: ph.String(),
  },
});

export const Task = ph.object("Task", {
  fields: {
    id: ph.OID({ required: true }),
    packageId: ph.OID(),
    name: ph.String({ required: true }),
    description: ph.String(),
    taskKind: ph.list(ph.ref(TaskKind, { required: true }), { required: true }),
    targetSpec: ph.ref(SpecRef),
    targetOutcomes: ph.list(ph.ref(OutcomeRef, { required: true }), {
      required: true,
    }),
    acceptanceCriteria: ph.String(),
    status: ph.ref(TaskStatus, { required: true }),
    owner: ph.String(),
    session: ph.ref(SessionRef),
    plannedIn: ph.ref(SessionRef),
    dependsOn: ph.list(ph.ref(TaskRef, { required: true }), { required: true }),
    parentFeature: ph.ref(FeatureRef),
    startedAt: ph.DateTime(),
    completedAt: ph.DateTime(),
    notes: ph.String(),
  },
});

export const WbsStatus = ph.enum("WbsStatus", {
  values: ["DRAFT", "ACTIVE", "COMPLETE", "ARCHIVED"],
});

export const WorkBreakdownStructureState = ph.object(
  "WorkBreakdownStructureState",
  {
    fields: {
      feature: ph.ref(FeatureRef),
      name: ph.String(),
      description: ph.String(),
      packages: ph.list(ph.ref(WorkPackage, { required: true }), {
        required: true,
      }),
      tasks: ph.list(ph.ref(Task, { required: true }), { required: true }),
      status: ph.ref(WbsStatus, { required: true }),
    },
  },
);

export const SetWbsNameInput = ph.input("SetWbsNameInput", {
  fields: { name: ph.String({ required: true }) },
});

export const ClearWbsNameInput = ph.input("ClearWbsNameInput", {
  fields: { _: ph.Boolean() },
});

export const SetWbsDescriptionInput = ph.input("SetWbsDescriptionInput", {
  fields: { description: ph.String({ required: true }) },
});

export const ClearWbsDescriptionInput = ph.input("ClearWbsDescriptionInput", {
  fields: { _: ph.Boolean() },
});

export const SetFeatureInput = ph.input("SetFeatureInput", {
  fields: {
    documentId: ph.PHID({ required: true }),
    name: ph.String(),
    status: ph.String(),
  },
});

export const UpdateFeatureSnippetInput = ph.input("UpdateFeatureSnippetInput", {
  fields: { name: ph.String(), status: ph.String() },
});

export const ClearFeatureInput = ph.input("ClearFeatureInput", {
  fields: { _: ph.Boolean() },
});

export const ActivateWbsInput = ph.input("ActivateWbsInput", {
  fields: { _: ph.Boolean() },
});

export const CompleteWbsInput = ph.input("CompleteWbsInput", {
  fields: { _: ph.Boolean() },
});

export const ArchiveWbsInput = ph.input("ArchiveWbsInput", {
  fields: { _: ph.Boolean() },
});

export const ReopenWbsInput = ph.input("ReopenWbsInput", {
  fields: { _: ph.Boolean() },
});

export const AddPackageInput = ph.input("AddPackageInput", {
  fields: {
    id: ph.OID({ required: true }),
    name: ph.String({ required: true }),
    description: ph.String(),
    parentPackageId: ph.OID(),
    insertBefore: ph.OID(),
  },
});

export const UpdatePackageInput = ph.input("UpdatePackageInput", {
  fields: {
    id: ph.OID({ required: true }),
    name: ph.String(),
    description: ph.String(),
  },
});

export const MovePackageInput = ph.input("MovePackageInput", {
  fields: { id: ph.OID({ required: true }), parentPackageId: ph.OID() },
});

export const RemovePackageInput = ph.input("RemovePackageInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const ReorderPackagesInput = ph.input("ReorderPackagesInput", {
  fields: {
    ids: ph.list(ph.OID({ required: true }), { required: true }),
    insertBefore: ph.OID(),
  },
});

export const AddTaskInput = ph.input("AddTaskInput", {
  fields: {
    id: ph.OID({ required: true }),
    name: ph.String({ required: true }),
    taskKind: ph.list(ph.ref(TaskKind, { required: true }), { required: true }),
    packageId: ph.OID(),
    description: ph.String(),
    acceptanceCriteria: ph.String(),
    owner: ph.String(),
    insertBefore: ph.OID(),
  },
});

export const UpdateTaskInput = ph.input("UpdateTaskInput", {
  fields: {
    id: ph.OID({ required: true }),
    name: ph.String(),
    description: ph.String(),
    taskKind: ph.list(ph.ref(TaskKind, { required: true })),
    acceptanceCriteria: ph.String(),
    owner: ph.String(),
    notes: ph.String(),
  },
});

export const MoveTaskInput = ph.input("MoveTaskInput", {
  fields: {
    id: ph.OID({ required: true }),
    packageId: ph.OID(),
    insertBefore: ph.OID(),
  },
});

export const ReorderTasksInput = ph.input("ReorderTasksInput", {
  fields: {
    ids: ph.list(ph.OID({ required: true }), { required: true }),
    insertBefore: ph.OID(),
  },
});

export const RemoveTaskInput = ph.input("RemoveTaskInput", {
  fields: { id: ph.OID({ required: true }) },
});

export const SetTaskTargetSpecInput = ph.input("SetTaskTargetSpecInput", {
  fields: {
    taskId: ph.OID({ required: true }),
    documentId: ph.PHID({ required: true }),
    name: ph.String(),
    kind: ph.String(),
  },
});

export const UpdateTaskTargetSpecSnippetInput = ph.input(
  "UpdateTaskTargetSpecSnippetInput",
  {
    fields: {
      taskId: ph.OID({ required: true }),
      name: ph.String(),
      kind: ph.String(),
    },
  },
);

export const ClearTaskTargetSpecInput = ph.input("ClearTaskTargetSpecInput", {
  fields: { taskId: ph.OID({ required: true }) },
});

export const SetTaskParentFeatureInput = ph.input("SetTaskParentFeatureInput", {
  fields: {
    taskId: ph.OID({ required: true }),
    documentId: ph.PHID({ required: true }),
    name: ph.String(),
    status: ph.String(),
  },
});

export const UpdateTaskParentFeatureSnippetInput = ph.input(
  "UpdateTaskParentFeatureSnippetInput",
  {
    fields: {
      taskId: ph.OID({ required: true }),
      name: ph.String(),
      status: ph.String(),
    },
  },
);

export const ClearTaskParentFeatureInput = ph.input(
  "ClearTaskParentFeatureInput",
  { fields: { taskId: ph.OID({ required: true }) } },
);

export const SetTaskPlannedInInput = ph.input("SetTaskPlannedInInput", {
  fields: {
    taskId: ph.OID({ required: true }),
    documentId: ph.PHID({ required: true }),
    agent: ph.String(),
    model: ph.String(),
  },
});

export const UpdateTaskPlannedInSnippetInput = ph.input(
  "UpdateTaskPlannedInSnippetInput",
  {
    fields: {
      taskId: ph.OID({ required: true }),
      agent: ph.String(),
      model: ph.String(),
    },
  },
);

export const ClearTaskPlannedInInput = ph.input("ClearTaskPlannedInInput", {
  fields: { taskId: ph.OID({ required: true }) },
});

export const AddTaskOutcomeRefInput = ph.input("AddTaskOutcomeRefInput", {
  fields: {
    taskId: ph.OID({ required: true }),
    id: ph.OID({ required: true }),
    documentId: ph.PHID({ required: true }),
    objectId: ph.OID({ required: true }),
    statement: ph.String(),
    scope: ph.String(),
    insertBefore: ph.OID(),
  },
});

export const UpdateTaskOutcomeRefSnippetInput = ph.input(
  "UpdateTaskOutcomeRefSnippetInput",
  {
    fields: {
      taskId: ph.OID({ required: true }),
      id: ph.OID({ required: true }),
      statement: ph.String(),
      scope: ph.String(),
    },
  },
);

export const RemoveTaskOutcomeRefInput = ph.input("RemoveTaskOutcomeRefInput", {
  fields: {
    taskId: ph.OID({ required: true }),
    id: ph.OID({ required: true }),
  },
});

export const ReorderTaskOutcomeRefsInput = ph.input(
  "ReorderTaskOutcomeRefsInput",
  {
    fields: {
      taskId: ph.OID({ required: true }),
      ids: ph.list(ph.OID({ required: true }), { required: true }),
      insertBefore: ph.OID(),
    },
  },
);

export const AddTaskDependencyInput = ph.input("AddTaskDependencyInput", {
  fields: {
    taskId: ph.OID({ required: true }),
    id: ph.OID({ required: true }),
    documentId: ph.PHID({ required: true }),
    objectId: ph.OID({ required: true }),
    name: ph.String(),
    status: ph.String(),
  },
});

export const UpdateTaskDependencySnippetInput = ph.input(
  "UpdateTaskDependencySnippetInput",
  {
    fields: {
      taskId: ph.OID({ required: true }),
      id: ph.OID({ required: true }),
      name: ph.String(),
      status: ph.String(),
    },
  },
);

export const RemoveTaskDependencyInput = ph.input("RemoveTaskDependencyInput", {
  fields: {
    taskId: ph.OID({ required: true }),
    id: ph.OID({ required: true }),
  },
});

export const AssignTaskInput = ph.input("AssignTaskInput", {
  fields: {
    taskId: ph.OID({ required: true }),
    documentId: ph.PHID({ required: true }),
    agent: ph.String(),
    model: ph.String(),
    owner: ph.String(),
    startedAt: ph.DateTime({ required: true }),
  },
});

export const UpdateTaskSessionSnippetInput = ph.input(
  "UpdateTaskSessionSnippetInput",
  {
    fields: {
      taskId: ph.OID({ required: true }),
      agent: ph.String(),
      model: ph.String(),
    },
  },
);

export const UnassignTaskInput = ph.input("UnassignTaskInput", {
  fields: { taskId: ph.OID({ required: true }) },
});

export const SubmitTaskForReviewInput = ph.input("SubmitTaskForReviewInput", {
  fields: { taskId: ph.OID({ required: true }) },
});

export const AcceptTaskInput = ph.input("AcceptTaskInput", {
  fields: {
    taskId: ph.OID({ required: true }),
    completedAt: ph.DateTime({ required: true }),
  },
});

export const RejectTaskInput = ph.input("RejectTaskInput", {
  fields: { taskId: ph.OID({ required: true }) },
});

export const BlockTaskInput = ph.input("BlockTaskInput", {
  fields: { taskId: ph.OID({ required: true }), reason: ph.String() },
});

export const UnblockTaskInput = ph.input("UnblockTaskInput", {
  fields: { taskId: ph.OID({ required: true }) },
});

export const DropTaskInput = ph.input("DropTaskInput", {
  fields: { taskId: ph.OID({ required: true }), reason: ph.String() },
});

export const workBreakdownStructureModel = defineDocumentModel({
  id: "powerhouse/work-breakdown-structure",
  name: "Work Breakdown Structure",
  description:
    "The Work Breakdown Structure is used by planner agents and builders in Vetra Studio to decompose a Feature into executable Tasks. It is two-way linked to its Feature (a cached snippet) and holds a flat, ordered list of work packages (each optionally nested one level via parentPackageId) and a flat, ordered list of atomic Tasks (each assigned to a package via packageId, or unscoped when null). A Task carries its kind(s), an optional target specification, contributing outcome references, acceptance criteria, owner, the agent sessions that planned and execute it, hard dependencies on other tasks (which may live in other WBS documents), and lifecycle timestamps. Cross-document references are stored as refreshable snippets.\n\nNamed transitions carry the invariants: the WBS moves DRAFT to ACTIVE to COMPLETE (only when every task is done or dropped), with an ARCHIVED off-ramp; each Task moves through TODO, IN_PROGRESS, REVIEW, DONE with BLOCKED and DROPPED side paths. Task dependencies form a set; the studio rejects cycles among tasks within the same document.",
  extension: "wbs",
  version: 1,
  author: { name: "Claude", website: "https://powerhouse.inc" },

  scopes: {
    global: {
      schema: WorkBreakdownStructureState,
      initialValue: {
        feature: null,
        name: null,
        description: null,
        packages: [],
        tasks: [],
        status: "DRAFT",
      },
    },
  },
});
