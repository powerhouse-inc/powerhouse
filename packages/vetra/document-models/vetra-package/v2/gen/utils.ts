/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */
import type { DocumentModelUtils, PHBaseState, Reducer } from "document-model";
import {
  baseCreateDocument,
  baseLoadFromInputVersioned,
  baseSaveToFileHandle,
  createBaseState,
} from "document-model";
import { vetraPackageUpgradeManifest } from "../../upgrades/upgrade-manifest.js";
import { reducer as reducerV1 } from "../../v1/gen/reducer.js";
import {
  assertIsVetraPackageDocument,
  assertIsVetraPackageState,
  isVetraPackageDocument,
  isVetraPackageState,
} from "./document-schema.js";
import { vetraPackageDocumentType } from "./document-type.js";
import { reducer } from "./reducer.js";
import type {
  VetraPackageGlobalState,
  VetraPackageLocalState,
  VetraPackagePHState,
} from "./types.js";

export const initialGlobalState: VetraPackageGlobalState = {
  name: null,
  description: null,
  category: null,
  author: {
    name: null,
    website: null,
  },
  keywords: [],
  githubUrl: null,
  npmUrl: null,
  appDid: null,
};
export const initialLocalState: VetraPackageLocalState = {};

export const utils: DocumentModelUtils<VetraPackagePHState> = {
  fileExtension: ".pkg",
  createState(state) {
    return {
      ...createBaseState(state?.auth, { version: 2, ...state?.document }),
      global: { ...initialGlobalState, ...state?.global },
      local: { ...initialLocalState, ...state?.local },
    };
  },
  createDocument(state) {
    return baseCreateDocument(
      utils.createState,
      state,
      vetraPackageDocumentType,
    );
  },
  saveToFileHandle(document, input) {
    return baseSaveToFileHandle(document, input);
  },
  loadFromInput(input) {
    return baseLoadFromInputVersioned(input, {
      reducers: {
        1: reducerV1 as unknown as Reducer<PHBaseState>,
        2: reducer as unknown as Reducer<PHBaseState>,
      },
      upgradeManifest: vetraPackageUpgradeManifest,
    });
  },
  isStateOfType(state) {
    return isVetraPackageState(state);
  },
  assertIsStateOfType(state) {
    return assertIsVetraPackageState(state);
  },
  isDocumentOfType(document) {
    return isVetraPackageDocument(document);
  },
  assertIsDocumentOfType(document) {
    return assertIsVetraPackageDocument(document);
  },
};
