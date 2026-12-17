/**
 * Corporate Filings MCP Tools — live access to public company regulatory filings
 * (10-K, 10-Q, 8-K) via SEC EDGAR.
 *
 * Tools:
 *   search_company_filings — search recent SEC periodic filings for a ticker or CIK
 *   lookup_sec_cik         — resolve a stock ticker symbol to an official SEC CIK
 */

import { z } from 'zod';
import { tool } from '@anthropic-ai/claude-agent-sdk';
import type { SessionState } from '../../session/session-state.js';
import { config } from '../../config.js';
import { getCompanyFilings, lookupCikByTicker, isConnectorError } from '../../connectors/sec-edgar.js';

const OFFLINE_MSG =
  'External SEC filings lookup is disabled for this engagement. ' +
  'Local engagements require LAVERN_LOCAL_ALLOW_COURTLISTENER=true (or LAVERN_SEC_EDGAR_ENABLED=true). ' +
  'Use search_knowledge_base for internal reference materials instead.';

function isOffline(provider: string): boolean {
  const providerAllowed =
    provider === 'anthropic' ||
    (
      provider === 'local' &&
      (process.env.LAVERN_LOCAL_ALLOW_COURTLISTENER === 'true' || process.env.LAVERN_SEC_EDGAR_ENABLED === 'true')
    );

  return !providerAllowed || !config.secEdgar.enabled;
}

export function createCorporateFilingsTools(session: SessionState) {
  const searchFilingsTool = tool(
    'search_company_filings',
    'Search SEC EDGAR for recent public company regulatory filings (10-K annual reports, 10-Q quarterly reports, 8-K current reports, Form 4 insider transactions). Returns provenance with accession numbers and direct SEC document URLs.',
    {
      ticker_or_cik: z.string().min(1).describe('Stock ticker symbol (e.g. "AAPL", "MSFT", "NVDA") or 10-digit SEC CIK number.'),
      form_types: z.array(z.string()).optional()
        .describe('Optional list of form types to filter by (e.g. ["10-K", "8-K"]). Omit to see all recent forms.'),
      limit: z.number().min(1).max(20).optional()
        .describe('Maximum number of filings to return (default: 5)'),
    },
    async (args) => {
      if (isOffline(session.provider ?? config.provider)) {
        return { content: [{ type: 'text' as const, text: OFFLINE_MSG }] };
      }

      const res = await getCompanyFilings(args.ticker_or_cik, {
        formTypes: args.form_types,
        limit: args.limit ?? 5,
      });

      if (isConnectorError(res)) {
        return { content: [{ type: 'text' as const, text: `SEC EDGAR lookup unavailable: ${res.error}` }] };
      }

      if (res.length === 0) {
        return { content: [{ type: 'text' as const, text: `No filings found for "${args.ticker_or_cik}".` }] };
      }

      const lines = res.map((f, i) => {
        const parts = [
          `${i + 1}. [Form ${f.form}] ${f.companyName} (CIK: ${f.cik})`,
          `   Filing Date: ${f.filingDate}${f.reportDate ? ` · Period: ${f.reportDate}` : ''}`,
          `   Accession: ${f.accessionNumber}`,
          `   Document: ${f.description}`,
          `   Source: ${f.url}`,
        ];
        return parts.join('\n');
      });

      return {
        content: [
          {
            type: 'text' as const,
            text: `Found ${res.length} filing(s) for ${args.ticker_or_cik.toUpperCase()}:\n\n${lines.join('\n\n')}`,
          },
        ],
      };
    },
  );

  const lookupCikTool = tool(
    'lookup_sec_cik',
    'Resolve a company stock ticker symbol to its official SEC Central Index Key (CIK) and company title.',
    {
      ticker: z.string().min(1).describe('Stock ticker symbol (e.g. "GOOGL", "AMZN", "JPM")'),
    },
    async (args) => {
      if (isOffline(session.provider ?? config.provider)) {
        return { content: [{ type: 'text' as const, text: OFFLINE_MSG }] };
      }

      const res = await lookupCikByTicker(args.ticker);
      if (isConnectorError(res)) {
        return { content: [{ type: 'text' as const, text: res.error }] };
      }

      return {
        content: [
          {
            type: 'text' as const,
            text: `Ticker ${args.ticker.toUpperCase()}: CIK ${res.cik} (${res.companyName})\nSEC Directory: https://www.sec.gov/edgar/browse/?CIK=${res.cik}`,
          },
        ],
      };
    },
  );

  return [searchFilingsTool, lookupCikTool];
}
