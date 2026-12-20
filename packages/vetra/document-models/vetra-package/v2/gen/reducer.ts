import type { Reducer, StateReducer } from "document-model";
import { createReducer, isDocumentAction } from "document-model";
import type { VetraPackagePHState } from "document-models/vetra-package/v2";
import type {
  AddPackageKeywordAction,
  RemovePackageKeywordAction,
  SetAppDidAction,
  SetPackageAuthorAction,
  SetPackageAuthorNameAction,
  SetPackageAuthorWebsiteAction,
  SetPackageCategoryAction,
  SetPackageDescriptionAction,
  SetPackageGithubUrlAction,
  SetPackageNameAction,
  SetPackageNpmUrlAction,
} from "./base-operations/actions.js";

import { vetraPackageBaseOperationsOperations } from "../src/reducers/base-operations.js";

import {
  AddPackageKeywordInputSchema,
  RemovePackageKeywordInputSchema,
  SetAppDidInputSchema,
  SetPackageAuthorInputSchema,
  SetPackageAuthorNameInputSchema,
  SetPackageAuthorWebsiteInputSchema,
  SetPackageCategoryInputSchema,
  SetPackageDescriptionInputSchema,
  SetPackageGithubUrlInputSchema,
  SetPackageNameInputSchema,
  SetPackageNpmUrlInputSchema,
} from "./schema/zod.js";

const schemaMemo = new Map<() => unknown, unknown>();

function memoizedSchema<T>(makeSchema: () => T): T {
  let schema = schemaMemo.get(makeSchema) as T | undefined;
  if (schema === undefined) {
    schema = makeSchema();
    schemaMemo.set(makeSchema, schema);
  }
  return schema;
}

const stateReducer: StateReducer<VetraPackagePHState> = (
  state,
  action,
  dispatch,
) => {
  if (isDocumentAction(action)) {
    return state;
  }
  switch (action.type) {
    case "SET_PACKAGE_NAME": {
      memoizedSchema(SetPackageNameInputSchema).parse(action.input);

      vetraPackageBaseOperationsOperations.setPackageNameOperation(
        state.global,
        action as SetPackageNameAction,
        dispatch,
      );

      break;
    }

    case "SET_PACKAGE_DESCRIPTION": {
      memoizedSchema(SetPackageDescriptionInputSchema).parse(action.input);

      vetraPackageBaseOperationsOperations.setPackageDescriptionOperation(
        state.global,
        action as SetPackageDescriptionAction,
        dispatch,
      );

      break;
    }

    case "SET_PACKAGE_CATEGORY": {
      memoizedSchema(SetPackageCategoryInputSchema).parse(action.input);

      vetraPackageBaseOperationsOperations.setPackageCategoryOperation(
        state.global,
        action as SetPackageCategoryAction,
        dispatch,
      );

      break;
    }

    case "SET_PACKAGE_AUTHOR": {
      memoizedSchema(SetPackageAuthorInputSchema).parse(action.input);

      vetraPackageBaseOperationsOperations.setPackageAuthorOperation(
        state.global,
        action as SetPackageAuthorAction,
        dispatch,
      );

      break;
    }

    case "SET_PACKAGE_AUTHOR_NAME": {
      memoizedSchema(SetPackageAuthorNameInputSchema).parse(action.input);

      vetraPackageBaseOperationsOperations.setPackageAuthorNameOperation(
        state.global,
        action as SetPackageAuthorNameAction,
        dispatch,
      );

      break;
    }

    case "SET_PACKAGE_AUTHOR_WEBSITE": {
      memoizedSchema(SetPackageAuthorWebsiteInputSchema).parse(action.input);

      vetraPackageBaseOperationsOperations.setPackageAuthorWebsiteOperation(
        state.global,
        action as SetPackageAuthorWebsiteAction,
        dispatch,
      );

      break;
    }

    case "ADD_PACKAGE_KEYWORD": {
      memoizedSchema(AddPackageKeywordInputSchema).parse(action.input);

      vetraPackageBaseOperationsOperations.addPackageKeywordOperation(
        state.global,
        action as AddPackageKeywordAction,
        dispatch,
      );

      break;
    }

    case "REMOVE_PACKAGE_KEYWORD": {
      memoizedSchema(RemovePackageKeywordInputSchema).parse(action.input);

      vetraPackageBaseOperationsOperations.removePackageKeywordOperation(
        state.global,
        action as RemovePackageKeywordAction,
        dispatch,
      );

      break;
    }

    case "SET_PACKAGE_GITHUB_URL": {
      memoizedSchema(SetPackageGithubUrlInputSchema).parse(action.input);

      vetraPackageBaseOperationsOperations.setPackageGithubUrlOperation(
        state.global,
        action as SetPackageGithubUrlAction,
        dispatch,
      );

      break;
    }

    case "SET_PACKAGE_NPM_URL": {
      memoizedSchema(SetPackageNpmUrlInputSchema).parse(action.input);

      vetraPackageBaseOperationsOperations.setPackageNpmUrlOperation(
        state.global,
        action as SetPackageNpmUrlAction,
        dispatch,
      );

      break;
    }

    case "SET_APP_DID": {
      memoizedSchema(SetAppDidInputSchema).parse(action.input);

      vetraPackageBaseOperationsOperations.setAppDidOperation(
        state.global,
        action as SetAppDidAction,
        dispatch,
      );

      break;
    }

    default:
      return state;
  }
};

export const reducer: Reducer<VetraPackagePHState> =
  createReducer(stateReducer);
