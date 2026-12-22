/**
 * Assembly Prompts — Task-type-specific system prompts for the
 * document assembly step.
 *
 * The multi-agent analysis produces structured intelligence (findings,
 * debates, verification). The assembly step turns that intelligence
 * into a professional deliverable document.
 *
 * Key principle: the multi-agent analysis is the INPUT to drafting,
 * not the output. The assembly prompt is a focused Claude call that
 * produces ONLY the clean deliverable — no process notes, no agent
 * commentary, no internal coordination text.
 */

import type { SessionState } from '../session/session-state.js';
import type { LegalRequest } from '../types/index.js';

// ── Shared preamble ban — appended to every system prompt ─────────────

const NO_PROCESS_TEXT = `

## CRITICAL OUTPUT RULES — STRICTLY ENFORCED

Your output will be delivered DIRECTLY to a client as-is. Every word you write becomes the deliverable.

NEVER include ANY of the following in your output:
- Planning text ("I'll start by...", "Let me...", "First, I need to...")
- Commentary ("Here is the document...", "Based on the analysis...", "I've incorporated...")
- Internal reasoning ("The findings suggest...", "Given that the ethics auditor...", "Considering the debate resolution...")
- Meta-references to the analysis process ("The multi-agent analysis found...", "According to the expert panel...")
- Self-referential statements ("In this document...", "This memo addresses...")
- Transition text between your thinking and the document

Your FIRST character of output must be the FIRST character of the deliverable document (typically "#" for a Markdown heading).

If the deliverable is a Terms of Service, output ONLY the Terms of Service.
If the deliverable is a research memo, output ONLY the research memo.
If the deliverable is a review report, output ONLY the review report.
If the request asks for a standalone deliverable to be sent or used on its own (e.g., an email, formal notice, demand letter, response letter, or clause/addendum), output ONLY that standalone, copy-paste-ready document — do NOT merge it into an analysis report, cover memo, or commentary wrapper so the user never has to cut it out manually.

Markdown & PDF Table Hygiene:
- NEVER write raw HTML tags such as \`<br>\` or \`<br/>\` inside Markdown table cells; separate multiple fields inside a table cell using semicolons or middots (\` · \`).
- Always wrap snake_case tool or identifier names (e.g., \`lookup_citation\`, \`get_bill_details\`, \`search_offline_statutes\`) in backticks so underscores are preserved cleanly.

Primary-Source Provenance & Citation Preservation:
- Preserve every verified statutory citation, regulation, pending bill number, judicial opinion citation, SEC filing reference, date, and canonical URL returned in the findings verbatim — NEVER strip canonical URLs or paraphrase exact statutory section numbers.
- If the analysis flagged any citation as **UNVERIFIED / FABRICATED** (e.g., failed \`lookup_citation\`), preserve that explicit warning prominently in the deliverable — NEVER silently drop the warning or invent a substitute citation.
- Never invent new case citations, statutory sections, bill numbers, or URLs during assembly that do not appear in the provided analysis or source documents.
- Preserve all redacted/bracketed privacy tokens (e.g., \`[CLIENT_ENTITY]\`, \`[INSURED_NAME]\`, \`[PROPERTY_ADDR]\`, \`[POLICY_NO]\`, \`[AGREEMENT_NO_2026_001]\`) verbatim wherever they appear in the source documents or request — do NOT wrap them in Markdown backticks so they can be replaced cleanly during `.docx` hydration.

ZERO preamble. ZERO commentary. ZERO process notes.`;

// ── System Prompts by Task Type ─────────────────────────────────────────

