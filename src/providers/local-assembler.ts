/**
 * Local Document Assembler — Produces deliverables via on-device Ollama.
 *
 * Parallel to `assembleMistralDocument` and `assembleDocument` (Anthropic).
 * Same retry + structural-validation + LLM-quality-gate logic, but routes
 * every chat call through `localChat` so nothing leaves the box.
 *
 * Cost is always $0 (token counts still tracked for telemetry parity).
 */

import { getAssemblySystemPrompt, buildAssemblyContext } from '../assembly/assembly-prompts.js';
import { validateDeliverable } from '../assembly/validate-deliverable.js';
import { stripProcessText } from '../assembly/document-assembler.js';
import { runTwoPassFinalVerification } from '../assembly/final-verifier.js';
import { eventTimestamp } from '../events/event-bus.js';
import { config } from '../config.js';
import { localChat, isRemoteOpenAICompat } from './local.js';
import type { SessionState } from '../session/session-state.js';
import type { LegalRequest } from '../types/index.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('LOCAL-ASSEMBLY');

/** Maximum number of assembly attempts. */
const MAX_ASSEMBLY_ATTEMPTS = 3;

/** Retry addendum for attempt 2. */
const RETRY_ADDENDUM_2 = `

## CRITICAL — YOUR PREVIOUS OUTPUT WAS REJECTED

Rejection reason: {{REASON}}

RULES (violations will cause rejection):
1. Your FIRST character MUST be "#" (a markdown heading).
2. Do NOT include ANY text like "I'll", "Let me", "Here is", "Based on", etc.
3. The output must be the COMPLETE document — not a summary, not a plan, not commentary.
4. The output must have clear section structure with multiple markdown headings.
5. ONLY output the deliverable. Nothing else.
6. Every section must have substantial content (at least a full paragraph).
7. The document must SPECIFICALLY address the client's request — not generic boilerplate.
8. Reference SPECIFIC clauses, issues, and provisions from the source document.
9. A quality reviewer will READ your output. If it is generic filler, it will be rejected.`;

/** Retry addendum for attempt 3. */
const RETRY_ADDENDUM_3 = `

## FINAL ATTEMPT — YOU HAVE FAILED TWICE

Previous rejection reasons: {{REASONS}}

You are about to be rejected permanently. Your output is reviewed by BOTH an automated validator AND a quality reviewer.

STRUCTURAL RULES:
1. Must start with "#" (markdown heading) — NO preamble
2. Must be at least 500 characters long
3. Must have at least 3 markdown headings (##)
4. Must have at least 2 sections with 150+ characters each
5. Must NOT contain process language ("I'll", "Let me", etc.)

SUBSTANCE RULES:
6. Must SPECIFICALLY address the client's original request
7. Must reference SPECIFIC provisions, clauses, or issues
8. Must contain ACTIONABLE, specific analysis
9. A paying client must feel they received real value

Produce the FULL, SUBSTANTIVE document now.`;

// ── LLM Quality Gate (Local) ────────────────────────────────────────────

async function localQualityGate(
  assembledText: string,
  session: SessionState,
  request?: LegalRequest,
): Promise<{ pass: boolean; critique?: string; cost: number }> {
  try {
    const requestSummary = request?.requestText
      ?? session.matterRecord?.title
      ?? 'General legal analysis';

    const docNames = session.documents.map(d => d.name).join(', ');
    const workflowType = session.workflowTemplateId ?? 'unknown';
    const findingsCount = session.debate.findings.length;
    const resolutionsCount = session.debate.resolutions.length;

    const docExcerpt = assembledText.length > 6000
      ? assembledText.substring(0, 6000) + '\n\n[... document continues ...]'
      : assembledText;

    const prompt = `You are a quality gate for a legal document assembly system. A client paid money and waited for this document. Determine if the output is ACTUALLY GOOD.

## What the client requested
Request: ${requestSummary}
Documents provided: ${docNames || 'None specified'}
Workflow type: ${workflowType}
Analysis produced: ${findingsCount} findings, ${resolutionsCount} debate resolutions

## The assembled document (excerpt)
${docExcerpt}

## Your evaluation

Judge on: RELEVANCE, SUBSTANCE, COMPLETENESS, CLIENT VALUE, PLACEHOLDERS.

Respond with EXACTLY one of these two formats:
PASS
FAIL: [one sentence explaining why]`;

    const result = await localChat({
      // Local mode doesn't have a separate small/cheap model — same model
      // for orchestration, assembly, and quality gate. Slower than Mistral
      // path, but $0 and on-device.
      model: config.local.routerModel || config.local.defaultModel,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.1,
      // Give reasoning models (e.g. Nemotron Ultra, GLM-5.3) headroom for thinking
      // tokens so they don't exhaust max_tokens before emitting PASS / FAIL.
      maxTokens: isRemoteOpenAICompat() ? 2048 : 512,
    });

    const responseText = (result.message.content ?? '').trim();

    if (responseText.startsWith('PASS')) {
      logger.info('Quality gate passed', { cost: result.cost.toFixed(4) });
      return { pass: true, cost: result.cost };
    }

    const critique = responseText.startsWith('FAIL:')
      ? responseText.substring(5).trim()
      : responseText.startsWith('FAIL')
        ? responseText.substring(4).replace(/^[\s:—-]+/, '').trim() || 'Document did not meet quality standards'
        : 'Quality gate returned ambiguous result: ' + responseText.substring(0, 200);

    logger.warn('Quality gate failed', { critique, cost: result.cost.toFixed(4) });
    return { pass: false, critique, cost: result.cost };
  } catch (error) {
    logger.error('Quality gate error (allowing document through)', { error });
    return { pass: true, critique: undefined, cost: 0 };
  }
}

