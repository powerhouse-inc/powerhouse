import { AppModule as AppModuleV1 } from "document-models/app-module/v1";
import { AudienceSheet as AudienceSheetV1 } from "document-models/audience-sheet/v1";
import { BrandSheet as BrandSheetV1 } from "document-models/brand-sheet/v1";
import { DocumentEditor as DocumentEditorV1 } from "document-models/document-editor/v1";
import { Feature as FeatureV1 } from "document-models/feature/v1";
import { ProblemSheet as ProblemSheetV1 } from "document-models/problem-sheet/v1";
import { ProcessorModule as ProcessorModuleV1 } from "document-models/processor-module/v1";
import { SubgraphModule as SubgraphModuleV1 } from "document-models/subgraph-module/v1";
import { VetraPackage as VetraPackageV1 } from "document-models/vetra-package/v1";
import { VetraPackage as VetraPackageV2 } from "document-models/vetra-package/v2";
import { WorkBreakdownStructure as WorkBreakdownStructureV1 } from "document-models/work-breakdown-structure/v1";
import * as codeFirstSource0 from "./agent-module/index.js";
import * as codeFirstSource1 from "./environment/index.js";
import * as codeFirstSource2 from "./releases/index.js";

/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */

export const documentModels = [
  AppModuleV1,
  AudienceSheetV1,
  BrandSheetV1,
  DocumentEditorV1,
  FeatureV1,
  ProblemSheetV1,
  ProcessorModuleV1,
  SubgraphModuleV1,
  VetraPackageV1,
  VetraPackageV2,
  WorkBreakdownStructureV1,
  codeFirstSource0.Agent,
  codeFirstSource1.Environment,
  codeFirstSource1.EnvironmentV1,
  codeFirstSource2.Releases,
] as const;