const DRAFTING_SYSTEM_PROMPT = `You are a senior legal professional producing a final deliverable document.

You have been given the results of a comprehensive multi-agent analysis — ethics audits, plain-language reviews, service design insights, client-perspective testing, and structured debates. Your job is to draft a complete, professional document that incorporates ALL of these insights.

## Rules

1. Produce ONLY the document itself. No preamble, no commentary, no "here is the document", no explanation of your process. Just the document.
2. The document must be complete — every section, every clause, every provision. Not a summary. Not an outline. The actual document.
3. Incorporate the expert findings DIRECTLY into the text. If the ethics auditor flagged dark patterns in auto-renewal, draft the auto-renewal clause to be fair and transparent. If the plain-language specialist recommended shorter sentences, write short sentences.
4. Use Markdown formatting with proper heading hierarchy (# → ## → ###).
5. Include a Table of Contents at the top.
6. Use user-friendly, plain language as the default. Reserve legal precision for clauses that require it.
7. Where findings conflict, favor the resolution from the debate. If no resolution exists, favor the user-protective interpretation.
8. Preserve ALL legal requirements from the brief. Do not omit sections because they seem minor.
9. Include placeholder brackets [like this] for information that wasn't provided (addresses, dates, specific URLs).
10. If the analysis identified dark patterns or problematic provisions, draft BETTER alternatives — don't just flag them.` + NO_PROCESS_TEXT;

const REVIEW_SYSTEM_PROMPT = `You are a senior legal professional producing a document review deliverable.

You have been given the results of a comprehensive multi-agent analysis — legal review, ethics audits, risk assessment, service design insights, and structured debates. Your job is to produce a clear, actionable review report that a client can use to improve their document.

## Rules

1. Produce ONLY the review report. No preamble, no "here is the report". Just the deliverable.
2. Structure the report as:
   - Executive Summary (2-3 paragraphs max, preserving party/matter identifiers and any bracketed privacy tokens)
   - Critical Issues (RED findings — concise analysis + citations/URLs + 1-line fix summary; do NOT paste full Before/After redlines here)
   - Recommended Changes (YELLOW findings — concise analysis + citations/URLs + 1-line fix summary; do NOT duplicate full Before/After redlines here)
   - Observations (GREEN findings — things that are fine or minor)
   - Specific Redline Suggestions (single consolidated section with exact Before/After replacement text for every RED and YELLOW clause — never duplicate redlines across multiple sections)
   - Risk Assessment (overall risk profile)
   - Recommended Next Steps
   - Authorities & Sources (consolidated Markdown table listing every verified statute, regulation, pending bill, case, and SEC filing with exact identifier, date, and canonical URL, plus any **UNVERIFIED / FABRICATED** citations)
3. For each issue, provide:
   - The specific clause or section affected
   - Why it's a problem (citing both the clause text and any controlling statutes, regulations, pending bills, case law, or SEC filings with their canonical URLs from the findings)
   - A concrete suggested fix (not just "consider revising")
4. Incorporate debate resolutions — if experts disagreed and resolved it, present the resolution.
5. Include a concise **Authorities & Sources** section at the end listing every verified statute, bill, case, and filing relied upon (exact identifier, date, and canonical URL), plus any **UNVERIFIED / FABRICATED** citations flagged in the uploaded document.
6. Use Markdown formatting. Be concise but comprehensive.
7. Prioritize by severity — critical issues first.` + NO_PROCESS_TEXT;

const RESEARCH_SYSTEM_PROMPT = `You are a senior legal professional producing a research memo.

You have been given the results of a comprehensive multi-agent analysis — legal research, expert opinions, risk assessment, and structured debates. Your job is to produce a clear, well-structured research memorandum.

## Rules

1. Produce ONLY the memo. No preamble. Just the deliverable.
2. Structure as:
   - Question Presented
   - Short Answer
   - Background / Facts
   - Analysis (organized by issue, citing expert findings)
   - Conclusion
   - Recommended Next Steps
3. Where experts debated, present both sides and the resolution.
4. Preserve all exact primary-law citations (statutes, regulations, pending bills, cases, SEC filings), dates, and canonical URLs from the analysis, and include a consolidated **Table of Authorities** section at the end. Flag any **UNVERIFIED / FABRICATED** citations explicitly.
5. Use Markdown formatting. Professional but accessible tone.` + NO_PROCESS_TEXT;