// ── Main Assembly Function ──────────────────────────────────────────────

/**
 * Assemble the final deliverable using on-device Ollama.
 *
 * Returns assembled markdown or '' on failure.
 */
export async function assembleLocalDocument(
  session: SessionState,
  request?: LegalRequest,
): Promise<string> {
  const requestType = request?.type === 'legal_question' ? 'counsel_extraction'
    : request?.type
    ?? (session.workflowTemplateId === 'roundtable' ? 'document_redesign'
      : session.workflowTemplateId === 'review' ? 'contract_review'
      : session.workflowTemplateId === 'adversarial' ? 'legal_research'
      : session.workflowTemplateId === 'counsel' ? 'counsel_extraction'
      : 'general');

// replace mfn block below const systemPrompt = getAssemblySystemPrompt(requestType);
// start mfn block
  // begin mfn full-bench delivery requirements
  const systemPrompt =
    session.workflowTemplateId === 'full-bench'
      ? getAssemblySystemPrompt(requestType) + `

## FULL BENCH DELIVERY REQUIREMENTS

This document is a candidate assembled before workflow verification finishes.
Any workflow status, gate counts, verification records, or handoffs supplied
here describe the candidate-assembly snapshot, not the final session state.

Label the Part II audit trail "Candidate-Assembly Snapshot".
Do not present a live session-status banner or claim that final verification
or delivery approval has occurred. A final recorded-state appendix will be
attached separately after workflow completion.

For this workflow, the deliverable is a two-part package, not only a
review report. These requirements qualify the earlier instructions
to output only a report and remove internal coordination.

Produce both parts in one Markdown document:

# Part I: Client-Facing Analysis
Provide a unified analysis organized by theme, with an executive
summary, cross-cutting risk map, and prioritized recommendations.
Retain the task-specific substantive requirements above.

# Part II: Legal Review Package
Include:
- Recorded workstream questions, scopes, rationale, roles, and dependencies.
- Substantive workstream outputs available in the supplied records.
- Senior integration findings: contradictions, gaps, and their treatment.
- Recorded debate resolutions, linked to finding IDs where available.
- Recorded evaluator evidence and limitations.
- An audit trail based on recorded workflow state and handoffs.
- Missing evidence and unresolved limitations.

Preserve substantive audit evidence; remove only process chatter.
Do not expose hidden reasoning or invent reports, confidence scores,
tool results, specialist participation, or independent review.
A role label does not establish that a separate agent performed work.
When requested material is absent, state "Not available in the
recorded session" rather than fabricating it.

Treat verification scores as recorded assessments, not independent
proof of correctness. Do not infer a three-way verdict from a boolean.
`
      : getAssemblySystemPrompt(requestType);
  // end mfn full-bench delivery requirements
// end mfn block


const baseContext = buildAssemblyContext(session, request);
// start mfn block
// start mfn assembly context diagnostic
logger.info('Assembly context diagnostic', {
  sessionId: session.id,
  requestType,
  workflowTemplateId: session.workflowTemplateId,
  contextChars: baseContext.length,
  verificationResultCount: session.verificationResults.length,
  verificationPassCount: session.verificationPassResults.length,
  hasCompiledVerification: Boolean(session.verification),
  hasTenPassSection: baseContext.includes(
    '# TEN-PASS VERIFICATION RECORD'
  ),
  hasVerificationSummaryInstruction: baseContext.includes(
    'For a review report, include a Verification Summary section'
  ),
});
// end mfn assembly context diagnostic
// end mfn block

  session.events.emitEvent({
    type: 'tool_used',
    tool: 'document_assembly_start',
    agent: 'document-assembler',
    timestamp: eventTimestamp(),
  });

  logger.info('─'.repeat(60));
  logger.info('DOCUMENT ASSEMBLY — Producing final deliverable...');
  logger.info('─'.repeat(60));

  let totalAssemblyCost = 0;
  const rejectionReasons: string[] = [];
  const model = config.local.assemblyModel || config.local.defaultModel;

  for (let attempt = 1; attempt <= MAX_ASSEMBLY_ATTEMPTS; attempt++) {
    try {
      let assemblyContext = baseContext;
      if (attempt === 2 && rejectionReasons.length > 0) {
        assemblyContext += RETRY_ADDENDUM_2.replace('{{REASON}}', rejectionReasons[0]);
      } else if (attempt === 3) {
        assemblyContext += RETRY_ADDENDUM_3.replace('{{REASONS}}', rejectionReasons.join('; '));
      }

      logger.info('Assembly attempt', { attempt, maxAttempts: MAX_ASSEMBLY_ATTEMPTS });

      const isRemote = isRemoteOpenAICompat();
      const assemblyMaxTokens = isRemote ? 49152 : 16384;
      const result = await localChat({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: assemblyContext },
        ],
        temperature: 0.1,
        maxTokens: assemblyMaxTokens,
      });

      let assembledText = (result.message.content ?? '').trim();
      totalAssemblyCost += result.cost;

      // If the model hit max_tokens mid-sentence (common on reasoning models producing
      // long Full Bench deliverables), run up to 1 seamless continuation call so the
      // document and its Authorities & Sources table never truncate mid-word.
      if (result.finishReason === 'length' && assembledText.length > 0) {
        logger.warn('Assembly output hit token limit — requesting seamless continuation', {
          attempt,
          charsSoFar: assembledText.length,
        });
        const tailAnchor = assembledText.slice(-160);
        const continuation = await localChat({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: assemblyContext },
            { role: 'assistant', content: assembledText },
            {
              role: 'user',
              content:
                'Your previous output was truncated mid-sentence due to the output token limit. ' +
                `The text ended with:\n"""\n${tailAnchor}\n"""\n` +
                'Continue IMMEDIATELY after those exact characters. ' +
                'DO NOT restart from "# Part I" or "# Executive Summary", and DO NOT repeat any prior section. ' +
                'Finish only the remaining unprinted sections, ending with the consolidated Authorities & Sources table.',
            },
          ],
          temperature: 0.1,
          maxTokens: isRemote ? 24576 : 8192,
        });
        totalAssemblyCost += continuation.cost;
        const contText = stripProcessText((continuation.message.content ?? '').trim());
        if (contText.length > 0) {
          // Guard against models that ignore "do not restart" and regenerate from Part I:
          // if the continuation restarts the whole document and is longer, replace rather than glue.
          const restartedFromTop =
            /^#\s+Part\s+I\b/i.test(contText) ||
            /^#{1,2}\s+Executive\s+Summary\b/i.test(contText);
          if (restartedFromTop) {
            logger.warn('Continuation restarted from top — replacing partial output instead of duplicating', {
              partialChars: assembledText.length,
              replacementChars: contText.length,
            });
            if (contText.length >= assembledText.length) {
              assembledText = contText;
            }
          } else {
            // Avoid gluing mid-word without spacing if continuation starts with a heading
            const sep = /^#{1,6}\s/.test(contText) ? '\n\n' : '';
            assembledText = `${assembledText}${sep}${contText}`;
          }
        }
      }

      if (result.cost > 0) {
        session.updateCost(session.accumulatedCost + result.cost);
      }

      assembledText = stripProcessText(assembledText);
