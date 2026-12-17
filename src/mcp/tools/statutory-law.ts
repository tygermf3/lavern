/**
 * Statutory Law MCP Tools — live access to U.S. Federal legislation,
 * congressional bills, and statutory records via Congress.gov v3 API.
 *
 * Tools:
 *   search_federal_bills — search congressional bills, enacted legislation, and actions
 *   get_bill_details     — retrieve specific bill status, chambers, and canonical URL
 */

import { z } from 'zod';
import { tool } from '@anthropic-ai/claude-agent-sdk';
import type { SessionState } from '../../session/session-state.js';
import { config } from '../../config.js';
import { searchFederalBills, getFederalBillDetails, isConnectorError } from '../../connectors/us-legal.js';

const OFFLINE_MSG =
  'External statutory lookup is disabled for this engagement. ' +
  'Local engagements require LAVERN_LOCAL_ALLOW_COURTLISTENER=true (or LAVERN_US_LEGAL_ENABLED=true). ' +
  'Use search_knowledge_base for internal reference materials instead.';

function isOffline(provider: string): boolean {
  const providerAllowed =
    provider === 'anthropic' ||
    (
      provider === 'local' &&
      (process.env.LAVERN_LOCAL_ALLOW_COURTLISTENER === 'true' || process.env.LAVERN_US_LEGAL_ENABLED === 'true')
    );

  return !providerAllowed || !config.usLegal.enabled;
}

export function createStatutoryLawTools(session: SessionState) {
  const searchBillsTool = tool(
    'search_federal_bills',
    'Search U.S. federal legislation and congressional bills via Congress.gov. Returns verifiable authorities with provenance — title, bill type/number, congress number, latest action, and canonical Congress.gov URL.',
    {
      query: z.string().optional()
        .describe('Keywords or subject matter to search for (e.g., "artificial intelligence disclosure", "corporate transparency", "patent reform")'),
      congress: z.number().int().min(90).max(120).optional()
        .describe('Specific Congress number, e.g. 118 or 119. Defaults to searching recent sessions.'),
      limit: z.number().min(1).max(20).optional()
        .describe('Maximum number of bills to return (default: 5)'),
    },
    async (args) => {
      if (isOffline(session.provider ?? config.provider)) {
        return { content: [{ type: 'text' as const, text: OFFLINE_MSG }] };
      }

      const res = await searchFederalBills(args.query, {
        congress: args.congress,
        limit: args.limit ?? 5,
      });

      if (isConnectorError(res)) {
        return { content: [{ type: 'text' as const, text: `Federal bill search unavailable: ${res.error}` }] };
      }

      if (res.length === 0) {
        return { content: [{ type: 'text' as const, text: `No federal bills found for "${args.query ?? 'recent'}".` }] };
      }

      const lines = res.map((b, i) => {
        const parts = [
          `${i + 1}. [${b.type.toUpperCase()} ${b.number}] ${b.title}`,
          `   Congress: ${b.congress}th Congress · Chamber: ${b.originChamber}`,
          b.latestActionDate ? `   Latest Action (${b.latestActionDate}): ${b.latestActionText}` : '',
          `   Source: ${b.url}`,
        ];
        return parts.filter(Boolean).join('\n');
      });

      return {
        content: [
          {
            type: 'text' as const,
            text: `Found ${res.length} federal bill(s):\n\n${lines.join('\n\n')}`,
          },
        ],
      };
    },
  );

  const getBillDetailsTool = tool(
    'get_bill_details',
    'Retrieve details, origin chamber, status, and official link for a specific U.S. federal bill.',
    {
      congress: z.number().int().min(90).max(120).describe('Congress number (e.g. 118)'),
      bill_type: z.string().describe('Bill type code: "hr" (House Bill), "s" (Senate Bill), "hjres", "sjres", "hconres", "sconres"'),
      bill_number: z.string().describe('Bill number, e.g. "1" or "2450"'),
    },
    async (args) => {
      if (isOffline(session.provider ?? config.provider)) {
        return { content: [{ type: 'text' as const, text: OFFLINE_MSG }] };
      }

      const res = await getFederalBillDetails(args.congress, args.bill_type, args.bill_number);
      if (isConnectorError(res)) {
        return { content: [{ type: 'text' as const, text: `Bill lookup failed: ${res.error}` }] };
      }

      const output = [
        `Bill: ${res.type.toUpperCase()} ${res.number} (${res.congress}th Congress)`,
        `Title: ${res.title}`,
        `Chamber: ${res.originChamber}`,
        res.latestActionDate ? `Latest Action: ${res.latestActionDate} — ${res.latestActionText}` : '',
        `Canonical URL: ${res.url}`,
      ].filter(Boolean).join('\n');

      return {
        content: [{ type: 'text' as const, text: output }],
      };
    },
  );

  return [searchBillsTool, getBillDetailsTool];
}
