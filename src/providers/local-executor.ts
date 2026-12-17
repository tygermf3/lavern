/**
 * Local Executor — Parallel workflow runner for the Local provider.
 *
 * This replaces `query()` from the Claude Agent SDK when LAVERN_PROVIDER=mistral.
 * Instead of multi-agent subprocess orchestration, it runs a single-orchestrator
 * chat completion loop that calls the same MCP tools.
 *
 * Architecture:
 * - Same system prompt (soul + personality + orchestrator prompt)
 * - Same user prompt (buildPromptFromRequest)
 * - Same MCP tools (debate board, scoring, workflow engine, etc.)
 * - Different execution: OpenAI-compatible chat loop instead of Agent SDK
 *
 * The orchestrator prompt already describes how to work through steps and
 * delegate to specialists. For Local, "delegation" happens inline via
 * tool calls rather than subprocess spawning.
 */

import { buildShemTools } from '../mcp/server.js';
import { agentProfiles } from '../agents/profiles.js';
import { getOrchestratorForWorkflow } from '../workflows/orchestrator-mapping.js';
import { eventTimestamp } from '../events/event-bus.js';
import { assessCompletion, markIncomplete } from '../workflows/completion.js';
import { handleSessionError } from '../utils/error-recovery.js';
import { config } from '../config.js';
import { localChat, isRemoteOpenAICompat } from './local.js';
import { buildToolRegistry } from './tool-converter.js';
import { assembleLocalDocument } from './local-assembler.js';
import { AUTHORITY_WATERFALL_PROMPT } from '../connectors/authority-waterfall.js';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import type { SessionState } from '../session/session-state.js';
import type { LegalRequest, RouterClassification } from '../types/index.js';
import type { WorkflowTemplate } from '../types/workflow.js';
import type { SchemOptions } from '../orchestrator.js';
import type OpenAI from 'openai';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('LOCAL');

// ── Constants ────────────────────────────────────────────────────────────

/** Maximum size for session.finalOutput to prevent unbounded memory growth. */
const MAX_FINAL_OUTPUT_BYTES = 500_000;

// ── Types ───────────────────────────────────────────────────────────────

type ChatMessage = OpenAI.Chat.Completions.ChatCompletionMessageParam;

// ── Main Executor ───────────────────────────────────────────────────────

/**
 * Run a workflow using Local instead of the Claude Agent SDK.
 *
 * This is the parallel execution path — same inputs and outputs as
 * `runGenericWorkflow()`, but uses Local's chat completion API
 * with tool calling instead of the Agent SDK's `query()`.
 */
