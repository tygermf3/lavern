/**
 * Tool Converter — Bridges Shem MCP tool definitions to OpenAI function format.
 *
 * The Anthropic path wraps the Shem tools via `createSdkMcpServer`, but the
 * SDK's returned object is *not* an MCP server the rest of the world can talk
 * to — it's an internal `{ type, name, instance }` envelope with no
 * `listTools` / `callTool` surface. Trying to use it as a generic MCP server
 * is why this converter previously crashed with
 * `mcpServer.listTools is not a function`.
 *
 * Mistral and local providers don't need the SDK wrapper at all: every Shem
 * tool is already an `SdkMcpToolDefinition` (`{ name, description,
 * inputSchema, handler }`), and that's all OpenAI-compatible function
 * calling needs. We build the registry directly from the tool array
 * (see `buildShemTools` in `src/mcp/server.ts`).
 */

import { z } from 'zod';
import type { SdkMcpToolDefinition } from '@anthropic-ai/claude-agent-sdk';
import type { MistralToolDefinition } from './mistral.js';
import type { WorkflowTemplate } from '../types/workflow.js';

// ── Types ───────────────────────────────────────────────────────────────

/**
 * A resolved tool registry ready for the Mistral / local executor.
 */
export interface ToolRegistry {
  /** OpenAI function definitions (for the API request) */
  definitions: MistralToolDefinition[];
  /** Filter exposed definitions by an allow/deny predicate without removing callable handlers */
  filterDefinitions: (predicate: (name: string) => boolean) => MistralToolDefinition[];
  /** Call a tool by name, returns text result */
  callTool: (name: string, args: Record<string, unknown>) => Promise<string>;
}

/**
 * Recursively strip non-essential JSON Schema metadata ($schema, additionalProperties: false)
 * that bloats every OpenAI function definition without changing model argument structure.
 */
function compactJsonSchema(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(compactJsonSchema);
  }
  if (node !== null && typeof node === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (key === '$schema') continue;
      if (key === 'additionalProperties' && value === false) continue;
      out[key] = compactJsonSchema(value);
    }
    return out;
  }
  return node;
}

// ── Converter ───────────────────────────────────────────────────────────

