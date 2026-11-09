/**
 * NEXUS MCP — Public barrel
 *
 * Re-exports the brain context resolver and all 20 tool handlers as a
 * transport-agnostic API. `src/mcp/server.ts` wraps these same functions for
 * the stdio MCP protocol; this barrel lets an embedding host (e.g. a Cordis
 * plugin) call them directly and keep native return types and thrown errors
 * instead of the MCP text-content envelope.
 *
 * Every handler takes an explicit `BrainContext` — construct one with
 * `resolveBrainContext(startDir)`. Do not rely on its `process.cwd()`
 * default outside a CLI process; a host running against a different
 * project must always pass the target root explicitly.
 */

export { McpToolError, resolveBrainContext, type BrainContext } from './context.js';
export { BrainMemoryError, KNOWLEDGE_CATEGORIES } from '../utils/brain-memory.js';

export {
  addKnowledgeEntryTool,
  brainLogTool,
  briefTool,
  ContextFloorOverflow,
  doctorTool,
  getActivePlanTool,
  getAgentTool,
  getContextTool,
  getHandoffTool,
  getPlanTool,
  getSkillTool,
  getVitalSignsTool,
  listAgentsTool,
  listPlansTool,
  listSkillsTool,
  planCreateTool,
  planDoneTool,
  planNoteTool,
  planRecordAlignmentTool,
  planStartTool,
  planTickTool,
  planVerifyTool,
  projectGraphTool,
  queryKnowledgeTool,
  wakeTool,
  type ActivePlanResult,
  type AddKnowledgeInput,
  type ComposeContextInput,
  type ComposedContext,
  type ContextEviction,
  type GetContextInput,
  type HandoffResult,
  type KnowledgeMatch,
  type PlanCreateInput,
  type PlanCreateResult,
  type PlanDoneInput,
  type PlanDoneResult,
  type PlanRecordAlignmentInput,
  type PlanRecordAlignmentResult,
  type PlanStartInput,
  type PlanStartResult,
  type PlanTickInput,
  type PlanVerifyToolInput,
  type ProjectGraphToolInput,
  type QueryKnowledgeInput,
  type SkillSource,
  type SkillSummary,
  type WakeToolResult,
} from './tools.js';

export { buildMcpServer, type BuildMcpServerOptions } from './server.js';

// Re-exported alongside KNOWLEDGE_CATEGORIES: both are enums an embedding
// host needs to translate into its own tool-parameter schema (e.g. Cordis's
// ValueSchemaSpec `enum`), not just for internal validation.
export { PLAN_STATUSES } from '../utils/plans/types.js';
