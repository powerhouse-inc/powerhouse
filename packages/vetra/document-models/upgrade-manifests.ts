/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */
import type { UpgradeManifest } from "document-model";
import { appModuleUpgradeManifest } from "document-models/app-module/upgrades";
import { audienceSheetUpgradeManifest } from "document-models/audience-sheet/upgrades";
import { brandSheetUpgradeManifest } from "document-models/brand-sheet/upgrades";
import { documentEditorUpgradeManifest } from "document-models/document-editor/upgrades";
import { featureUpgradeManifest } from "document-models/feature/upgrades";
import { problemSheetUpgradeManifest } from "document-models/problem-sheet/upgrades";
import { processorModuleUpgradeManifest } from "document-models/processor-module/upgrades";
import { subgraphModuleUpgradeManifest } from "document-models/subgraph-module/upgrades";
import { vetraPackageUpgradeManifest } from "document-models/vetra-package/upgrades";
import { workBreakdownStructureUpgradeManifest } from "document-models/work-breakdown-structure/upgrades";
import * as codeFirstSource0 from "./agent-module/index.js";
import * as codeFirstSource1 from "./environment/index.js";
import * as codeFirstSource2 from "./releases/index.js";

export const upgradeManifests: UpgradeManifest<readonly number[]>[] = [
  appModuleUpgradeManifest,
  audienceSheetUpgradeManifest,
  brandSheetUpgradeManifest,
  documentEditorUpgradeManifest,
  featureUpgradeManifest,
  problemSheetUpgradeManifest,
  processorModuleUpgradeManifest,
  subgraphModuleUpgradeManifest,
  vetraPackageUpgradeManifest,
  workBreakdownStructureUpgradeManifest,
  codeFirstSource0.agentUpgradeManifest,
  codeFirstSource1.environmentUpgradeManifest,
  codeFirstSource2.releasesUpgradeManifest,
];
