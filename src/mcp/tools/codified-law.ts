/**
 * Codified Law MCP Tools — dual-mode access to enacted U.S. statutes,
 * state codes, regulations, and court rules:
 *
 *   1. search_offline_statutes   — 100% air-gapped local SQLite FTS5 index of
 *      Vaquill Open US Law (AZ, MD, + any added jurisdictions; zero API cost, zero egress).
 *   2. search_vaquill_statutes   — live Vaquill REST API across all 56 US jurisdictions
 *      (always current, commercial-safe via paid credits).
 */

import { z } from 'zod';
import { tool } from '@anthropic-ai/claude-agent-sdk';
import type { SessionState } from '../../session/session-state.js';
import { config } from '../../config.js';
import { searchOfflineLaw, isConnectorError as isOfflineError } from '../../connectors/open-us-law.js';
import { searchVaquillStatutes, isConnectorError as isVaquillError } from '../../connectors/vaquill.js';

const OFFLINE_API_MSG =
  'Live Vaquill API lookup is disabled for this engagement. ' +
  'Use search_offline_statutes for air-gapped local AZ/MD statutes instead, ' +
  'or set LAVERN_LOCAL_ALLOW_COURTLISTENER=true / LAVERN_VAQUILL_ENABLED=true.';

function isLiveVaquillOffline(provider: string): boolean {
  const providerAllowed =
    provider === 'anthropic' ||
    (
      provider === 'local' &&
      (process.env.LAVERN_LOCAL_ALLOW_COURTLISTENER === 'true' || process.env.LAVERN_VAQUILL_ENABLED === 'true')
    );

  return !providerAllowed || !config.vaquill.enabled;
}

export function createCodifiedLawTools(session: SessionState) {
  const offlineTool = tool(
    'search_offline_statutes',
    'Search the local, air-gapped Open US Law SQLite FTS5 database for enacted state statutes, regulations (e.g., Arizona Revised Statutes A.R.S., Maryland Code, COMAR), constitutions, and Attorney General opinions. Zero network egress and zero API cost.',
    {
      query: z.string().min(1).max(300)
        .describe('Keywords or statutory phrase (e.g., "statute of limitations written contract", "noncompete", "consumer protection")'),
      state: z.string().optional()
        .describe('Optional 2-letter state code filter (e.g., "AZ", "MD"). Omit to search all locally indexed jurisdictions.'),
      doc_type: z.enum(['statutes', 'regulations', 'ag_opinion', 'constitutions', 'guidance']).optional()
        .describe('Optional document type filter.'),
      limit: z.number().min(1).max(15).optional()
        .describe('Maximum number of sections to return (default: 5)'),
    },
    async (args) => {
      const res = searchOfflineLaw(args.query, {
        state: args.state,
        docType: args.doc_type,
        limit: args.limit ?? 5,
      });

      if (isOfflineError(res)) {
        return { content: [{ type: 'text' as const, text: `Offline statutory search unavailable: ${res.error}` }] };
      }
      if (res.length === 0) {
        return { content: [{ type: 'text' as const, text: `No offline codified sections matched "${args.query}"${args.state ? ` in ${args.state.toUpperCase()}` : ''}.` }] };
      }

      const lines = res.map((r, i) => {
        const parts = [
          `${i + 1}. [${r.jurisdiction} · ${r.docType}] ${r.citation || r.title}`,
          r.title && r.title !== r.citation ? `   Title: ${r.title}` : '',
          r.snippet ? `   Excerpt: ${r.snippet}` : '',
          r.sourceUrl ? `   Source: ${r.sourceUrl}` : `   Local File: ${r.sourceFile}`,
        ];
        return parts.filter(Boolean).join('\n');
      });

      return {
        content: [
          {
            type: 'text' as const,
            text: `Found ${res.length} offline codified section(s) (Open US Law local index):\n\n${lines.join('\n\n')}`,
          },
        ],
      };
    },
  );

  const liveVaquillTool = tool(
    'search_vaquill_statutes',
    'Search live codified U.S. federal and 50-state statutes, administrative regulations, and court rules via the Vaquill API (e.g., A.R.S., Md. Code, U.S.C., C.F.R.). Always up to date with exact statutory citations and hierarchy paths.',
    {
      query: z.string().min(1).max(300)
        .describe('Legal concept, statute title, or citation query (e.g., "statute of limitations written contract")'),
      state: z.string().optional()
        .describe('Two-letter state code (e.g., "AZ", "MD", "CA") or omit for federal/all jurisdictions.'),
      exclude_repealed: z.boolean().optional()
        .describe('If true, excludes repealed sections (recommended: true).'),
      limit: z.number().min(1).max(15).optional()
        .describe('Maximum results to return (default: 5)'),
    },
    async (args) => {
      if (isLiveVaquillOffline(session.provider ?? config.provider)) {
        return { content: [{ type: 'text' as const, text: OFFLINE_API_MSG }] };
      }

      const res = await searchVaquillStatutes(args.query, {
        state: args.state,
        excludeRepealed: args.exclude_repealed ?? true,
        limit: args.limit ?? 5,
      });

      if (isVaquillError(res)) {
        return { content: [{ type: 'text' as const, text: `Vaquill live search unavailable: ${res.error}` }] };
      }
      if (res.length === 0) {
        return { content: [{ type: 'text' as const, text: `No codified statutes matched "${args.query}"${args.state ? ` in ${args.state.toUpperCase()}` : ''}.` }] };
      }

      const lines = res.map((r, i) => {
        const parts = [
          `${i + 1}. [${r.state} · ${r.authority}${r.year ? ` · ${r.year}` : ''}] ${r.citation} — ${r.title}`,
          r.displayPath ? `   Hierarchy: ${r.displayPath}` : '',
          r.excerpt ? `   Excerpt: ${r.excerpt}` : '',
          r.sourceUrl ? `   Source: ${r.sourceUrl}` : '',
        ];
        return parts.filter(Boolean).join('\n');
      });

      return {
        content: [
          {
            type: 'text' as const,
            text: `Found ${res.length} live codified section(s) via Vaquill:\n\n${lines.join('\n\n')}`,
          },
        ],
      };
    },
  );

  return [offlineTool, liveVaquillTool];
}
