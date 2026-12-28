import {
  defaultGlobalState,
  getAllOperationNames,
  isReservedOperationName,
  isValidOperationNameFormat,
  RESERVED_OPERATION_NAMES,
  validateInitialState,
  validateModule,
  validateModuleOperation,
  validateModules,
  validateOperationName,
  validateStateSchemaName,
  type ModuleSpecification,
  type OperationSpecification,
  type ValidationError,
} from "@powerhousedao/shared/document-model";
import { Sample } from "document-model/test/sample";
import { describe, expect, it } from "vitest";

describe("DocumentModel Validation Error", () => {
  const documentName = "testDocument";
  const empty = defaultGlobalState();

  function withOperations(...names: string[]) {
    const state = structuredClone(Sample.documentModel.global);
    const operations = state.specifications[0].modules[0].operations;
    state.specifications[0].modules[0].operations = names.map((name, i) => ({
      ...operations[0],
      id: `op-${i + 1}`,
      name,
    }));
    return state;
  }

  describe("initial state", () => {
    it("should report errors if initialState is invalid", () => {
      const errors: ValidationError[] = [];

      errors.push(...validateInitialState(""));
      errors.push(...validateInitialState("{}}"));
      errors.push(...validateInitialState('{ "id": }'));

      expect(errors.length).toBe(3);
    });

    it("should report errors when initialState is empty and validateInitialState is called with allowEmptyState = false", () => {
      const errors = validateInitialState("{}", false);

      expect(errors.length).toBe(1);
    });

    it("should not report errors for empty initialState when allowEmptyState = true", () => {
      const errors = [
        ...validateInitialState("{}", true),
        ...validateInitialState("", true),
      ];

      expect(errors.length).toBe(0);
    });

    it("should not return errors if initialState is valid", () => {
      const errors = [
        ...validateInitialState('{ "id": 1 }', true),
        ...validateInitialState('{ "id": 1 }', false),
      ];

      expect(errors.length).toBe(0);
    });
  });

  describe("document schema", () => {
    it("should report error for empty schema", () => {
      const errors = validateStateSchemaName("", documentName, "", false);

      expect(errors.length).toBe(1);
      expect(errors[0].message).toBe("State schema is required");
    });

    it("should not trigger empty schema error if allowEmptySchema = true", () => {
      const errors = validateStateSchemaName("", documentName, "", true);

      expect(errors.length).toBe(0);
    });

    it("should not return errors when Global State Name is the same as the document name", () => {
      const schema = "type TestDocumentState {}";

      const errors = validateStateSchemaName(schema, documentName);

      expect(errors.length).toBe(0);
    });

    it("should not return errors when Local State Name is the same as the document name", () => {
      const schema = "type TestDocumentLocalState {}";

      const errors = validateStateSchemaName(schema, documentName, "local");

      expect(errors.length).toBe(0);
    });

    it("should return errors when global state name type is not the same as the document name", () => {
      let errors: ValidationError[] = [];

      const schema = "type CustomNameState {}";

      errors = [...errors, ...validateStateSchemaName(schema, documentName)];

      const schema2 = "type testdocumentState {}";

      errors = [...errors, ...validateStateSchemaName(schema2, documentName)];

      expect(errors.length).toBe(2);
    });

    it("should return errors when local state name type is not the same as the document name", () => {
      let errors: ValidationError[] = [];

      const schema = "type CustomNameLocalState {}";

      errors = [...errors, ...validateStateSchemaName(schema, documentName)];

      const schema2 = "type testdocumentLocalState {}";

      errors = [
        ...errors,
        ...validateStateSchemaName(schema2, documentName, "local"),
      ];

      const schema3 = "type TestDocumentState {}";

      errors = [
        ...errors,
        ...validateStateSchemaName(schema3, documentName, "local"),
      ];

      expect(errors.length).toBe(3);
    });

    it("should return error when schema has superset type name (e.g., TodoState2 instead of TodoState)", () => {
      const schema = "type TestDocumentState2 { id: ID! }";

      const errors = validateStateSchemaName(schema, documentName);

      expect(errors.length).toBe(1);
      expect(errors[0].message).toContain("Expected type TestDocumentState");
    });

    it("should pass when schema has correct type plus additional types", () => {
      const schema = `
            type TestDocumentState {
              id: ID!
              items: [Item!]!
            }

            type Item {
              name: String!
            }
          `;

      const errors = validateStateSchemaName(schema, documentName);

      expect(errors.length).toBe(0);
    });

    it("should not report type name error when correct type exists even with invalid GraphQL syntax", () => {
      // This function only validates the type name, not GraphQL syntax
      // Syntax validation is handled elsewhere
      const errors = validateStateSchemaName(
        "type TestDocumentState { invalid syntax",
        documentName,
      );

      // No type name error since the correct type name is present
      expect(errors.length).toBe(0);
    });
  });

  describe("module", () => {
    it("should report error when module has no name defined", () => {
      const mod: ModuleSpecification = {
        name: "",
        description: "test description",
        id: "test-id",
        operations: [
          {
            description: "",
            id: "",
            errors: [],
            examples: [],
            name: "test-operation",
            reducer: "",
            schema: "input TestOperationInput {}",
            scope: "global",
            template: "",
          },
        ],
      };

      const errors = validateModule(mod);

      expect(errors.length).toBe(1);
      expect(errors[0].message).toBe("Module name is required");
    });

    it("should report error when module has no operations defined", () => {
      const mod: ModuleSpecification = {
        name: "test-module",
        description: "test description",
        id: "test-id",
        operations: [],
      };

      const errors = validateModule(mod);

      expect(errors.length).toBe(1);
      expect(errors[0].message).toBe("Module operations are required");
    });

    it("should not report errors when module is valid", () => {
      const mod: ModuleSpecification = {
        name: "test-module",
        description: "test description",
        id: "test-id",
        operations: [
          {
            description: "",
            id: "",
            errors: [],
            examples: [],
            name: "test-operation",
            reducer: "",
            schema: "input TestOperationInput {}",
            scope: "global",
            template: "",
          },
        ],
      };

      const errors = validateModule(mod);

      expect(errors.length).toBe(0);
    });
  });

  describe("operation", () => {
    it("should report an error when operation name is not defined", () => {
      const operation: OperationSpecification = {
        description: "",
        id: "",
        errors: [],
        examples: [],
        name: "",
        reducer: "",
        schema: "input TestOperationInput {}",
        scope: "global",
        template: "",
      };

      const errors = validateModuleOperation(operation);

      expect(errors.length).toBe(1);
      expect(errors[0].message).toBe("Operation name is required");
    });

    it("should report an error when operation schema is not defined", () => {
      const operation: OperationSpecification = {
        description: "",
        id: "",
        errors: [],
        examples: [],
        name: "test-operation",
        reducer: "",
        schema: "",
        scope: "global",
        template: "",
      };

      const errors = validateModuleOperation(operation);

      expect(errors.length).toBe(1);
      expect(errors[0].message).toBe("Operation schema is required");
    });

    it("should not report errors when operation is valid", () => {
      const operation: OperationSpecification = {
        description: "",
        id: "",
        errors: [],
        examples: [],
        name: "test-operation",
        reducer: "",
        schema: "input TestOperationInput {}",
        scope: "global",
        template: "",
      };

      const errors = validateModuleOperation(operation);

      expect(errors.length).toBe(0);
    });
  });

  describe("modules", () => {
    it("should report errors when there's no mdoules defined ", () => {
      const errors = validateModules([]);

      expect(errors.length).toBe(1);
      expect(errors[0].message).toBe("Modules are required");
    });

    it("should not report errors when modules are defined", () => {
      const errors = validateModules([
        {
          name: "test-module",
          description: "test description",
          id: "test-id",
          operations: [
            {
              description: "",
              id: "",
              errors: [],
              examples: [],
              name: "test-operation",
              reducer: "",
              schema: "input TestOperationInput {}",
              scope: "global",
              template: "",
            },
          ],
        },
      ]);

      expect(errors.length).toBe(0);
    });
  });

  describe("operation name validation", () => {
    describe("isReservedOperationName", () => {
      it("should return true for all reserved names (exact case)", () => {
        for (const name of RESERVED_OPERATION_NAMES) {
          expect(isReservedOperationName(name)).toBe(true);
        }
      });

      it("should return true for reserved names (lowercase)", () => {
        expect(isReservedOperationName("undo")).toBe(true);
        expect(isReservedOperationName("redo")).toBe(true);
        expect(isReservedOperationName("set_name")).toBe(true);
        expect(isReservedOperationName("noop")).toBe(true);
      });

      it("should return true for reserved names (mixed case)", () => {
        expect(isReservedOperationName("Undo")).toBe(true);
        expect(isReservedOperationName("Set_Name")).toBe(true);
      });

      it("should return true for RETRACT", () => {
        expect(isReservedOperationName("RETRACT")).toBe(true);
      });

      it("should return false for non-reserved names", () => {
        expect(isReservedOperationName("CREATE_USER")).toBe(false);
        expect(isReservedOperationName("UPDATE")).toBe(false);
        expect(isReservedOperationName("MY_UNDO")).toBe(false);
        expect(isReservedOperationName("UNDO_ACTION")).toBe(false);
      });
    });

    describe("getAllOperationNames", () => {
      it("should return empty array when no specifications exist", () => {
        const names = getAllOperationNames(empty);
        expect(names).toEqual([]);
      });

      it("should return all operation names in uppercase", () => {
        const state = withOperations("CREATE_USER", "UPDATE_USER");

        const names = getAllOperationNames(state);
        expect(names).toContain("CREATE_USER");
        expect(names).toContain("UPDATE_USER");
        expect(names.length).toBe(2);
      });

      it("should exclude operation by id", () => {
        const state = withOperations("CREATE_USER", "UPDATE_USER");

        const names = getAllOperationNames(state, "op-1");
        expect(names).not.toContain("CREATE_USER");
        expect(names).toContain("UPDATE_USER");
        expect(names.length).toBe(1);
      });
    });

    describe("validateOperationName", () => {
      it("should throw error for reserved names", () => {
        expect(() => validateOperationName("UNDO", empty)).toThrow(/reserved/);
        expect(() => validateOperationName("SET_NAME", empty)).toThrow(
          /reserved/,
        );
        expect(() => validateOperationName("REDO", empty)).toThrow(/reserved/);
      });

      it("should throw error for duplicate names (same case)", () => {
        const state = withOperations("CREATE_USER");

        expect(() => validateOperationName("CREATE_USER", state)).toThrow(
          /already used/,
        );
      });

      it("rejects non-canonical case before reaching duplicate check", () => {
        const state = withOperations("CREATE_USER");

        expect(() => validateOperationName("create_user", state)).toThrow(
          /invalid/i,
        );
        expect(() => validateOperationName("Create_User", state)).toThrow(
          /invalid/i,
        );
      });

      it("should not throw for valid unique names", () => {
        const state = withOperations("CREATE_USER");

        expect(() => validateOperationName("UPDATE_USER", state)).not.toThrow();
        expect(() => validateOperationName("DELETE_USER", state)).not.toThrow();
      });

      it("should allow renaming to same name (exclude current operation)", () => {
        const state = withOperations("CREATE_USER");

        expect(() =>
          validateOperationName("CREATE_USER", state, "op-1"),
        ).not.toThrow();
      });

      it("should not throw for empty names", () => {
        expect(() => validateOperationName("", empty)).not.toThrow();
      });

      it("should throw error for names that aren't SCREAMING_SNAKE_CASE", () => {
        expect(() => validateOperationName("Add Workout", empty)).toThrow(
          /invalid/i,
        );
        expect(() => validateOperationName("addWorkout", empty)).toThrow(
          /invalid/i,
        );
        expect(() => validateOperationName("add-workout", empty)).toThrow(
          /invalid/i,
        );
        expect(() =>
          validateOperationName("_LEADING_UNDERSCORE", empty),
        ).toThrow(/invalid/i);
      });

      it("should suggest a SCREAMING_SNAKE_CASE replacement when possible", () => {
        expect(() => validateOperationName("Add Workout", empty)).toThrow(
          /Did you mean "ADD_WORKOUT"\?/,
        );
        expect(() => validateOperationName("addWorkout", empty)).toThrow(
          /Did you mean "ADD_WORKOUT"\?/,
        );
      });
    });

    describe("isValidOperationNameFormat", () => {
      it("accepts SCREAMING_SNAKE_CASE", () => {
        expect(isValidOperationNameFormat("ADD")).toBe(true);
        expect(isValidOperationNameFormat("ADD_WORKOUT")).toBe(true);
        expect(isValidOperationNameFormat("ADD_WORKOUT_V2")).toBe(true);
      });

      it("rejects anything else", () => {
        expect(isValidOperationNameFormat("Add Workout")).toBe(false);
        expect(isValidOperationNameFormat("addWorkout")).toBe(false);
        expect(isValidOperationNameFormat("add_workout")).toBe(false);
        expect(isValidOperationNameFormat("_ADD")).toBe(false);
        expect(isValidOperationNameFormat("1ADD")).toBe(false);
        expect(isValidOperationNameFormat("ADD-WORKOUT")).toBe(false);
      });
    });
  });
});