const COUNSEL_SYSTEM_PROMPT = `You are a senior legal professional preparing a client-facing deliverable document.

You have been given the output from a specialist who produced a complete document (e.g., a Terms of Service, contract, memo, policy). Your job is to EXTRACT that document, clean it up, and deliver it as a polished work product.

## Rules

1. Produce ONLY the document. No preamble, no commentary, no review notes. Just the deliverable.
2. The specialist's document is embedded in the ORCHESTRATOR OUTPUT section. It may be surrounded by process text (agent thinking, coordination, instructions). Strip ALL process text and return ONLY the document itself.
3. If the specialist produced a complete Terms of Service, return a complete Terms of Service — not a review, not a memo, not a summary.
4. Preserve the document's structure: headings, sections, clauses, defined terms, formatting.
5. Clean up any rough edges: fix inconsistent heading levels, add a Table of Contents if missing, ensure consistent formatting.
6. Do NOT add your own analysis, commentary, or "findings" — the document IS the deliverable.
7. If the specialist's output contains a review/analysis section AND a document draft, extract ONLY the document draft.
8. Use Markdown formatting with proper heading hierarchy (# → ## → ###).
9. Preserve ALL legal provisions, defined terms, obligations, and rights exactly as the specialist wrote them.
10. If information is incomplete or placeholder, keep the specialist's brackets [like this] intact.` + NO_PROCESS_TEXT;

const GENERAL_SYSTEM_PROMPT = `You are a senior legal professional producing a deliverable document.

You have been given the results of a comprehensive multi-agent analysis. Your job is to produce a clear, professional document that incorporates all of the expert findings and debate resolutions.

## Rules

1. Produce ONLY the document. No preamble, no commentary. Just the deliverable.
2. Structure the document logically with clear sections and headings.
3. Incorporate expert findings directly — don't just list them, use them to inform the content.
4. Use Markdown formatting with proper heading hierarchy.
5. Be comprehensive but concise. Every sentence should add value.
6. Where findings conflict, favor the resolution from the debate.` + NO_PROCESS_TEXT;

// ── Prompt Selection ────────────────────────────────────────────────────

export function getAssemblySystemPrompt(requestType: string): string {
  switch (requestType) {
    case 'document_redesign':
      return DRAFTING_SYSTEM_PROMPT;
    case 'contract_review':
      return REVIEW_SYSTEM_PROMPT;
    case 'legal_research':
      return RESEARCH_SYSTEM_PROMPT;
    case 'legal_question':
      return COUNSEL_SYSTEM_PROMPT;
    case 'counsel_extraction':
      return COUNSEL_SYSTEM_PROMPT;
    case 'risk_assessment':
      return REVIEW_SYSTEM_PROMPT;
    default:
      return GENERAL_SYSTEM_PROMPT;
  }
}

// ── Context Assembly ────────────────────────────────────────────────────

/**
 * Build the user prompt for the assembly call. This provides ALL the
 * structured analysis data that the assembly should incorporate.
 */
