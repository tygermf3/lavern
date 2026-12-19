/**
 * Final Two-Pass Independent Verification & Deterministic Citation Sweep.
 *
 * Runs AFTER all workflow citations/statutes/filings are pulled and the draft
 * deliverable is assembled, right before final delivery/export (.docx/.pdf):
 *
 *   0. Deterministic CourtListener Citation Sweep ($0, zero LLM):
 *      Extracts every reporter citation in the assembled draft and checks each
 *      against CourtListener `lookupCitation()` to produce objective ground truth.
 *   1. Verification Pass 1 (distinct model family, e.g. `z-ai/glm-5.3:free`):
 *      Audits statutes, court names, case citations (against the sweep), math,
 *      privacy tokens, and formatting defects; outputs a concise correction list.
 *   2. Verification Pass 2 (second independent model, e.g. `nvidia/nemotron-3.5-super-vl:free`):
 *      Cross-checks Pass 1's findings, verifies completeness & canonical URLs,
 *      applies all confirmed fixes cleanly, and outputs the verified deliverable.
 *
 * Degrades gracefully: if any step fails or produces truncated output, the
 * original assembled draft is returned untouched so delivery is never lost.
 */

import { config } from '../config.js';
import { lookupCitation, isConnectorError } from '../connectors/courtlistener.js';
import { localChat, isRemoteOpenAICompat } from '../providers/local.js';
import { stripProcessText } from './document-assembler.js';
import { eventTimestamp } from '../events/event-bus.js';
import { createLogger } from '../utils/logger.js';
import type { SessionState } from '../session/session-state.js';
import type { LegalRequest } from '../types/index.js';

const logger = createLogger('FINAL-VERIFIER');

const REPORTER_CITATION_REGEX =
  /\b\d{1,4}\s+(?:U\.S\.|S\.\s*Ct\.|F\.(?:2d|3d|4th|Supp\.(?:\s*2d|\s*3d)?)|A\.(?:2d|3d)|P\.(?:2d|3d)|N\.E\.(?:2d|3d)|N\.W\.(?:2d|3d)|S\.E\.(?:2d|3d)|S\.W\.(?:2d|3d)|So\.(?:2d|3d)|Ariz\.(?:\s*App\.)?|Md\.(?:\s*App\.)?|Cal\.(?:\s*App\.)?(?:\s*\d+[a-z]*)?|N\.Y\.(?:2d|3d)?|Del\.)\s+\d{1,5}\b/g;

export interface CitationSweepEntry {
  citation: string;
  status: 'verified' | 'not_found' | 'error';
  caseName?: string;
  url?: string;
  error?: string;
}

/** Extract up to `maxCitations` unique U.S. reporter citations from Markdown text. */
export function extractReporterCitations(markdown: string, maxCitations = 15): string[] {
  const matches = markdown.match(REPORTER_CITATION_REGEX) ?? [];
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const raw of matches) {
    const normalized = raw.replace(/\s+/g, ' ').trim();
    if (!seen.has(normalized)) {
      seen.add(normalized);
      unique.push(normalized);
      if (unique.length >= maxCitations) break;
    }
  }
  return unique;
}

/**
 * Deterministically verify every reporter citation in the assembled draft
 * against CourtListener (`lookupCitation`), with bounded concurrency and timeout.
 */
export async function runDeterministicCitationSweep(markdown: string): Promise<CitationSweepEntry[]> {
  const citations = extractReporterCitations(markdown);
  if (citations.length === 0) return [];
  if (!config.courtListener.enabled || !config.courtListener.apiToken) {
    return citations.map((citation) => ({
      citation,
      status: 'error',
      error: 'CourtListener citation lookup disabled or token not configured',
    }));
  }

  const results: CitationSweepEntry[] = [];
  const CONCURRENCY = 3;
  for (let i = 0; i < citations.length; i += CONCURRENCY) {
    const batch = citations.slice(i, i + CONCURRENCY);
    const batchRes = await Promise.all(
      batch.map(async (citation): Promise<CitationSweepEntry> => {
        const res = await lookupCitation(citation, { timeoutMs: 8_000 });
        if (isConnectorError(res)) {
          return { citation, status: 'error', error: res.error };
        }
        if (res.found) {
          return { citation, status: 'verified', caseName: res.caseName, url: res.url };
        }
        return { citation, status: 'not_found' };
      }),
    );
    results.push(...batchRes);
  }
  return results;
}