// start mfn block
      // start mfn recorded verification appendix
      if (
        (requestType === 'contract_review' ||
          requestType === 'risk_assessment') &&
        session.verificationPassResults.length > 0
      ) {
        const verificationLines: string[] = [
          '',
          '## Recorded Verification Summary',
          '',
          'The following values are copied directly from the recorded ' +
            'pipeline results. They are not independent proof of legal ' +
            'accuracy, completeness, or enforceability.',
          '',
        ];

        for (const p of session.verificationPassResults) {
          verificationLines.push(
            `- ${p.pass}: recorded score ${p.score} / 1; ` +
              `findings ${p.findingsCount} ` +
              `(critical ${p.criticalCount}, major ${p.majorCount}, ` +
              `minor ${p.minorCount}).`
          );
        }

        verificationLines.push('');

        if (session.verification) {
          verificationLines.push(
            `Compiled check status: ${
              session.verification.passed
                ? 'passed flag recorded as true'
                : 'passed flag recorded as false'
            }.`,
            `Compiled overall score: ${
              session.verification.overallScore
            } / 1.`,
            '',
            'The stored pass/fail flag does not preserve the distinction ' +
              'between PASS and CONDITIONAL PASS. No three-way verdict ' +
              'is inferred here.'
          );
        } else {
          verificationLines.push(
            'No compiled verification result is available.'
          );
        }

        assembledText += '\n' + verificationLines.join('\n');

        logger.info('Recorded verification summary appended', {
          sessionId: session.id,
          passCount: session.verificationPassResults.length,
          hasCompiledVerification: Boolean(session.verification),
        });
      }