export async function runLocalWorkflow(
  request: LegalRequest,
  template: WorkflowTemplate,
  classification: RouterClassification,
  session: SessionState,
  options: SchemOptions = {},
): Promise<SessionState> {
  const {
    maxBudgetUsd = config.defaultBudgetUsd,
    maxTurns = config.genericMaxTurns,
    logLevel = config.logLevel,
  } = options;

  const model = config.local.defaultModel;

  session.budgetUsd = maxBudgetUsd;
  session.workflowTemplateId = template.id;
  session.legalRequest = request;

  if (logLevel === 'debug') {
    process.env.SHEM_LOG_LEVEL = 'debug';
  }

  // Emit session start event
  session.events.emitEvent({
    type: 'session_start',
    sessionId: session.id,
    document: request.documentPath ?? request.requestText ?? '(no document)',
    timestamp: eventTimestamp(),
  });

  logger.info('Starting Local workflow', {
    sessionId: session.id,
    workflow: `${template.id} (${template.name})`,
    requestType: classification.requestType,
    budget: maxBudgetUsd.toFixed(2),
    model: config.local.defaultModel,
    specialists: classification.selectedSpecialists.join(', '),
  });

  // ── Build system prompt (identical to Claude path) ──────────────────

  // Soul injection
  const soulText = session.soul
    ?? (() => {
      try {
        const soulPath = join(options.cwd ?? process.cwd(), 'SOUL.md');
        if (existsSync(soulPath)) return readFileSync(soulPath, 'utf-8').trim();
      } catch { /* non-fatal */ }
      return '';
    })();
  const soulPrefix = soulText
    ? `\n## Client's Firm Personality\n${soulText}\n\n`
    : '';

  // Orchestrator personality
  const orchestratorRole = template.orchestratorArchetype
    ?? getOrchestratorForWorkflow(template.id);
  const orchestratorProfile = orchestratorRole ? agentProfiles[orchestratorRole] : undefined;
  const personalityPrefix = orchestratorProfile
    ? `\n## Your Orchestrator Personality\nYou are "${orchestratorProfile.displayName}" — ${orchestratorProfile.tagline}\nWork style: ${orchestratorProfile.personality.workStyle}\n\n`
    : '';

  const waterfallSuffix = template.id === 'tabulate' ? '' : `\n${AUTHORITY_WATERFALL_PROMPT}`;
  const systemPrompt = soulPrefix + personalityPrefix + template.orchestratorPrompt + waterfallSuffix +
    `\n\n## Provider Note\nYou are running on Local (${model}). You are a single orchestrator — there are no subagents. Execute all analysis steps yourself using the available tools. Work through each workflow step methodically.`;

  // ── Build user prompt (reuse existing logic) ──────────────────────
  const userPrompt = buildPromptFromRequest(request, template, classification, session);

  // ── Build tool registry from raw tool array ───────────────────────
  // The SDK's createSdkMcpServer returns an opaque `{ type, name, instance }`
  // envelope, not a callable MCP server — we build the registry directly
  // from the same tool array that the Anthropic path wraps. See the
  // `buildShemTools` exporter in src/mcp/server.ts.
  const toolRegistry = buildToolRegistry(buildShemTools(session, template));
// start mfn block
const verificationToolDefinition = toolRegistry.definitions.find(
  definition => definition.function.name === 'record_pass_result'
);

logger.info('Verification tool schema diagnostic', {
  schema: verificationToolDefinition?.function.parameters ?? null,
});
// end mfn block
  // ── Initialize conversation ───────────────────────────────────────
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

  // ── Chat completion loop ──────────────────────────────────────────
  let turns = 0;
  let totalCost = 0;
// begin mfn block
  let noToolRecoveryAttempts = 0;
  const MAX_NO_TOOL_RECOVERY_ATTEMPTS = 2;
// end mfn block

  try {
    while (turns < maxTurns) {
      // Check if session was halted (cancelled by user)
      if (session.isHalted()) {
        logger.info('Session halted — stopping execution');
        break;
      }

      // Budget check
      if (totalCost >= maxBudgetUsd) {
        logger.info('Budget exhausted', { cost: totalCost.toFixed(4), budget: maxBudgetUsd.toFixed(2) });
        break;
      }
// begin mfn block
        const finalWorkflowStep =
        template.steps[template.steps.length - 1];

        const readyForFinalResponse =
        finalWorkflowStep !== undefined &&
        assessCompletion(session, template).outcome === 'completed' &&
        session.genericWorkflow?.completedSteps.includes(
          finalWorkflowStep
        ) === true;
        const result = await localChat({
        model,
        messages,
        tools: toolRegistry.definitions,
        toolChoice: readyForFinalResponse ? 'none' : 'auto',
        temperature: model === 'gpt-oss:20b' ? 1.0 : 0.1,    // mfn changed from 0.1 to 1 for gpt-oss:20b to reduce hallucinations and improve reasoning
        maxTokens: 10240,  // mfn increased from 8192
        ...(model === 'gpt-oss:20b'
        ? { reasoningEffort: 'medium' as const }
        : {}),
      });

      turns++;
      totalCost += result.cost;
      session.updateCost(totalCost);

      if (logLevel === 'debug') {
        logger.error('Turn completed', { turn: turns, turnCost: result.cost.toFixed(4), totalCost: totalCost.toFixed(4), finishReason: result.finishReason });
      }

      const msg = result.message;
// block added mfn
      // Metadata only: no document text or reasoning content logged.
const diagnosticMessage = msg as typeof msg & {
  reasoning?: unknown;
};

const reasoningChars =
  typeof diagnosticMessage.reasoning === 'string'
    ? diagnosticMessage.reasoning.length
    : null;

const hasUsableText =
  typeof msg.content === 'string' &&
  msg.content.trim().length > 0;

const toolCallCount = msg.tool_calls?.length ?? 0;
const completionSnapshot = assessCompletion(session, template);

logger.info('Local response metadata', {
  sessionId: session.id,
  turn: turns,
  maxTurns,
  model: result.model,

  messageCount: messages.length,
  availableToolCount: toolRegistry.definitions.length,

  finishReason: result.finishReason,
  promptTokens: result.usage?.prompt_tokens,
  completionTokens: result.usage?.completion_tokens,
  totalTokens: result.usage?.total_tokens,

  messageKeys: Object.keys(msg),
  contentChars:
    typeof msg.content === 'string' ? msg.content.length : null,
  hasUsableText,
  reasoningChars,

  toolCallCount,
  toolNames: msg.tool_calls?.map(call => call.function.name) ?? [],

  currentStep: session.genericWorkflow?.currentStep,
  completedStepCount:
    session.genericWorkflow?.completedSteps.length ?? 0,
  workflowOutcome: completionSnapshot.outcome,
  willExitForNoToolCalls: toolCallCount === 0,
});

if (
  toolCallCount === 0 &&
  completionSnapshot.outcome !== 'completed'
) {
  logger.warn('Local response has no tool calls while workflow unfinished', {
    sessionId: session.id,
    turn: turns,
    currentStep: session.genericWorkflow?.currentStep,
    finishReason: result.finishReason,
    hasUsableText,
    reasoningChars,
    reasons: completionSnapshot.reasons,
  });
}
// end added block by mfn

      // Emit activity for frontend (use tool_used which the frontend renders)
      if (msg.content) {
        session.events.emitEvent({
          type: 'tool_used',
          tool: 'orchestrator_output',
          agent: 'orchestrator',
          timestamp: eventTimestamp(),
        });

        // Capture output (capped to prevent unbounded memory growth)
        if (session.finalOutput.length < MAX_FINAL_OUTPUT_BYTES) {
          session.finalOutput += msg.content;
        }
        if (logLevel === 'debug') {
          process.stdout.write(msg.content);
          process.stdout.write('\n');
        }
      }

      // If no tool calls → done
// begin comment out mfn block
//      if (!msg.tool_calls || msg.tool_calls.length === 0) {
//        messages.push(msg);
//        break;
//      }
// end comment out mfn block


// begin mfn block
      // A no-tool response must not automatically end unfinished work.
      if (!msg.tool_calls || msg.tool_calls.length === 0) {
        const stopAssessment = assessCompletion(session, template);
        const lastStep = template.steps[template.steps.length - 1];
        const finalStepPending =
          lastStep !== undefined &&
          session.genericWorkflow?.currentStep === lastStep &&
          !session.genericWorkflow.completedSteps.includes(lastStep);

        if (
                    (stopAssessment.outcome === 'interrupted' || finalStepPending) &&
          !session.isHalted() &&
          noToolRecoveryAttempts < MAX_NO_TOOL_RECOVERY_ATTEMPTS &&
          turns < maxTurns
        ) {
          noToolRecoveryAttempts++;

          logger.warn('Retrying unfinished workflow after no-tool response', {
            sessionId: session.id,
            turn: turns,
            recoveryAttempt: noToolRecoveryAttempts,
            maxRecoveryAttempts: MAX_NO_TOOL_RECOVERY_ATTEMPTS,
            finishReason: result.finishReason,
            currentStep: session.genericWorkflow?.currentStep,
            assessmentOutcome: stopAssessment.outcome,
            finalStepPending,
            reasons: stopAssessment.reasons,
          });

          // Preserve visible text, but do not replay reasoning-only output.
          if (
            typeof msg.content === 'string' &&
            msg.content.trim().length > 0
          ) {
            messages.push({
              role: 'assistant',
              content: msg.content,
            });
          }

          messages.push({
            role: 'user',
            content: [
              'The workflow is not complete.',
              `Current recorded step: ${
                session.genericWorkflow?.currentStep ?? 'unknown'
              }.`,
              `Your previous response ended with finish reason "${
                result.finishReason ?? 'unknown'
              }" and contained no tool calls.`,
              'Continue from the existing workflow state; do not restart.',
              'Use the available tools to perform the next required action.',
              ...(finalStepPending
            ? [
                `The final workflow step "${lastStep}" has not been recorded as completed.`,
                'Check the current step requirements and complete any outstanding required actions.',
                'Once those requirements are satisfied, call advance_step to record completion of this final step.',
                'Do not stop with a narrative response while the final step remains pending.',
              ]
            : []),
              'Keep this response focused and concise.',
              'Do not skip required analysis, fabricate findings, or advance',
              'a step unless its requirements have actually been satisfied.',
            ].join(' '),
          });

          continue;
        }

        messages.push(msg);
        break;
      }
// end mfn block





// ── Execute tool calls ──────────────────────────────────────────
      messages.push(msg); // assistant message with tool_calls

      for (const toolCall of msg.tool_calls) {
        if (toolCall.type !== 'function') continue;

        const toolName = toolCall.function.name;
        let toolArgs: Record<string, unknown>;

        try {
          toolArgs = JSON.parse(toolCall.function.arguments);
        } catch (parseErr) {
          logger.warn('Failed to parse tool arguments', { toolName, error: parseErr instanceof Error ? parseErr.message : parseErr });
          toolArgs = {};
        }

        if (logLevel === 'debug') {
          logger.error('Tool call', { toolName, args: JSON.stringify(toolArgs).substring(0, 100) });
        }

        // Emit tool use event
        session.events.emitEvent({
          type: 'tool_used',
          tool: toolName,
          agent: 'orchestrator',
          timestamp: eventTimestamp(),
        });

        // Execute tool via MCP server
        const toolResult = await toolRegistry.callTool(toolName, toolArgs);
// start mfn block
        // start mfn full-bench candidate assembly
let candidateAssemblyNotice = '';

if (
  template.id === 'full-bench' &&
  toolName === 'advance_step' &&
  toolArgs.completed_step === 'synthesis' &&
  session.genericWorkflow?.currentStep === 'verification_pass' &&
  !session.assembledDocument
) {
  try {
    const candidate = await assembleLocalDocument(session, request);

    if (!candidate.trim()) {
      throw new Error('Full Bench candidate assembly returned an empty document.');
    }

    session.assembledDocument = candidate;

    candidateAssemblyNotice = [
      '',
      'FULL BENCH CANDIDATE ASSEMBLED',
      'The following is the candidate deliverable for verification.',
      'Verify this candidate, not merely the source agreement or prior findings.',
      'Do not claim checks that were not performed.',
      'The candidate will be reused for delivery rather than regenerated.',
      '',
      '--- BEGIN CANDIDATE DELIVERABLE ---',
      candidate,
      '--- END CANDIDATE DELIVERABLE ---',
    ].join('\n');
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    logger.error('Full Bench candidate assembly failed', {
      sessionId: session.id,
      reason,
    });

    session.halt(`Full Bench candidate assembly failed: ${reason}`);

    candidateAssemblyNotice =
      '\nERROR: Candidate assembly failed. The session has been halted; ' +
      'do not record verification results or request final delivery approval.';
  }
}
        if (toolName === 'save_precedent') {
          const requiredFields = [
            'document_type',
            'jurisdiction',
            'pattern_name',
            'pattern_description',
            'before_snippet',
            'after_snippet',
            'quality_score',
          ];

          logger.info('Precedent save diagnostic', {
            sessionId: session.id,
            turn: turns,
            argumentKeys: Object.keys(toolArgs),
            missingFields: requiredFields.filter(
              name => toolArgs[name] === undefined
            ),
            argumentTypes: Object.fromEntries(
              requiredFields.map(name => [
                name,
                toolArgs[name] === null
                  ? 'null'
                  : typeof toolArgs[name],
              ])
            ),
            toolError: toolResult.startsWith('TOOL ERROR'),
            resultCategory: toolResult.startsWith('TOOL ERROR')
              ? 'tool_error'
              : toolResult.startsWith('Saved precedent:')
                ? 'saved'
                : 'other',
            precedentsSavedCount: session.precedentsSaved.length,
          });
        }
        // end mfn precedent diagnostic
        if (toolName === 'record_pass_result') {
          logger.info('Verification pass recording diagnostic', {
            sessionId: session.id,
            turn: turns,
            pass:
              typeof toolArgs.pass === 'string'
                ? toolArgs.pass
                : null,
            score:
              typeof toolArgs.score === 'number'
                ? toolArgs.score
                : null,
            findingsCount:
              Array.isArray(toolArgs.findings)
                ? toolArgs.findings.length
                : null,
// mfn later start block
findingShapes:
  Array.isArray(toolArgs.findings)
    ? toolArgs.findings.slice(0, 3).map(finding =>
        finding !== null &&
        typeof finding === 'object' &&
        !Array.isArray(finding)
          ? Object.fromEntries(
              Object.entries(finding).map(([key, value]) => [
                key,
                value === null
                  ? 'null'
                  : Array.isArray(value)
                    ? 'array'
                    : typeof value,
              ])
            )
          : {
              valueType:
                finding === null
                  ? 'null'
                  : Array.isArray(finding)
                    ? 'array'
                    : typeof finding,
            }
      )
    : null,
// mfn later end block
                recordedPassCount: session.verificationPassResults.length,
            recordedPassNames: session.verificationPassResults.map(
              result => result.pass
            ),
            toolError: toolResult.startsWith('[TOOL ERROR]'),
            errorSummary: toolResult.startsWith('[TOOL ERROR]')
              ? toolResult.slice(0, 500)
              : undefined,
          });
}
// end mfn block

        // Add tool result to conversation
        messages.push({
          role: 'tool' as const,
          tool_call_id: toolCall.id,
            content: toolResult + candidateAssemblyNotice,
        });

        // Emit cost update
        session.events.emitEvent({
          type: 'cost_update',
          totalUsd: totalCost,
          budgetUsd: maxBudgetUsd,
          timestamp: eventTimestamp(),
        });

        // Check halt between tool calls
        if (session.isHalted()) {
          logger.info('Session halted during tool execution');
          break;
        }
      }
    }

    if (turns >= maxTurns) {
      logger.warn('Hit max turns', { maxTurns });
    }

  } catch (error) {
    const sessionError = handleSessionError(session, error);
    logger.error('Workflow error', { workflow: template.id, step: sessionError.step, error: sessionError.cause });

    session.events.emitEvent({
      type: 'session_end',
      sessionId: session.id,
      totalCost,
      duration: 0,
      timestamp: eventTimestamp(),
    });
    throw error;
  }

  // ── Completion contract — only a finished workflow may be delivered ──
  // A one-turn limit used to mark an unfinished review "delivered" with no
  // gate decision. Assess first; anything but 'completed' is preserved as
  // partial, labelled work with no assembly and no forced step advance.
  const assessment = assessCompletion(session, template);
  if (assessment.outcome !== 'completed') {
    markIncomplete(session, assessment);
    logger.error('Engagement did not complete — no assembly', { workflow: template.id, provider: 'Local', outcome: assessment.outcome, reasons: assessment.reasons });
    session.events.emitEvent({
      type: 'error',
      message: `Engagement ended as ${assessment.outcome.replace('_', ' ')}: ${assessment.reasons.join(' ')}`,
      source: 'orchestrator',
      timestamp: eventTimestamp(),
    });
    session.events.emitEvent({
      type: 'session_end',
      sessionId: session.id,
      totalCost,
      duration: 0,
      timestamp: eventTimestamp(),
      outcome: assessment.outcome,
    });
    return session;
  }
// start mfn block delivery without full-bench candidate
  if (
    template.id === 'full-bench' &&
    !session.assembledDocument.trim()
  ) {
    const reason =
      'Full Bench cannot deliver without an assembled candidate.';

    session.halt(reason);

    const failedAssessment = assessCompletion(session, template);
    markIncomplete(session, failedAssessment);

    logger.error(reason, {
      sessionId: session.id,
      outcome: failedAssessment.outcome,
    });

    session.events.emitEvent({
      type: 'error',
      message: reason,
      source: 'document-assembler',
      timestamp: eventTimestamp(),
    });

    session.events.emitEvent({
      type: 'session_end',
      sessionId: session.id,
      totalCost,
      duration: 0,
      timestamp: eventTimestamp(),
      outcome: failedAssessment.outcome,
    });

    return session;
  }
// end mfn block delivery without full-bench candidate
  session.outcome = 'completed';

  // ── Document assembly (via Local) ─────────────────────────────────

  try {
    // start mfn preserve full-bench candidate
if (template.id === 'full-bench') {
  const appendixHeading = '## Final Recorded Workflow Snapshot';

  // Preserve the reviewed candidate; append final records without an LLM call.
  if (!session.assembledDocument.includes(appendixHeading)) {
    const finalRecords = {
      sessionOutcome: session.outcome,
      workflow: session.genericWorkflow ?? null,
      findingsCount: session.debate.findings.length,
      resolutionsCount: session.debate.resolutions.length,
      verificationResults: session.verificationResults,
      verificationPassResults: session.verificationPassResults,
      compiledVerification: session.verification ?? null,
      gateDecisions: session.gateDecisions,
    };

    session.assembledDocument += [
      '',
      '',
      '---',
      '',
      appendixHeading,
      '',
      'This snapshot was appended after workflow completion without ' +
        'regenerating the candidate above. It updates earlier workflow ' +
        'status and verification counts; it does not revise the legal analysis.',
      '',
      'Earlier audit statements describe the records available when the ' +
        'candidate was assembled. Later verification findings, if any, ' +
        'are recorded below and are not necessarily incorporated into ' +
        'the candidate text.',
      '',
      'These are recorded system assessments, not independent proof of ' +
        'legal accuracy. Stored boolean flags do not establish a ' +
        'three-way verification verdict.',
      '',
      '```json',
      JSON.stringify(finalRecords, null, 2),
      '```',
      '',
    ].join('\n');
  }

  logger.info('Preserved Full Bench candidate with final recorded snapshot', {
    sessionId: session.id,
    chars: session.assembledDocument.length,
  });
} else {
  session.assembledDocument = await assembleLocalDocument(session, request);
}
// end mfn preserve full-bench candidate
    if (!session.assembledDocument) {
      session.events.emitEvent({
        type: 'error',
        message: 'Document assembly could not produce a deliverable. You can retry from the delivery view.',
        source: 'document-assembler',
        timestamp: eventTimestamp(),
      });
    }
  } catch (assemblyError) {
    logger.error('Document assembly failed (non-fatal)', { error: assemblyError });
    session.events.emitEvent({
      type: 'error',
      message: `Document assembly error: ${assemblyError instanceof Error ? assemblyError.message : String(assemblyError)}`,
      source: 'document-assembler',
      timestamp: eventTimestamp(),
    });
  }

  // Advance workflow state so the polling sync doesn't reset the UI back to
  // 'intake' after session_end. The local path doesn't emit per-step
  // workflow_step events, so currentStep would otherwise stay at its initial
  // 'intake' value forever.
  const previousStep = session.workflow.currentStep;
  if (!session.workflow.completedSteps.includes(previousStep)) {
    session.workflow.completedSteps.push(previousStep);
  }
  session.workflow.currentStep = 'delivered';
  session.workflow.lastTransitionAt = new Date().toISOString();
  // /api/sessions/:id reads `genericWorkflow?.currentStep ?? workflow.currentStep`,
  // so if the agent ever initialized genericWorkflow we must advance it too —
  // otherwise the polling sync overrides the WS-driven 'delivered' state.
  if (session.genericWorkflow) {
    const gwPrevious = session.genericWorkflow.currentStep;
    if (!session.genericWorkflow.completedSteps.includes(gwPrevious)) {
      session.genericWorkflow.completedSteps.push(gwPrevious);
    }
    session.genericWorkflow.currentStep = 'delivered';
    session.genericWorkflow.lastTransitionAt = new Date().toISOString();
  }
  session.events.emitEvent({
    type: 'workflow_step',
    step: 'delivered',
    previousStep,
    timestamp: eventTimestamp(),
  });

  // Emit session_end — assembly is complete
  session.events.emitEvent({
    type: 'session_end',
    sessionId: session.id,
    totalCost,
    duration: 0,
    timestamp: eventTimestamp(),
  });

  logger.info('Session complete', {
    workflow: template.id,
    provider: 'Local',
    cost: totalCost.toFixed(2),
    turns,
    findings: session.debate.findings.length,
    resolutions: session.debate.resolutions.length,
  });

  return session;
}

