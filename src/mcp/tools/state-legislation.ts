/**
 * State Legislation MCP Tools — live access to 50-state bills and legislative
 * actions (including Arizona & Maryland) via OpenStates v3 API.
 *
 * Tools:
 *   search_state_bills — search state legislative bills by 2-letter state code and keyword
 */

import { z } from 'zod';
import { tool } from '@anthropic-ai/claude-agent-sdk';
import type { SessionState } from '../../session/session-state.js';
import { config } from '../../config.js';
import { searchStateBills, isConnectorError } from '../../connectors/state-legislation.js';

const OFFLINE_MSG =
  'External state legislation lookup is disabled for this engagement. ' +
  'Local engagements require LAVERN_LOCAL_ALLOW_COURTLISTENER=true (or LAVERN_STATE_LEGISLATION_ENABLED=true). ' +
  'Use search_knowledge_base for internal reference materials instead.';

function isOffline(provider: string): boolean {
  const providerAllowed =
    provider === 'anthropic' ||
    (
      provider === 'local' &&
      (process.env.LAVERN_LOCAL_ALLOW_COURTLISTENER === 'true' || process.env.LAVERN_STATE_LEGISLATION_ENABLED === 'true')
    );

  return !providerAllowed || !config.stateLegislation.enabled;
}

export function createStateLegislationTools(session: SessionState) {
  const searchStateBillsTool = tool(
    'search_state_bills',
    'Search U.S. state legislation and bills across all 50 states (e.g., Arizona "AZ", Maryland "MD") via OpenStates. Returns verifiable bills with session, chamber, latest action date/description, and canonical OpenStates URL.',
    {
      state: z.string().min(2).max(20)
        .describe('Two-letter U.S. state code or name, e.g. "AZ" (Arizona), "MD" (Maryland), "CA", "NY".'),
      query: z.string().min(1).max(300)
        .describe('Keywords or legal topic to search for (e.g., "noncompete", "consumer privacy", "real estate disclosure")'),
      session: z.string().optional()
        .describe('Optional legislative session identifier (omit to search recent sessions).'),
      limit: z.number().min(1).max(20).optional()
        .describe('Maximum number of bills to return (default: 5)'),
    },
    async (args) => {
      if (isOffline(session.provider ?? config.provider)) {
        return { content: [{ type: 'text' as const, text: OFFLINE_MSG }] };
      }

      const res = await searchStateBills(args.state, args.query, {
        session: args.session,
        limit: args.limit ?? 5,
      });

      if (isConnectorError(res)) {
        return { content: [{ type: 'text' as const, text: `State bill search unavailable: ${res.error}` }] };
      }

      if (res.length === 0) {
        return { content: [{ type: 'text' as const, text: `No ${args.state.toUpperCase()} state bills found matching "${args.query}".` }] };
      }

      const lines = res.map((b, i) => {
        const parts = [
          `${i + 1}. [${b.state} ${b.identifier}] ${b.title}`,
          `   Session: ${b.session || 'current'} · Chamber: ${b.chamber}`,
          b.latestActionDate ? `   Latest Action (${b.latestActionDate}): ${b.latestActionDescription}` : '',
          `   Source: ${b.url}`,
        ];
        return parts.filter(Boolean).join('\n');
      });

      return {
        content: [
          {
            type: 'text' as const,
            text: `Found ${res.length} ${args.state.toUpperCase()} state bill(s):\n\n${lines.join('\n\n')}`,
          },
        ],
      };
    },
  );

  return [searchStateBillsTool];
}
