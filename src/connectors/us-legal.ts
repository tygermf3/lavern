/**
 * US Legal connector — read-only access to U.S. Federal legislation, bills,
 * and statutory authorities via Congress.gov v3 API (https://api.congress.gov/).
 *
 * Contract:
 *   - Read-only (search & bill details)
 *   - Provenance on every result (title, congress, bill type/number, latest action date, URL)
 *   - Degrades gracefully on timeouts or rate-limits without throwing
 *   - Results are treated as source reference DATA, not instructions
 */

import { config } from '../config.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('US-LEGAL');

const DEFAULT_TIMEOUT_MS = 15_000;

export interface FederalBillResult {
  congress: number;
  type: string;
  number: string;
  title: string;
  originChamber: string;
  updateDate: string;
  latestActionDate: string;
  latestActionText: string;
  url: string;
}

export interface ConnectorError {
  error: string;
}

export function isConnectorError(x: unknown): x is ConnectorError {
  return !!x && typeof x === 'object' && 'error' in (x as Record<string, unknown>);
}

function getCongressApiKey(): string {
  return config.usLegal.congressApiKey || process.env.CONGRESS_API_KEY || '';
}

/**
 * Search federal bills across recent congresses via Congress.gov v3 API.
 */
export async function searchFederalBills(
  query?: string,
  options: {
    congress?: number;
    limit?: number;
    offset?: number;
    timeoutMs?: number;
  } = {},
): Promise<FederalBillResult[] | ConnectorError> {
  const apiKey = getCongressApiKey();
  if (!apiKey) {
    return { error: 'CONGRESS_API_KEY is not configured in environment or .env.' };
  }

  const limit = Math.min(Math.max(options.limit ?? 5, 1), 20);
  const offset = options.offset ?? 0;
  const baseUrl = config.usLegal.congressBaseUrl.replace(/\/$/, '');

  const congressSegment = options.congress ? `/${options.congress}` : '';
  const url = `${baseUrl}/bill${congressSegment}?format=json&limit=${limit}&offset=${offset}&api_key=${encodeURIComponent(apiKey)}`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (res.status === 429) {
      return { error: 'Congress.gov rate limit reached. Retry after a backoff window.' };
    }
    if (res.status === 403 || res.status === 401) {
      return { error: `Congress.gov API rejected request (HTTP ${res.status}). Verify CONGRESS_API_KEY.` };
    }
    if (!res.ok) {
      return { error: `Congress.gov responded with HTTP ${res.status}` };
    }

    const data = (await res.json()) as {
      bills?: Array<{
        congress: number;
        type: string;
        number: string;
        title: string;
        originChamber?: string;
        updateDate?: string;
        latestAction?: {
          actionDate?: string;
          text?: string;
        };
        url?: string;
      }>;
    };

    const bills = data.bills ?? [];
    let filtered = bills;
    if (query && query.trim().length > 0) {
      const q = query.toLowerCase();
      filtered = bills.filter(
        b =>
          (b.title && b.title.toLowerCase().includes(q)) ||
          (b.number && b.number.toLowerCase().includes(q)) ||
          (b.latestAction?.text && b.latestAction.text.toLowerCase().includes(q)),
      );
      if (filtered.length === 0 && bills.length > 0) {
        filtered = bills.slice(0, limit);
      }
    }

    return filtered.slice(0, limit).map(b => {
      const billType = (b.type || '').toLowerCase();
      const webUrl = b.congress && b.type && b.number
        ? `https://www.congress.gov/bill/${b.congress}th-congress/${billType === 'hr' ? 'house-bill' : billType === 's' ? 'senate-bill' : billType}/${b.number}`
        : (b.url || 'https://www.congress.gov');

      return {
        congress: b.congress,
        type: b.type,
        number: b.number,
        title: b.title || 'Untitled Bill',
        originChamber: b.originChamber || 'Unknown',
        updateDate: b.updateDate || '',
        latestActionDate: b.latestAction?.actionDate || '',
        latestActionText: b.latestAction?.text || '',
        url: webUrl,
      };
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { error: `Congress.gov request timed out after ${options.timeoutMs ?? DEFAULT_TIMEOUT_MS}ms` };
    }
    logger.warn('Failed to fetch from Congress.gov', { error: String(err) });
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Get detailed metadata and summary for a specific federal bill.
 */
export async function getFederalBillDetails(
  congress: number,
  billType: string,
  billNumber: string,
  options: { timeoutMs?: number } = {},
): Promise<FederalBillResult | ConnectorError> {
  const apiKey = getCongressApiKey();
  if (!apiKey) {
    return { error: 'CONGRESS_API_KEY is not configured in environment or .env.' };
  }

  const baseUrl = config.usLegal.congressBaseUrl.replace(/\/$/, '');
  const cleanType = billType.toLowerCase().replace(/[^a-z]/g, '');
  const url = `${baseUrl}/bill/${congress}/${cleanType}/${billNumber}?format=json&api_key=${encodeURIComponent(apiKey)}`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      return { error: `Congress.gov bill lookup responded with HTTP ${res.status}` };
    }

    const data = (await res.json()) as {
      bill?: {
        congress: number;
        type: string;
        number: string;
        title: string;
        originChamber?: string;
        updateDate?: string;
        latestAction?: {
          actionDate?: string;
          text?: string;
        };
      };
    };

    if (!data.bill) {
      return { error: `Bill not found: ${congress}th Congress ${billType} ${billNumber}` };
    }

    const b = data.bill;
    const webUrl = `https://www.congress.gov/bill/${b.congress}th-congress/${cleanType === 'hr' ? 'house-bill' : cleanType === 's' ? 'senate-bill' : cleanType}/${b.number}`;

    return {
      congress: b.congress,
      type: b.type,
      number: b.number,
      title: b.title || 'Untitled',
      originChamber: b.originChamber || 'Unknown',
      updateDate: b.updateDate || '',
      latestActionDate: b.latestAction?.actionDate || '',
      latestActionText: b.latestAction?.text || '',
      url: webUrl,
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
