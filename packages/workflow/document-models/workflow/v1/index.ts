/**
 * Version 1 of the Workflow model. ../index.ts materializes it as WorkflowV1.
 */
import { workflowModel } from "./definition.js";
import { workflowWorkflow } from "./modules/workflow.js";
import { workflowTrigger } from "./modules/trigger.js";
import { workflowSteps } from "./modules/steps.js";
import { workflowEdges } from "./modules/edges.js";
import { workflowVariables } from "./modules/variables.js";
import { workflowPolicy } from "./modules/policy.js";
import { workflowRuntime } from "./modules/runtime.js";
import { workflowPublishing } from "./modules/publishing.js";

export const workflowV1 = workflowModel.version({
  modules: [
    workflowWorkflow,
    workflowTrigger,
    workflowSteps,
    workflowEdges,
    workflowVariables,
    workflowPolicy,
    workflowRuntime,
    workflowPublishing,
  ],
});
