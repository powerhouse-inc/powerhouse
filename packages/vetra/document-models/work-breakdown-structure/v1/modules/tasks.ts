import {
  AcceptTaskInput,
  AddTaskDependencyInput,
  AddTaskInput,
  AddTaskOutcomeRefInput,
  AssignTaskInput,
  BlockTaskInput,
  ClearTaskParentFeatureInput,
  ClearTaskPlannedInInput,
  ClearTaskTargetSpecInput,
  DropTaskInput,
  MoveTaskInput,
  RejectTaskInput,
  RemoveTaskDependencyInput,
  RemoveTaskInput,
  RemoveTaskOutcomeRefInput,
  ReorderTaskOutcomeRefsInput,
  ReorderTasksInput,
  SetTaskParentFeatureInput,
  SetTaskPlannedInInput,
  SetTaskTargetSpecInput,
  SubmitTaskForReviewInput,
  UnassignTaskInput,
  UnblockTaskInput,
  UpdateTaskDependencySnippetInput,
  UpdateTaskInput,
  UpdateTaskOutcomeRefSnippetInput,
  UpdateTaskParentFeatureSnippetInput,
  UpdateTaskPlannedInSnippetInput,
  UpdateTaskSessionSnippetInput,
  UpdateTaskTargetSpecSnippetInput,
  workBreakdownStructureModel,
} from "../definition.js";
import {
  DependencyCycleError,
  DuplicateTaskDependencyIdError,
  DuplicateTaskIdError,
  DuplicateTaskOutcomeRefIdError,
  InvalidTaskTransitionError,
  TaskDependencyNotFoundError,
  TaskNotFoundError,
  TaskOutcomeRefNotFoundError,
  TaskPackageNotFoundError,
  TaskParentFeatureNotSetError,
  TaskPlannedInNotSetError,
  TaskSessionNotSetError,
  TaskTargetSpecNotSetError,
} from "../errors.js";

import { insertItem, reorderById } from "../reorder.js";
import type { ModelState, SourceOf } from "document-model";
import type * as declared from "../definition.js";

type WorkBreakdownStructureGlobalState = ModelState<
  typeof declared.WorkBreakdownStructureState,
  null
>["global"];
type Task = WorkBreakdownStructureGlobalState["tasks"][number];
type TaskStatus = SourceOf<typeof declared.TaskStatus>;

function findTask(
  state: WorkBreakdownStructureGlobalState,
  taskId: string,
): Task {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) throw new TaskNotFoundError(`Task ${taskId} not found.`);
  return task;
}

function assertStatus(
  current: TaskStatus,
  allowed: TaskStatus[],
  transition: string,
): void {
  if (!allowed.includes(current)) {
    throw new InvalidTaskTransitionError(
      `Cannot ${transition} from status ${current}.`,
    );
  }
}

/**
 * True when adding a dependency from `taskId` onto `depObjectId` would close a
 * cycle among tasks within this document. Cross-document dependencies (whose
 * target is not a local task) cannot be checked and are treated as acyclic.
 */
function wouldCreateCycle(
  state: WorkBreakdownStructureGlobalState,
  taskId: string,
  depObjectId: string,
): boolean {
  const localIds = new Set(state.tasks.map((t) => t.id));
  if (!localIds.has(depObjectId)) return false;
  const edges = new Map<string, string[]>();
  for (const t of state.tasks) {
    edges.set(
      t.id,
      t.dependsOn.map((d) => d.objectId).filter((o) => localIds.has(o)),
    );
  }
  const stack = [depObjectId];
  const visited = new Set<string>();
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    if (current === taskId) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const next of edges.get(current) ?? []) stack.push(next);
  }
  return false;
}

