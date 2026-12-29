import {
  AddRoleInput,
  AddSpecializedJobStepInput,
  ClearRoleSpecializedJobInput,
  problemSheetModel,
  RemoveRoleInput,
  RemoveSpecializedJobStepInput,
  ReorderRolesInput,
  ReorderSpecializedJobStepsInput,
  SetRoleSpecializedJobInput,
  UpdateRoleInput,
  UpdateRoleSpecializedJobInput,
  UpdateSpecializedJobStepInput,
} from "../definition.js";
import {
  DuplicateRoleIdError,
  DuplicateSpecializedJobStepIdError,
  RoleNotFoundError,
  SpecializedJobNotSetError,
  SpecializedJobStepNotFoundError,
} from "../errors.js";

import { insertItem, reorderById } from "../reorder.js";

export const problemSheetRoles = problemSheetModel.module("roles", {
  description: "Manage roles and their optional specialized jobs and steps.",
  operations: (scopes) => ({
    addRole: scopes.global({
      description: "Add a role, optionally before another role.",
      input: AddRoleInput,
      errors: [DuplicateRoleIdError],
      reduce(state, input) {
        if (state.roles.some((r) => r.id === input.id)) {
          throw new DuplicateRoleIdError(`Role ${input.id} already exists.`);
        }
        insertItem(
          state.roles,
          {
            id: input.id,
            name: input.name,
            kind: input.kind,
            description: input.description ?? null,
            context: input.context ?? null,
            specializedJob: null,
          },
          input.insertBefore ?? null,
        );
      },
    }),
    updateRole: scopes.global({
      description: "Update a role's fields.",
      input: UpdateRoleInput,
      errors: [RoleNotFoundError],
      reduce(state, input) {
        const role = state.roles.find((r) => r.id === input.id);
        if (!role) throw new RoleNotFoundError(`Role ${input.id} not found.`);
        if (input.name) role.name = input.name;
        if (input.kind) role.kind = input.kind;
        if (input.description) role.description = input.description;
        if (input.context) role.context = input.context;
      },
    }),
    removeRole: scopes.global({
      description: "Remove a role.",
      input: RemoveRoleInput,
      reduce(state, input) {
        const index = state.roles.findIndex((r) => r.id === input.id);
        if (index === -1) {
          throw new RoleNotFoundError(`Role ${input.id} not found.`);
        }
        state.roles.splice(index, 1);
      },
    }),
    reorderRoles: scopes.global({
      description:
        "Reorder roles by moving the given ids before an anchor (or to the end when null).",
      input: ReorderRolesInput,
      reduce(state, input) {
        for (const id of input.ids) {
          if (!state.roles.some((r) => r.id === id)) {
            throw new RoleNotFoundError(`Role ${id} not found.`);
          }
        }
        reorderById(state.roles, input.ids, input.insertBefore ?? null);
      },
    }),
    setRoleSpecializedJob: scopes.global({
      description:
        "Set (or replace) a role's specialized job. Intended for PRIMARY roles.",
      input: SetRoleSpecializedJobInput,
      reduce(state, input) {
        const role = state.roles.find((r) => r.id === input.roleId);
        if (!role) {
          throw new RoleNotFoundError(`Role ${input.roleId} not found.`);
        }
        role.specializedJob = {
          motivation: input.motivation,
          verb: input.verb,
          object: input.object,
          clarifier: input.clarifier ?? null,
          steps: [],
        };
      },
    }),
    updateRoleSpecializedJob: scopes.global({
      description: "Update fields of a role's specialized job statement.",
      input: UpdateRoleSpecializedJobInput,
      errors: [SpecializedJobNotSetError],
      reduce(state, input) {
        const role = state.roles.find((r) => r.id === input.roleId);
        if (!role) {
          throw new RoleNotFoundError(`Role ${input.roleId} not found.`);
        }
        if (!role.specializedJob) {
          throw new SpecializedJobNotSetError(
            `Role ${input.roleId} has no specialized job.`,
          );
        }
        if (input.motivation) {
          role.specializedJob.motivation = input.motivation;
        }
        if (input.verb) role.specializedJob.verb = input.verb;
        if (input.object) role.specializedJob.object = input.object;
        if (input.clarifier) {
          role.specializedJob.clarifier = input.clarifier;
        }
      },
    }),
    clearRoleSpecializedJob: scopes.global({
      description: "Clear a role's specialized job.",
      input: ClearRoleSpecializedJobInput,
      reduce(state, input) {
        const role = state.roles.find((r) => r.id === input.roleId);
        if (!role) {
          throw new RoleNotFoundError(`Role ${input.roleId} not found.`);
        }
        role.specializedJob = null;
      },
    }),
    addSpecializedJobStep: scopes.global({
      description:
        "Add a step to a role's specialized job, optionally before another step.",
      input: AddSpecializedJobStepInput,
      errors: [DuplicateSpecializedJobStepIdError],
      reduce(state, input) {
        const role = state.roles.find((r) => r.id === input.roleId);
        if (!role) {
          throw new RoleNotFoundError(`Role ${input.roleId} not found.`);
        }
        if (!role.specializedJob) {
          throw new SpecializedJobNotSetError(
            `Role ${input.roleId} has no specialized job.`,
          );
        }
        if (role.specializedJob.steps.some((s) => s.id === input.id)) {
          throw new DuplicateSpecializedJobStepIdError(
            `Step ${input.id} already exists.`,
          );
        }
        insertItem(
          role.specializedJob.steps,
          {
            id: input.id,
            name: input.name,
            category: input.category,
            description: input.description ?? null,
          },
          input.insertBefore ?? null,
        );
      },
    }),
    updateSpecializedJobStep: scopes.global({
      description: "Update a step of a role's specialized job.",
      input: UpdateSpecializedJobStepInput,
      errors: [SpecializedJobStepNotFoundError],
      reduce(state, input) {
        const role = state.roles.find((r) => r.id === input.roleId);
        if (!role) {
          throw new RoleNotFoundError(`Role ${input.roleId} not found.`);
        }
        if (!role.specializedJob) {
          throw new SpecializedJobNotSetError(
            `Role ${input.roleId} has no specialized job.`,
          );
        }
        const step = role.specializedJob.steps.find((s) => s.id === input.id);
        if (!step) {
          throw new SpecializedJobStepNotFoundError(
            `Step ${input.id} not found.`,
          );
        }
        if (input.name) step.name = input.name;
        if (input.category) step.category = input.category;
        if (input.description) step.description = input.description;
      },
    }),
    removeSpecializedJobStep: scopes.global({
      description: "Remove a step from a role's specialized job.",
      input: RemoveSpecializedJobStepInput,
      reduce(state, input) {
        const role = state.roles.find((r) => r.id === input.roleId);
        if (!role) {
          throw new RoleNotFoundError(`Role ${input.roleId} not found.`);
        }
        if (!role.specializedJob) {
          throw new SpecializedJobNotSetError(
            `Role ${input.roleId} has no specialized job.`,
          );
        }
        const index = role.specializedJob.steps.findIndex(
          (s) => s.id === input.id,
        );
        if (index === -1) {
          throw new SpecializedJobStepNotFoundError(
            `Step ${input.id} not found.`,
          );
        }
        role.specializedJob.steps.splice(index, 1);
      },
    }),
    reorderSpecializedJobSteps: scopes.global({
      description: "Reorder a role's specialized job steps.",
      input: ReorderSpecializedJobStepsInput,
      reduce(state, input) {
        const role = state.roles.find((r) => r.id === input.roleId);
        if (!role) {
          throw new RoleNotFoundError(`Role ${input.roleId} not found.`);
        }
        if (!role.specializedJob) {
          throw new SpecializedJobNotSetError(
            `Role ${input.roleId} has no specialized job.`,
          );
        }
        const steps = role.specializedJob.steps;
        for (const id of input.ids) {
          if (!steps.some((s) => s.id === id)) {
            throw new SpecializedJobStepNotFoundError(`Step ${id} not found.`);
          }
        }
        reorderById(steps, input.ids, input.insertBefore ?? null);
      },
    }),
  }),
});
