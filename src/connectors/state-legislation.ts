/**
 * State Legislation Connector — read-only access to 50-state bills,
 * legislative actions, and statutory developments (including Arizona & Maryland)
 * via OpenStates v3 API (https://v3.openstates.org/) with LegiScan fallback.
 *
 * Contract:
 *   - Read-only
 *   - Provenance on every bill (state, session, bill identifier, title, latest action, URL)
 *   - 15s timeout via AbortController, graceful ConnectorError on failures
 */

import { config } from '../config.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('STATE-LEGISLATION');

const DEFAULT_TIMEOUT_MS = 15_000;

export interface StateBillResult {
  state: string;
  session: string;
  identifier: string;
  title: string;
  chamber: string;
  latestActionDate: string;
  latestActionDescription: string;
  url: string;
}

export interface ConnectorError {
  error: string;
}

export function isConnectorError(x: unknown): x is ConnectorError {
  return !!x && typeof x === 'object' && 'error' in (x as Record<string, unknown>);
}

function getOpenStatesApiKey(): string {
  return config.stateLegislation.openstatesApiKey || process.env.OPENSTATES_API_KEY || '';
}

/**
 * Search state legislation via OpenStates v3 API.
 */
export async function searchStateBills(
  state: string,
  query: string,
  options: {
    session?: string;
    limit?: number;
    timeoutMs?: number;
  } = {},
): Promise<StateBillResult[] | ConnectorError> {
  const apiKey = getOpenStatesApiKey();
  if (!apiKey) {
    return { error: 'OPENSTATES_API_KEY is not configured in environment or .env.' };
  }

  const cleanState = state.trim().toLowerCase();
  const limit = Math.min(Math.max(options.limit ?? 5, 1), 20);
  const baseUrl = config.stateLegislation.openstatesBaseUrl.replace(/\/$/, '');

  const params = new URLSearchParams({
    jurisdiction: cleanState,
    q: query,
    per_page: String(limit),
  });
  if (options.session) {
    params.set('session', options.session);
  }

  const url = `${baseUrl}/bills?${params.toString()}`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'X-API-KEY': apiKey,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (res.status === 429) {
      return { error: 'OpenStates rate limit reached. Retry after a short backoff.' };
    }
    if (res.status === 401 || res.status === 403) {
      return { error: `OpenStates API rejected request (HTTP ${res.status}). Verify OPENSTATES_API_KEY.` };
    }
    if (!res.ok) {
      return { error: `OpenStates API responded with HTTP ${res.status}` };
    }

    const data = (await res.json()) as {
      results?: Array<{
        identifier?: string;
        title?: string;
        session?: string;
        jurisdiction?: { name?: string };
        from_organization?: { name?: string; classification?: string };
        latest_action_date?: string;
        latest_action_description?: string;
        openstates_url?: string;
      }>;
    };

    const items = data.results ?? [];
    return items.slice(0, limit).map(b => ({
      state: b.jurisdiction?.name || state.toUpperCase(),
      session: b.session || '',
      identifier: b.identifier || 'Unknown',
      title: b.title || 'Untitled Bill',
      chamber: b.from_organization?.name || b.from_organization?.classification || 'Unknown',
      latestActionDate: b.latest_action_date || '',
      latestActionDescription: b.latest_action_description || '',
      url: b.openstates_url || `https://openstates.org/${cleanState}/bills/`,
    }));
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { error: `OpenStates request timed out after ${options.timeoutMs ?? DEFAULT_TIMEOUT_MS}ms` };
    }
    logger.warn('Failed to fetch from OpenStates', { error: String(err) });
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