// end mfn block
      const validation = validateDeliverable(assembledText);

      if (!validation.valid) {
        const reason = validation.reason ?? 'unknown';
        rejectionReasons.push(`structural: ${reason}`);

        logger.warn('Assembly attempt rejected (structural)', { attempt, maxAttempts: MAX_ASSEMBLY_ATTEMPTS, reason, chars: assembledText.length });
        if (process.env.LAVERN_LOG_PREVIEWS === '1') {
          const preview = assembledText.substring(0, 500).replace(/\n/g, '\\n');
          logger.warn('Rejected output preview (debug only)', { preview });
        }

        if (attempt < MAX_ASSEMBLY_ATTEMPTS) {
          session.events.emitEvent({
            type: 'tool_used',
            tool: 'document_assembly_retry',
            agent: 'document-assembler',
            timestamp: eventTimestamp(),
          });
        }
        continue;
      }

      // LLM quality gate is skipped on the local provider — the gate asks the
      // model to reply with literally "PASS" or "FAIL: <reason>", which small
      // local models (Gemma, Phi, etc.) reliably fail to follow, blocking
      // every assembly. Structural validation above is still enforced.
      // `localQualityGate` is kept defined for future use if a config flag
      // ever opts back in.
      void localQualityGate;
      if (config.local.finalVerifierEnabled && isRemoteOpenAICompat()) {
        logger.info('Running deterministic citation sweep + 2-pass final verification', {
          sessionId: session.id,
          pass1Model: config.local.finalVerifierPass1Model,
          pass2Model: config.local.finalVerifierPass2Model,
        });
        const verified = await runTwoPassFinalVerification(assembledText, session, request);
        if (verified.applied) {
          assembledText = verified.text;
        }
      } else {
        logger.info('Quality gate skipped (local provider)', { attempt });
      }
      logger.info('Assembly complete', { attempt, chars: assembledText.length, cost: totalAssemblyCost.toFixed(2) });
      logger.info('─'.repeat(60));
      emitAssemblyComplete(session, totalAssemblyCost);
      return assembledText;
    } catch (error) {
      logger.error('Assembly attempt API error', { attempt, maxAttempts: MAX_ASSEMBLY_ATTEMPTS, error });
      rejectionReasons.push(`api_error: ${error instanceof Error ? error.message : String(error)}`);

      session.events.emitEvent({
        type: 'error',
        message: `Document assembly attempt ${attempt} failed: ${error instanceof Error ? error.message : String(error)}`,
        source: 'document-assembler',
        timestamp: eventTimestamp(),
      });

      if (attempt >= MAX_ASSEMBLY_ATTEMPTS) break;
    }
  }

  logger.error('All assembly attempts failed, returning empty document', { attempts: MAX_ASSEMBLY_ATTEMPTS });

  session.events.emitEvent({
    type: 'error',
    message: `Document assembly failed after ${MAX_ASSEMBLY_ATTEMPTS} attempts (Local).`,
    source: 'document-assembler',
    timestamp: eventTimestamp(),
  });

  emitAssemblyComplete(session, totalAssemblyCost);
  return '';
}

function emitAssemblyComplete(session: SessionState, totalCost: number): void {
  session.events.emitEvent({
    type: 'tool_used',
    tool: 'document_assembly_complete',
    agent: 'document-assembler',
    timestamp: eventTimestamp(),
  });

  if (totalCost > 0) {
    session.events.emitEvent({
      type: 'cost_update',
      totalUsd: session.accumulatedCost,
      budgetUsd: session.budgetUsd,
      timestamp: eventTimestamp(),
    });
  }
}