function formatCitationSweepReport(entries: CitationSweepEntry[]): string {
  if (entries.length === 0) return '(No reporter citations detected in deliverable.)';
  return entries
    .map((e) => {
      if (e.status === 'verified') {
        return `- VERIFIED: "${e.citation}" -> ${e.caseName ?? 'Opinion found'}${e.url ? ` (${e.url})` : ''}`;
      }
      if (e.status === 'not_found') {
        return `- NOT FOUND / UNVERIFIED: "${e.citation}" -> CourtListener returned NO matching opinion (may be fabricated, wrong volume/page, or unpublished).`;
      }
      return `- LOOKUP UNAVAILABLE: "${e.citation}" (${e.error ?? 'error'})`;
    })
    .join('\n');
}

export interface FinalVerificationResult {
  text: string;
  applied: boolean;
  sweepEntries: CitationSweepEntry[];
  pass1Model?: string;
  pass2Model?: string;
  pass1Notes?: string;
}

/**
 * Run the deterministic CourtListener citation sweep + 2-pass independent
 * `:free` verification pipeline on an assembled deliverable.
 */
export async function runTwoPassFinalVerification(
  assembledText: string,
  session: SessionState,
  request?: LegalRequest,
): Promise<FinalVerificationResult> {
  if (!config.local.finalVerifierEnabled || !isRemoteOpenAICompat()) {
    return { text: assembledText, applied: false, sweepEntries: [] };
  }

  const pass1Model = config.local.finalVerifierPass1Model;
  const pass2Model = config.local.finalVerifierPass2Model;
  const signal = session.haltController.signal;

  // ── Step 0: Deterministic CourtListener Citation Sweep ───────────────
  session.events.emitEvent({
    type: 'tool_used',
    tool: 'lookup_citation',
    agent: 'final-verifier',
    timestamp: eventTimestamp(),
  });
  const sweepEntries = await runDeterministicCitationSweep(assembledText);
  const sweepReport = formatCitationSweepReport(sweepEntries);
  const verifiedCount = sweepEntries.filter((e) => e.status === 'verified').length;
  const notFoundCount = sweepEntries.filter((e) => e.status === 'not_found').length;

  logger.info('Deterministic CourtListener citation sweep complete', {
    sessionId: session.id,
    totalCitations: sweepEntries.length,
    verifiedCount,
    notFoundCount,
  });

  // ── Pass 1: Independent Legal Accuracy, Citation & Math Auditor ──────
  let pass1Notes = '';
  try {
    session.events.emitEvent({
      type: 'tool_used',
      tool: 'final_verifier_pass1',
      agent: 'final-verifier',
      timestamp: eventTimestamp(),
    });

    const pass1System = `You are Pass 1 of an independent legal quality-assurance audit (decorrelated second model family).
Your ONLY job is to audit the assembled legal deliverable below and output a concise, concrete list of DEFINITE factual, legal, citation, math, or formatting errors.

Check strictly for:
1. **Case citations vs. CourtListener Ground Truth** (provided below):
   - Flag any citation marked \`NOT FOUND / UNVERIFIED\` that the draft falsely claims is "Verified" (or cites with a wrong volume/page number, e.g., \`570 U.S. 443\` when the real cite is \`570 U.S. 228\`).
   - Confirm intentionally fake citations are explicitly flagged \`UNVERIFIED / FABRICATED\`.
2. **Statutory & regulatory numbers:** Flag wrong titles/sections (e.g., \`10 U.S.C.\` for Securities Act instead of \`15 U.S.C. § 77k\`, wrong state SOL section numbers like \`A.R.S. § 12-504\` instead of \`A.R.S. § 12-548\` for written contracts, or wrong Good Samaritan/tort statutes cited for indemnity).
3. **Court names:** Flag non-existent courts (e.g., "Delaware Court of Appeals" → "Delaware Supreme Court").
4. **Financial / numerical math:** Verify multiples, caps, percentages, and notice periods against the draft's own stated contract figures.
5. **Privacy tokens & formatting:** Flag any corrupted/missing bracketed privacy tokens (e.g., \`[CLIENT_ENTITY]\`, \`[PROPERTY_ADDR_AZ]\`), duplicated sections (e.g., Part I repeated twice), or raw \`<br>\` tags in tables.

Rules:
- Be concise and surgical — bullet points with exact "Find -> Fix" corrections.
- NEVER invent new unverified case citations or URLs.
- If no definite errors exist, reply strictly: NO_ISSUES_FOUND`;

    const requestSnippet = request?.requestText ? request.requestText.slice(0, 3000) : '(none)';
    const pass1User =
      `## DETERMINISTIC COURTLISTENER CITATION SWEEP (GROUND TRUTH)\n${sweepReport}\n\n` +
      `## ORIGINAL REQUEST (EXCERPT)\n${requestSnippet}\n\n` +
      `## ASSEMBLED DELIVERABLE TO AUDIT\n${assembledText}`;

    const p1 = await localChat({
      model: pass1Model,
      messages: [
        { role: 'system', content: pass1System },
        { role: 'user', content: pass1User },
      ],
      temperature: 0.1,
      maxTokens: 32_768,
      signal,
    });

    pass1Notes = (p1.message.content ?? '').trim();
    logger.info('Final verifier Pass 1 complete', {
      sessionId: session.id,
      model: p1.model,
      notesChars: pass1Notes.length,
      noIssues: /^NO_ISSUES_FOUND\b/i.test(pass1Notes),
    });
  } catch (err) {
    logger.warn('Final verifier Pass 1 failed (non-fatal — continuing to Pass 2)', {
      sessionId: session.id,
      model: pass1Model,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // ── Pass 2: Independent Completeness, Fix Application & Polish ───────
  try {
    session.events.emitEvent({
      type: 'tool_used',
      tool: 'final_verifier_pass2',
      agent: 'final-verifier',
      timestamp: eventTimestamp(),
    });

    const pass2System = `You are Pass 2 of an independent final legal verification pipeline (third distinct model pass).
You have been given:
1. The assembled legal deliverable draft
2. The deterministic CourtListener citation sweep (ground truth)
3. Pass 1's independent audit findings

Your job:
- Cross-check Pass 1's findings for accuracy and apply every confirmed fix surgically in place.
- Fix any remaining wrong statute citations, non-existent court names, wrong reporter numbers, or math errors.
- Remove any accidental duplicate Part I / Part II restart if present, while preserving ALL unique substantive analysis, redlines, debate resolutions, and the consolidated **Authorities & Sources** table.
- Preserve EVERY verified canonical \`https://...\` URL, every \`UNVERIFIED / FABRICATED\` warning, and every bracketed privacy token (e.g., \`[CLIENT_ENTITY]\`, \`[PROPERTY_ADDR_AZ]\`) verbatim.
- Wrap snake_case tool/identifier names in backticks so DOCX/PDF export never strips underscores; never use raw \`<br>\` in tables.
- NEVER invent new case citations or URLs not supported by the draft or CourtListener ground truth.
- Output ONLY the complete, verified Markdown deliverable starting with \`#\` — ZERO preamble, ZERO commentary, ZERO audit chatter.`;

    const pass2User =
      `## DETERMINISTIC COURTLISTENER CITATION SWEEP (GROUND TRUTH)\n${sweepReport}\n\n` +
      `## PASS 1 INDEPENDENT AUDIT FINDINGS (${pass1Model})\n${pass1Notes || '(Pass 1 unavailable — perform full independent audit and polish directly.)'}\n\n` +
      `## ASSEMBLED DELIVERABLE TO VERIFY & FINALIZE\n${assembledText}`;

    const p2 = await localChat({
      model: pass2Model,
      messages: [
        { role: 'system', content: pass2System },
        { role: 'user', content: pass2User },
      ],
      temperature: 0.1,
      maxTokens: 49_152,
      signal,
    });

    const polished = stripProcessText((p2.message.content ?? '').trim());
    // Safety guard: accept Pass 2 only if it looks like a complete Markdown document
    // and did not accidentally summarize/truncate away >40% of the deliverable.
    const minAcceptableLen = Math.floor(assembledText.length * 0.55);
    if (polished.startsWith('#') && polished.length >= minAcceptableLen) {
      logger.info('Final verifier Pass 2 applied verified corrections', {
        sessionId: session.id,
        model: p2.model,
        originalChars: assembledText.length,
        verifiedChars: polished.length,
      });
      return {
        text: polished,
        applied: true,
        sweepEntries,
        pass1Model,
        pass2Model,
        pass1Notes,
      };
    }

    logger.warn('Final verifier Pass 2 output rejected by length/structure guard — keeping original draft', {
      sessionId: session.id,
      originalChars: assembledText.length,
      polishedChars: polished.length,
      startsWithHeading: polished.startsWith('#'),
    });
  } catch (err) {
    logger.warn('Final verifier Pass 2 failed (non-fatal — keeping original draft)', {
      sessionId: session.id,
      model: pass2Model,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return {
    text: assembledText,
    applied: false,
    sweepEntries,
    pass1Model,
    pass2Model,
    pass1Notes,
  };
}
