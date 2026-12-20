import {
  AddPackageInput,
  MovePackageInput,
  RemovePackageInput,
  ReorderPackagesInput,
  UpdatePackageInput,
  workBreakdownStructureModel,
} from "../definition.js";
import {
  DuplicatePackageIdError,
  PackageNestingTooDeepError,
  PackageNotFoundError,
} from "../errors.js";

import { insertItem, reorderById } from "../reorder.js";

export const workBreakdownStructurePackages =
  workBreakdownStructureModel.module("packages", {
    description:
      "Manage the flat list of work packages (one level of nesting via parentPackageId).",
    operations: (scopes) => ({
      addPackage: scopes.global({
        description:
          "Add a work package, optionally nested under a parent and before an anchor.",
        input: AddPackageInput,
        errors: [DuplicatePackageIdError],
        reduce(state, input) {
          if (state.packages.some((p) => p.id === input.id)) {
            throw new DuplicatePackageIdError(
              `Package ${input.id} already exists.`,
            );
          }
          if (input.parentPackageId) {
            const parent = state.packages.find(
              (p) => p.id === input.parentPackageId,
            );
            if (!parent) {
              throw new PackageNotFoundError(
                `Parent package ${input.parentPackageId} not found.`,
              );
            }
            if (parent.parentPackageId) {
              throw new PackageNestingTooDeepError(
                "Packages may nest at most one level deep.",
              );
            }
          }
          insertItem(
            state.packages,
            {
              id: input.id,
              parentPackageId: input.parentPackageId ?? null,
              name: input.name,
              description: input.description ?? null,
            },
            input.insertBefore ?? null,
          );
        },
      }),
      updatePackage: scopes.global({
        description: "Update a package's name or description.",
        input: UpdatePackageInput,
        errors: [PackageNotFoundError],
        reduce(state, input) {
          const pkg = state.packages.find((p) => p.id === input.id);
          if (!pkg) {
            throw new PackageNotFoundError(`Package ${input.id} not found.`);
          }
          if (input.name) pkg.name = input.name;
          if (input.description) pkg.description = input.description;
        },
      }),
      movePackage: scopes.global({
        description:
          "Reparent a package (null parent = top level). At most one level of nesting.",
        input: MovePackageInput,
        errors: [PackageNestingTooDeepError],
        reduce(state, input) {
          const pkg = state.packages.find((p) => p.id === input.id);
          if (!pkg) {
            throw new PackageNotFoundError(`Package ${input.id} not found.`);
          }
          if (input.parentPackageId) {
            const parent = state.packages.find(
              (p) => p.id === input.parentPackageId,
            );
            if (!parent) {
              throw new PackageNotFoundError(
                `Parent package ${input.parentPackageId} not found.`,
              );
            }
            if (parent.parentPackageId) {
              throw new PackageNestingTooDeepError(
                "Packages may nest at most one level deep.",
              );
            }
            if (state.packages.some((p) => p.parentPackageId === pkg.id)) {
              throw new PackageNestingTooDeepError(
                "Cannot nest a package that has sub-packages.",
              );
            }
            pkg.parentPackageId = input.parentPackageId;
          } else {
            pkg.parentPackageId = null;
          }
        },
      }),
      removePackage: scopes.global({
        description:
          "Remove a package; its tasks become unscoped and its child packages become top-level.",
        input: RemovePackageInput,
        reduce(state, input) {
          const index = state.packages.findIndex((p) => p.id === input.id);
          if (index === -1) {
            throw new PackageNotFoundError(`Package ${input.id} not found.`);
          }
          for (const p of state.packages) {
            if (p.parentPackageId === input.id) p.parentPackageId = null;
          }
          for (const t of state.tasks) {
            if (t.packageId === input.id) t.packageId = null;
          }
          state.packages.splice(index, 1);
        },
      }),
      reorderPackages: scopes.global({
        description:
          "Reorder packages by moving the given ids before an anchor (or to the end when null).",
        input: ReorderPackagesInput,
        reduce(state, input) {
          for (const id of input.ids) {
            if (!state.packages.some((p) => p.id === id)) {
              throw new PackageNotFoundError(`Package ${id} not found.`);
            }
          }
          reorderById(state.packages, input.ids, input.insertBefore ?? null);
        },
      }),
    }),
  });