// ── Prompt Builder (duplicated from executor.ts to avoid circular deps) ──

function buildPromptFromRequest(
  request: LegalRequest,
  template: WorkflowTemplate,
  classification: RouterClassification,
  session: SessionState,
): string {
  const parts: string[] = [];

  if (request.documentPath) {
    parts.push(`Analyze the document at: ${request.documentPath}`);
  }
  if (request.requestText) {
    parts.push(`Request: ${request.requestText}`);
  }

  if (request.context) {
    const ctx = request.context;
    const contextParts: string[] = [];
    if (ctx.moment) contextParts.push(`**Moment**: ${ctx.moment}`);
    if (ctx.audience) contextParts.push(`**Audience**: ${ctx.audience}`);
    if (ctx.jurisdiction) contextParts.push(`**Jurisdiction**: ${ctx.jurisdiction}`);
    if (ctx.documentType) contextParts.push(`**Document Type**: ${ctx.documentType}`);
    if (ctx.focus) contextParts.push(`**Focus Area**: ${ctx.focus}`);
    if (contextParts.length > 0) {
      parts.push(`\nContext:\n${contextParts.map(c => `- ${c}`).join('\n')}`);
    }
  }

  // v0.14.5 — embed full document text inline
  // Local Ollama models use a tighter budget (50k/110k); remote OpenAI-compatible
  // endpoints (e.g. OpenRouter 1M-context models) get generous headroom so multi-doc
  // packets aren't truncated or skipped.
  if (session.documents.length > 0) {
    const isRemote = isRemoteOpenAICompat();
    const PER_DOC_BUDGET = isRemote ? 600_000 : 50_000;
    const TOTAL_BUDGET   = isRemote ? 1_500_000 : 110_000;
    let remaining = TOTAL_BUDGET;

    parts.push('\n══════════════════════════════════════════════════════════════');
    parts.push('UPLOADED DOCUMENTS — full text included below');
    parts.push('══════════════════════════════════════════════════════════════');
    parts.push(`${session.documents.length} document(s) attached. Read them directly. Cite clause numbers and quote text.\n`);

    for (let i = 0; i < session.documents.length; i++) {
      const doc = session.documents[i];
      const docBudget = Math.min(PER_DOC_BUDGET, remaining);
      if (docBudget <= 0) {
        parts.push(`### Document ${i + 1}: ${doc.name} — [skipped: budget exceeded]`);
        continue;
      }
      const headings = doc.sections.slice(0, 10).map(s => s.heading).join(', ');
      parts.push(`### Document ${i + 1}: ${doc.name}`);
      parts.push(`   ${doc.pageCount} pages · ${doc.wordCount.toLocaleString()} words${headings ? ` · sections: ${headings}` : ''}`);
      parts.push('');
      const text = doc.fullText ?? '';
      if (text.length <= docBudget) {
        parts.push('--- BEGIN ' + doc.name + ' ---');
        parts.push(text);
        parts.push('--- END ' + doc.name + ' ---\n');
        remaining -= text.length;
      } else {
        const head = text.slice(0, Math.floor(docBudget * 0.65));
        const tail = text.slice(-Math.floor(docBudget * 0.30));
        parts.push('--- BEGIN ' + doc.name + ' (truncated) ---');
        parts.push(head);
        parts.push('\n[…middle truncated to fit context…]\n');
        parts.push(tail);
        parts.push('--- END ' + doc.name + ' ---\n');
        remaining -= (head.length + tail.length);
      }
    }
    parts.push('══════════════════════════════════════════════════════════════');
    parts.push('END OF UPLOADED DOCUMENTS');
    parts.push('══════════════════════════════════════════════════════════════\n');
    parts.push('Cite clause numbers and quote verbatim from the text above. Do not paraphrase from memory of standard contract language.\n');
  }

  parts.push(`\nRouter Classification:`);
  parts.push(`- Request Type: ${classification.requestType}`);
  parts.push(`- Complexity: ${classification.complexity}`);
  parts.push(`- Risk Level: ${classification.riskLevel}`);
  parts.push(`- Selected Specialists: ${classification.selectedSpecialists.join(', ')}`);
  if (classification.requiresDebate) parts.push(`- Debate rounds required`);
  if (classification.requiresEthicsFirst) parts.push(`- Ethics-first review required`);
  if (classification.requiresConsistencyCheck) parts.push(`- Consistency check required`);

  parts.push(`\nFollow the ${template.id} workflow. Start by calling \`get_current_step\` to see where you are.`);
  parts.push(`Use \`advance_step\` after completing each step.`);

  parts.push(`\nWorkflow Steps (${template.steps.length}):`);
  template.steps.forEach((step, i) => {
    const def = template.stepDefinitions[step];
    const flags: string[] = [];
    if (def?.requiresGateApproval) flags.push('[HUMAN GATE]');
    if (def?.requiresEvaluatorGate) flags.push('[EVALUATOR GATE]');
    parts.push(`${i + 1}. ${step} — ${def?.description ?? ''} ${flags.join(' ')}`);
  });

  return parts.join('\n').trim();
}