/**
 * Build a ToolRegistry from a flat array of Shem tool definitions.
 *
 * The SDK stores `inputSchema` as a raw Zod *shape* (`AnyZodRawShape`),
 * not a fully-constructed `z.object(...)`. We wrap it on the fly here for
 * both schema export (toJSONSchema for the OpenAI request body) and
 * runtime validation (safeParse before handler dispatch). This matches
 * the pattern already used in `src/mcp/remote-bridge/dispatcher.ts`.
 *
 * When `allowedTools` (e.g., `template.availableTools`) is provided, only
 * tools permitted by the workflow template are exposed in `definitions`,
 * dramatically reducing per-turn schema token overhead without losing any
 * workflow capability.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function buildToolRegistry(
  tools: Array<SdkMcpToolDefinition<any>>,
  allowedTools?: readonly string[],
): ToolRegistry {
  const byName = new Map<string, (typeof tools)[number]>();
  const definitions: MistralToolDefinition[] = [];
  const allowedSet = allowedTools
    ? new Set(allowedTools.map(t => t.replace(/^mcp__shem__/, '')))
    : null;

  for (const t of tools) {
    byName.set(t.name, t);
    if (allowedSet && !allowedSet.has(t.name)) {
      continue;
    }

    let parameters: Record<string, unknown>;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const schema = z.object(t.inputSchema as any);
      parameters = compactJsonSchema(z.toJSONSchema(schema)) as Record<string, unknown>;
    } catch {
      // Fallback so a single broken schema doesn't sink the whole registry —
      // the tool stays callable, just without typed parameters.
      parameters = { type: 'object', properties: {}, additionalProperties: true };
    }
// start mfn block
if (t.name === 'record_pass_result') {
  const properties = parameters.properties as
    Record<string, any> | undefined;
  const itemSchema = properties?.findings?.items;

  if (itemSchema?.properties?.description) {
    itemSchema.properties.issue_text =
      itemSchema.properties.description;
    delete itemSchema.properties.description;

    if (Array.isArray(itemSchema.required)) {
      itemSchema.required = itemSchema.required.map(
        (key: string) =>
          key === 'description' ? 'issue_text' : key
      );
    }
  }
}
// end mfn block
    definitions.push({
      type: 'function' as const,
      function: {
        name: t.name,
        description: t.description ?? `Tool: ${t.name}`,
        parameters,
      },
    });
  }

  const callTool = async (name: string, args: Record<string, unknown>): Promise<string> => {
    const tool = byName.get(name);
    if (!tool) return `[TOOL ERROR] Unknown tool: ${name}`;

    // Validate args with the same Zod shape we exposed to the model.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const schema = z.object(tool.inputSchema as any);
    // comment out mfn      const parsed = schema.safeParse(args ?? {});
// start mfn block
let validationArgs = args ?? {};

if (
  name === 'record_pass_result' &&
  Array.isArray(validationArgs.findings)
) {
  validationArgs = {
    ...validationArgs,
    findings: validationArgs.findings.map(finding => {
      if (
        finding === null ||
        typeof finding !== 'object' ||
        Array.isArray(finding)
      ) {
        return finding;
      }

      const item = { ...finding } as Record<string, unknown>;

      if (
        item.description === undefined &&
        typeof item.issue_text === 'string'
      ) {
        item.description = item.issue_text;
      }

      delete item.issue_text;
      return item;
    }),
  };
}
const parsed = schema.safeParse(validationArgs);
// end mfn block




    if (!parsed.success) {
      const message = parsed.error.issues
        .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
        .join('; ');
      return `[TOOL ERROR] ${name} invalid args: ${message}`;
    }

    try {
      // The SDK handler signature is `(args, extra)`. We pass `undefined` for
      // extra — same as the remote bridge does — because the in-process
      // tools don't depend on the extra context.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result = await (tool.handler as any)(parsed.data, undefined);

      // Some MCP tools (e.g., document-reader tools) return plain strings directly.
      if (typeof result === 'string') {
        return result;
      }

      const content: Array<{ type: string; text?: string }> = Array.isArray(result?.content) ? result.content : [];
      const text = content
        .filter((c) => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text as string)
        .join('\n');

      if (result?.isError) {
        return `[TOOL ERROR] ${text || 'Unknown tool error'}`;
      }
      return text;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return `[TOOL ERROR] ${name} failed: ${message}`;
    }
  };

  const filterDefinitions = (predicate: (name: string) => boolean): MistralToolDefinition[] =>
    definitions.filter((d) => predicate(d.function.name));

  return { definitions, filterDefinitions, callTool };
}

// ── Phase-Scoped Tool Selection & Lossless Document Compaction ──────────

const LATE_STAGE_LEARNING_TOOLS = new Set([
  'compile_report_card',
  'get_report_card',
  'run_feedback_loop',
  'update_precedent_effectiveness',
  'record_anti_pattern',
  'update_baselines',
  'check_against_baseline',
  'get_quality_trend',
  'compile_legal_md',
  'get_legal_md',
]);

const VERIFICATION_PASS_TOOLS = new Set([
  'check_document_structure',
  'check_document_formatting',
  'record_pass_result',
  'compile_verification_report',
]);

const SCORING_TOOLS = new Set([
  'calculate_complexity_tax',
  'calculate_readability_score',
  'calculate_findability_score',
  'compare_before_after',
]);

const MEMORY_WRITE_TOOLS = new Set([
  'add_institutional_memory',
  'save_matter_memory',
  'save_precedent',
]);

const INTAKE_DEFERRED_TOOLS = new Set([
  'get_findings',
  'get_challenges',
  'get_unresolved_debates',
  'get_debate_summary',
  'run_dissent_panel',
  'decline_to_find',
  'run_quality_check',
  'record_quality_result',
  'request_risk_assessment',
  'record_risk_assessment',
]);

/**
 * Select the minimal phase-relevant subset of tool definitions for the active workflow step.
 * Honors `template.phasePermissions[currentStep].denyTools` and defers late-stage / specialized
 * tools until their phase arrives, cutting Turn-1 schema payload ~65-75% with zero capability loss.
 */
export function selectToolsForStep(
  registry: ToolRegistry,
  template: WorkflowTemplate,
  currentStep?: string,
): MistralToolDefinition[] {
  const step = currentStep ?? template.steps[0];
  if (!step) return registry.definitions;

  const denied = new Set(
    (template.phasePermissions?.[step]?.denyTools ?? []).map((t) => t.replace(/^mcp__shem__/, '')),
  );

  const isLateStage = step === 'synthesis' || step === 'final_gate' || step === 'delivered';
  const isVerificationStep = step === 'verification_pass' || template.id === 'verification';
  const isEarlyStep = step === 'intake' || step === 'decomposition';

  return registry.filterDefinitions((name) => {
    if (denied.has(name)) return false;
    if (!isLateStage && LATE_STAGE_LEARNING_TOOLS.has(name)) return false;
    if (!isVerificationStep && VERIFICATION_PASS_TOOLS.has(name)) return false;
    if ((isEarlyStep || step === 'final_gate') && SCORING_TOOLS.has(name)) return false;
    if (isEarlyStep && MEMORY_WRITE_TOOLS.has(name)) return false;
    if (step === 'intake' && INTAKE_DEFERRED_TOOLS.has(name)) return false;
    return true;
  });
}

/**
 * Lossless whitespace & Markdown-table compaction for uploaded documents.
 * Preserves 100% of words, clause numbers, dollar figures, dates, and privacy tokens
 * while trimming PDF/Markdown blank-line runs, trailing whitespace, and padded table rules.
 */
export function compactDocumentText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\|[ \t]*-{4,}[ \t]*(?=\|)/g, '|---')
    .replace(/([^ \t\n])[ \t]{3,}/g, '$1 ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