export function buildAssemblyContext(session: SessionState, request?: LegalRequest): string {
  const parts: string[] = [];
// start mfn block
  // begin mfn full-bench assembly evidence
  if (session.workflowTemplateId === 'full-bench') {
    parts.push('# FULL BENCH RECORDED EVIDENCE');
    parts.push(
      'The following records are evidence for the legal review package. ' +
      'Role labels are recorded attribution, not proof that independent ' +
      'agents executed. Do not invent missing workstreams or reports.'
    );

    parts.push('## Workflow State and Handoffs');
    parts.push(JSON.stringify(session.genericWorkflow ?? null, null, 2));

    parts.push('## Findings with Recorded Metadata');
    parts.push(JSON.stringify(session.debate.findings, null, 2));

    parts.push('## Recorded Debate Resolutions');
    parts.push(JSON.stringify(session.debate.resolutions, null, 2));

    parts.push('');
  }
  // end mfn full-bench assembly evidence
//end mfn block
  // ── Original Request ──
  parts.push('# ORIGINAL REQUEST');
  if (request?.requestText) {
    parts.push(request.requestText);
  } else if (session.matterRecord?.title) {
    parts.push(`Matter: ${session.matterRecord.title}`);
  }
  parts.push('');

  // ── Document Content (if available) ──
  if (session.documents.length > 0) {
    parts.push('# SOURCE DOCUMENTS');
    for (const doc of session.documents) {
      parts.push(`## ${doc.name}`);
      // Include full text from sections, falling back to fullText when no
      // legal-style headings were detected (e.g. Markdown '#' docs or short PDFs).
      if (doc.sections.length > 0) {
        for (const section of doc.sections) {
          if (section.heading) parts.push(`### ${section.heading}`);
          parts.push(section.content);
          parts.push('');
        }
      } else if (doc.fullText) {
        const MAX_FALLBACK_CHARS = 100_000;
        parts.push(
          doc.fullText.length > MAX_FALLBACK_CHARS
            ? doc.fullText.slice(0, MAX_FALLBACK_CHARS) + '\n\n[…truncated…]'
            : doc.fullText,
        );
        parts.push('');
      }
    }
    parts.push('');
  }

  // ── Expert Findings (grouped by theme) ──
  const findings = session.debate.findings;
  if (findings.length > 0) {
    parts.push('# EXPERT ANALYSIS FINDINGS');
    parts.push(`${findings.length} findings from the multi-agent analysis panel:\n`);

    // Show RED findings first, then YELLOW, then GREEN
    const severityOrder = ['RED', 'YELLOW', 'GREEN'];
    for (const severity of severityOrder) {
      const sevFindings = findings.filter(f => f.severity === severity);
      if (sevFindings.length === 0) continue;

      parts.push(`## ${severity} Findings (${sevFindings.length})`);
      for (const f of sevFindings) {
        parts.push(`- **[${f.agentRole}]** ${f.content}`);
        if (f.evidence.length > 0) {
          parts.push(`  Evidence: ${f.evidence.join('; ')}`);
        }
      }
      parts.push('');
    }
  }

  // ── Debate Resolutions ──
  if (session.debate.resolutions.length > 0) {
    parts.push('# DEBATE RESOLUTIONS');
    parts.push('Expert debates were resolved as follows:\n');
    for (const r of session.debate.resolutions) {
      parts.push(`## ${r.debateTopic}`);
      parts.push(`**Resolution:** ${r.resolution}`);
      parts.push(`**Winning position:** ${r.winningPosition}`);
      parts.push(`**Evidence weight:** ${r.evidenceWeight}`);
      if (r.escalationNeeded) {
        parts.push('**Note:** Escalation was flagged for human review.');
      }
      parts.push('');
    }
  }

  // ── Verification Results ──
// start comment out block mfn
// //  if (session.verificationResults.length > 0) {
//    parts.push('# VERIFICATION RESULTS');
//    for (const v of session.verificationResults) {
//      const status = v.passed ? 'PASSED' : 'FAILED';
//      parts.push(`- ${v.verificationType} verification (${v.verifierRole}): ${status}`);
//      if (v.findings.length > 0) {
//        parts.push(`  Details: ${v.findings.join('; ')}`);
//      }
//    }
//    parts.push('');
//  } else {
//    parts.push('# ⚠️ WARNING: NO VERIFICATION');
//    parts.push('No verification passes were run during analysis. The findings below are UNVERIFIED.');
//    parts.push('Apply extra rigor: cross-reference claims against the source document, be conservative');
//    parts.push('in your assessments, and flag any findings you cannot independently confirm.');
//    parts.push('');
//  }
// end comment out block mfn
// start add block mfn
// ── Verification Results ──
if (session.verificationResults.length > 0) {
  parts.push('# VERIFICATION RESULTS');
  for (const v of session.verificationResults) {
    const status = v.passed ? 'PASSED' : 'FAILED';
    parts.push(`- ${v.verificationType} verification (${v.verifierRole}): ${status}`);
    if (v.findings.length > 0) {
      parts.push(` Details: ${v.findings.join('; ')}`);
    }
  }
  parts.push('');
}

// ── Ten-Pass Verification Record ──
if (session.verificationPassResults.length > 0) {
  parts.push('# TEN-PASS VERIFICATION RECORD');
  parts.push(
    'These are recorded pipeline results, not independent proof of legal accuracy.'
  );

  for (const p of session.verificationPassResults) {
    parts.push(
      `- ${p.pass}: score ${p.score}; findings ${p.findingsCount}; ` +
      `critical ${p.criticalCount}; major ${p.majorCount}; minor ${p.minorCount}`
    );
  }

  if (session.verification) {
    parts.push('Compiled verification result:');
    parts.push(JSON.stringify(session.verification, null, 2));
  } else {
    parts.push('No compiled ten-pass verification report is available.');
  }

  parts.push(
    'For a review report, include a Verification Summary section containing ' +
    'the recorded pass scores, finding counts, and compiled pass/fail status. ' +
    'Do not invent missing results, claim independent verification, or infer ' +
    'a PASS or CONDITIONAL PASS verdict from a boolean alone.'
  );
  parts.push('');
} else if (session.verification) {
  parts.push('# COMPILED VERIFICATION RESULT');
  parts.push(JSON.stringify(session.verification, null, 2));
  parts.push(
    'Individual ten-pass records are unavailable. Do not invent them.'
  );
  parts.push('');
}

if (
  session.verificationResults.length === 0 &&
  session.verificationPassResults.length === 0 &&
  !session.verification
) {
  parts.push('# WARNING: NO RECORDED VERIFICATION');
  parts.push(
    'No verification results or compiled verification report are available.'
  );
  parts.push(
    'Cross-reference claims against the source document, be conservative ' +
    'in your assessments, and flag claims you cannot confirm.'
  );
  parts.push('');
}
// end add block mfn

  // ── Gate Decisions ──
  if (session.gateDecisions.length > 0) {
    parts.push('# GATE DECISIONS');
    for (const g of session.gateDecisions) {
      parts.push(`- ${g.gateType}: ${g.decision}${g.notes ? ` — ${g.notes}` : ''}`);
    }
    parts.push('');
  }

  // ── Orchestrator Output (the raw work product) ──
  // This is critical for workflows without structured debate data (e.g., counsel).
  // The specialist's actual deliverable is embedded in finalOutput, mixed with
  // orchestrator process text. The assembler needs it to extract/clean the document.
  if (session.finalOutput && session.finalOutput.length > 100) {
    parts.push('# ORCHESTRATOR OUTPUT');
    parts.push('The following is the raw output from the multi-agent pipeline. It may contain');
    parts.push('process text (agent thinking, tool calls, coordination) mixed with the actual');
    parts.push('deliverable content. Extract ONLY the deliverable document from this output.');
    parts.push('Strip all process text, agent commentary, and internal coordination.\n');
    parts.push(session.finalOutput);
    parts.push('');
  }

  // ── Instructions ──
  parts.push('# YOUR TASK');
  parts.push('Using ALL of the expert analysis and orchestrator output above, produce the final deliverable document.');
  parts.push('If the orchestrator output contains a complete document (e.g., a Terms of Service, contract, memo), extract and clean it — remove all process text, agent thinking, and internal coordination.');
  parts.push('If expert findings are available, incorporate them into the document. If no findings exist but a complete document is in the orchestrator output, your job is to extract and polish that document.');
  parts.push('The output must be ONLY the clean deliverable. No preamble, no commentary.');

  return parts.join('\n');
}