export const workBreakdownStructureTasks = workBreakdownStructureModel.module(
  "tasks",
  {
    description:
      "Manage tasks: CRUD, placement, cross-document references, dependencies, and lifecycle transitions.",
    operations: (scopes) => ({
      addTask: scopes.global({
        description:
          "Add a task (status defaults TODO), optionally in a package and before an anchor.",
        input: AddTaskInput,
        errors: [DuplicateTaskIdError],
        reduce(state, input) {
          if (state.tasks.some((t) => t.id === input.id)) {
            throw new DuplicateTaskIdError(`Task ${input.id} already exists.`);
          }
          if (
            input.packageId &&
            !state.packages.some((p) => p.id === input.packageId)
          ) {
            throw new TaskPackageNotFoundError(
              `Package ${input.packageId} not found.`,
            );
          }
          insertItem(
            state.tasks,
            {
              id: input.id,
              packageId: input.packageId ?? null,
              name: input.name,
              description: input.description ?? null,
              taskKind: input.taskKind,
              targetSpec: null,
              targetOutcomes: [],
              acceptanceCriteria: input.acceptanceCriteria ?? null,
              status: "TODO",
              owner: input.owner ?? null,
              session: null,
              plannedIn: null,
              dependsOn: [],
              parentFeature: null,
              startedAt: null,
              completedAt: null,
              notes: null,
            },
            input.insertBefore ?? null,
          );
        },
      }),
      updateTask: scopes.global({
        description: "Update a task's editable fields.",
        input: UpdateTaskInput,
        errors: [TaskNotFoundError],
        reduce(state, input) {
          const task = findTask(state, input.id);
          if (input.name) task.name = input.name;
          if (input.description) task.description = input.description;
          if (input.taskKind) task.taskKind = input.taskKind;
          if (input.acceptanceCriteria) {
            task.acceptanceCriteria = input.acceptanceCriteria;
          }
          if (input.owner) task.owner = input.owner;
          if (input.notes) task.notes = input.notes;
        },
      }),
      moveTask: scopes.global({
        description:
          "Move a task to a package (null = unscoped) and/or before an anchor.",
        input: MoveTaskInput,
        errors: [TaskPackageNotFoundError],
        reduce(state, input) {
          const task = findTask(state, input.id);
          if (
            input.packageId &&
            !state.packages.some((p) => p.id === input.packageId)
          ) {
            throw new TaskPackageNotFoundError(
              `Package ${input.packageId} not found.`,
            );
          }
          task.packageId = input.packageId ?? null;
          if (input.insertBefore) {
            reorderById(state.tasks, [input.id], input.insertBefore);
          }
        },
      }),
      reorderTasks: scopes.global({
        description:
          "Reorder tasks by moving the given ids before an anchor (or to the end when null).",
        input: ReorderTasksInput,
        reduce(state, input) {
          for (const id of input.ids) {
            if (!state.tasks.some((t) => t.id === id)) {
              throw new TaskNotFoundError(`Task ${id} not found.`);
            }
          }
          reorderById(state.tasks, input.ids, input.insertBefore ?? null);
        },
      }),
      removeTask: scopes.global({
        description: "Remove a task.",
        input: RemoveTaskInput,
        reduce(state, input) {
          const index = state.tasks.findIndex((t) => t.id === input.id);
          if (index === -1) {
            throw new TaskNotFoundError(`Task ${input.id} not found.`);
          }
          state.tasks.splice(index, 1);
        },
      }),
      setTaskTargetSpec: scopes.global({
        description: "Set a task's cached target-specification reference.",
        input: SetTaskTargetSpecInput,
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          task.targetSpec = {
            documentId: input.documentId,
            name: input.name ?? null,
            kind: input.kind ?? null,
          };
        },
      }),
      updateTaskTargetSpecSnippet: scopes.global({
        description: "Refresh a task's cached target-spec name/kind.",
        input: UpdateTaskTargetSpecSnippetInput,
        errors: [TaskTargetSpecNotSetError],
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          if (!task.targetSpec) {
            throw new TaskTargetSpecNotSetError(
              `Task ${input.taskId} has no target spec.`,
            );
          }
          if (input.name) task.targetSpec.name = input.name;
          if (input.kind) task.targetSpec.kind = input.kind;
        },
      }),
      clearTaskTargetSpec: scopes.global({
        description: "Clear a task's target-spec reference.",
        input: ClearTaskTargetSpecInput,
        reduce(state, input) {
          findTask(state, input.taskId).targetSpec = null;
        },
      }),
      setTaskParentFeature: scopes.global({
        description:
          "Set a task's explicit parent-feature reference (overrides the WBS Feature).",
        input: SetTaskParentFeatureInput,
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          task.parentFeature = {
            documentId: input.documentId,
            name: input.name ?? null,
            status: input.status ?? null,
          };
        },
      }),
      updateTaskParentFeatureSnippet: scopes.global({
        description: "Refresh a task's cached parent-feature name/status.",
        input: UpdateTaskParentFeatureSnippetInput,
        errors: [TaskParentFeatureNotSetError],
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          if (!task.parentFeature) {
            throw new TaskParentFeatureNotSetError(
              `Task ${input.taskId} has no parent-feature reference.`,
            );
          }
          if (input.name) task.parentFeature.name = input.name;
          if (input.status) task.parentFeature.status = input.status;
        },
      }),
      clearTaskParentFeature: scopes.global({
        description: "Clear a task's explicit parent-feature reference.",
        input: ClearTaskParentFeatureInput,
        reduce(state, input) {
          findTask(state, input.taskId).parentFeature = null;
        },
      }),
      setTaskPlannedIn: scopes.global({
        description:
          "Set the planner agent-session reference that produced this task.",
        input: SetTaskPlannedInInput,
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          task.plannedIn = {
            documentId: input.documentId,
            agent: input.agent ?? null,
            model: input.model ?? null,
          };
        },
      }),
      updateTaskPlannedInSnippet: scopes.global({
        description: "Refresh the cached planner-session agent/model.",
        input: UpdateTaskPlannedInSnippetInput,
        errors: [TaskPlannedInNotSetError],
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          if (!task.plannedIn) {
            throw new TaskPlannedInNotSetError(
              `Task ${input.taskId} has no planner-session reference.`,
            );
          }
          if (input.agent) task.plannedIn.agent = input.agent;
          if (input.model) task.plannedIn.model = input.model;
        },
      }),
      clearTaskPlannedIn: scopes.global({
        description: "Clear the planner-session reference.",
        input: ClearTaskPlannedInInput,
        reduce(state, input) {
          findTask(state, input.taskId).plannedIn = null;
        },
      }),
      addTaskOutcomeRef: scopes.global({
        description:
          "Add a cached Problem-Sheet outcome reference the task contributes to.",
        input: AddTaskOutcomeRefInput,
        errors: [DuplicateTaskOutcomeRefIdError],
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          if (task.targetOutcomes.some((o) => o.id === input.id)) {
            throw new DuplicateTaskOutcomeRefIdError(
              `Outcome reference ${input.id} already exists on the task.`,
            );
          }
          insertItem(
            task.targetOutcomes,
            {
              id: input.id,
              documentId: input.documentId,
              objectId: input.objectId,
              statement: input.statement ?? null,
              scope: input.scope ?? null,
            },
            input.insertBefore ?? null,
          );
        },
      }),
      updateTaskOutcomeRefSnippet: scopes.global({
        description:
          "Refresh a task outcome reference's cached statement/scope.",
        input: UpdateTaskOutcomeRefSnippetInput,
        errors: [TaskOutcomeRefNotFoundError],
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          const ref = task.targetOutcomes.find((o) => o.id === input.id);
          if (!ref) {
            throw new TaskOutcomeRefNotFoundError(
              `Outcome reference ${input.id} not found on the task.`,
            );
          }
          if (input.statement) ref.statement = input.statement;
          if (input.scope) ref.scope = input.scope;
        },
      }),
      removeTaskOutcomeRef: scopes.global({
        description: "Remove a task outcome reference.",
        input: RemoveTaskOutcomeRefInput,
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          const index = task.targetOutcomes.findIndex((o) => o.id === input.id);
          if (index === -1) {
            throw new TaskOutcomeRefNotFoundError(
              `Outcome reference ${input.id} not found on the task.`,
            );
          }
          task.targetOutcomes.splice(index, 1);
        },
      }),
      reorderTaskOutcomeRefs: scopes.global({
        description: "Reorder a task's outcome references.",
        input: ReorderTaskOutcomeRefsInput,
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          for (const id of input.ids) {
            if (!task.targetOutcomes.some((o) => o.id === id)) {
              throw new TaskOutcomeRefNotFoundError(
                `Outcome reference ${id} not found on the task.`,
              );
            }
          }
          reorderById(
            task.targetOutcomes,
            input.ids,
            input.insertBefore ?? null,
          );
        },
      }),
      addTaskDependency: scopes.global({
        description:
          "Add a hard dependency on another task (deduped; intra-document cycles rejected).",
        input: AddTaskDependencyInput,
        errors: [DuplicateTaskDependencyIdError, DependencyCycleError],
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          if (task.dependsOn.some((d) => d.id === input.id)) {
            throw new DuplicateTaskDependencyIdError(
              `Dependency ${input.id} already exists on the task.`,
            );
          }
          if (wouldCreateCycle(state, input.taskId, input.objectId)) {
            throw new DependencyCycleError(
              `Dependency on ${input.objectId} would create a cycle.`,
            );
          }
          task.dependsOn.push({
            id: input.id,
            documentId: input.documentId,
            objectId: input.objectId,
            name: input.name ?? null,
            status: input.status ?? null,
          });
        },
      }),
      updateTaskDependencySnippet: scopes.global({
        description: "Refresh a task dependency's cached name/status.",
        input: UpdateTaskDependencySnippetInput,
        errors: [TaskDependencyNotFoundError],
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          const dep = task.dependsOn.find((d) => d.id === input.id);
          if (!dep) {
            throw new TaskDependencyNotFoundError(
              `Dependency ${input.id} not found on the task.`,
            );
          }
          if (input.name) dep.name = input.name;
          if (input.status) dep.status = input.status;
        },
      }),
      removeTaskDependency: scopes.global({
        description: "Remove a task dependency.",
        input: RemoveTaskDependencyInput,
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          const index = task.dependsOn.findIndex((d) => d.id === input.id);
          if (index === -1) {
            throw new TaskDependencyNotFoundError(
              `Dependency ${input.id} not found on the task.`,
            );
          }
          task.dependsOn.splice(index, 1);
        },
      }),
      assignTask: scopes.global({
        description:
          "Assign a TODO task to an executing agent session and move it to IN_PROGRESS.",
        input: AssignTaskInput,
        errors: [InvalidTaskTransitionError],
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          assertStatus(task.status, ["TODO"], "assign");
          task.session = {
            documentId: input.documentId,
            agent: input.agent ?? null,
            model: input.model ?? null,
          };
          if (input.owner) task.owner = input.owner;
          task.startedAt = input.startedAt;
          task.status = "IN_PROGRESS";
        },
      }),
      updateTaskSessionSnippet: scopes.global({
        description: "Refresh the executing session's cached agent/model.",
        input: UpdateTaskSessionSnippetInput,
        errors: [TaskSessionNotSetError],
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          if (!task.session) {
            throw new TaskSessionNotSetError(
              `Task ${input.taskId} has no executing-session reference.`,
            );
          }
          if (input.agent) task.session.agent = input.agent;
          if (input.model) task.session.model = input.model;
        },
      }),
      unassignTask: scopes.global({
        description: "Clear a task's session and return it to TODO.",
        input: UnassignTaskInput,
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          assertStatus(
            task.status,
            ["IN_PROGRESS", "REVIEW", "BLOCKED"],
            "unassign",
          );
          task.session = null;
          task.status = "TODO";
        },
      }),
      submitTaskForReview: scopes.global({
        description: "Move an IN_PROGRESS task to REVIEW.",
        input: SubmitTaskForReviewInput,
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          assertStatus(task.status, ["IN_PROGRESS"], "submit for review");
          task.status = "REVIEW";
        },
      }),
      acceptTask: scopes.global({
        description: "Accept a task under REVIEW and move it to DONE.",
        input: AcceptTaskInput,
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          assertStatus(task.status, ["REVIEW"], "accept");
          task.status = "DONE";
          task.completedAt = input.completedAt;
        },
      }),
      rejectTask: scopes.global({
        description: "Send a task under REVIEW back to IN_PROGRESS.",
        input: RejectTaskInput,
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          assertStatus(task.status, ["REVIEW"], "reject");
          task.status = "IN_PROGRESS";
        },
      }),
      blockTask: scopes.global({
        description: "Mark an active task BLOCKED with a reason.",
        input: BlockTaskInput,
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          assertStatus(task.status, ["TODO", "IN_PROGRESS", "REVIEW"], "block");
          task.status = "BLOCKED";
          if (input.reason) task.notes = input.reason;
        },
      }),
      unblockTask: scopes.global({
        description: "Return a BLOCKED task to IN_PROGRESS.",
        input: UnblockTaskInput,
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          assertStatus(task.status, ["BLOCKED"], "unblock");
          task.status = "IN_PROGRESS";
        },
      }),
      dropTask: scopes.global({
        description: "Drop a task (abandoned), recording a reason.",
        input: DropTaskInput,
        reduce(state, input) {
          const task = findTask(state, input.taskId);
          assertStatus(
            task.status,
            ["TODO", "IN_PROGRESS", "REVIEW", "BLOCKED"],
            "drop",
          );
          task.status = "DROPPED";
          if (input.reason) task.notes = input.reason;
        },
      }),
    }),
  },
);
