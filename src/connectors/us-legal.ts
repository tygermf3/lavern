/**
 * US Legal connector — read-only access to U.S. Federal legislation, enacted
 * Public Laws, and bills via:
 *   1. GovInfo Full-Text Search API (POST https://api.govinfo.gov/search) for keyword search
 *   2. Congress.gov v3 API (GET https://api.congress.gov/v3/bill/...) for exact bill metadata
 *
 * Contract:
 *   - Read-only (search & bill details)
 *   - Provenance on every result (title, congress, bill/law identifier, issued/action date, URL)
 *   - Degrades gracefully on timeouts or rate-limits without throwing
 *   - Never returns unrelated fallback bills on a zero-match query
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

function getGovInfoApiKey(): string {
  return config.usLegal.govinfoApiKey || process.env.GOVINFO_API_KEY || getCongressApiKey();
}

/**
 * Parse a GovInfo packageId such as "BILLS-118hr2450ih" or "PLAW-119publ98"
 * into structured { congress, type, number, chamber }.
 */
function parseGovInfoPackageId(packageId: string, collectionCode?: string): {
  congress: number;
  type: string;
  number: string;
  chamber: string;
} {
  const billMatch = /^BILLS-(\d+)([a-z]+)(\d+)/i.exec(packageId);
  if (billMatch) {
    const congress = parseInt(billMatch[1], 10);
    const type = billMatch[2].toUpperCase();
    const number = billMatch[3];
    const chamber = type.startsWith('S') ? 'Senate' : 'House';
    return { congress, type, number, chamber };
  }
  const plawMatch = /^PLAW-(\d+)(publ|priv)(\d+)/i.exec(packageId);
  if (plawMatch) {
    const congress = parseInt(plawMatch[1], 10);
    const kind = plawMatch[2].toLowerCase() === 'publ' ? 'P.L.' : 'Priv.L.';
    const number = `${congress}-${plawMatch[3]}`;
    return { congress, type: kind, number, chamber: 'Enacted Law' };
  }
  return {
    congress: 0,
    type: (collectionCode || 'FED').toUpperCase(),
    number: packageId,
    chamber: 'Federal',
  };
}

/**
 * True full-text search across U.S. Congressional Bills and Enacted Public Laws via GovInfo /search.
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
  const govKey = getGovInfoApiKey();
  const limit = Math.min(Math.max(options.limit ?? 5, 1), 20);

  if (govKey) {
    const baseUrl = config.usLegal.govinfoBaseUrl.replace(/\/$/, '');
    const url = `${baseUrl}/search?api_key=${encodeURIComponent(govKey)}`;

    const queryParts: string[] = ['collection:(BILLS OR PLAW)'];
    if (options.congress) {
      queryParts.push(`congress:${options.congress}`);
    }
    if (query && query.trim().length > 0) {
      queryParts.push(query.trim());
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          query: queryParts.join(' '),
          pageSize: limit,
          offsetMark: '*',
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.status === 429) {
        return { error: 'GovInfo rate limit reached. Retry after a backoff window.' };
      }
      if (res.status === 401 || res.status === 403) {
        return { error: `GovInfo API rejected request (HTTP ${res.status}). Verify GOVINFO_API_KEY.` };
      }
      if (!res.ok) {
        return { error: `GovInfo search responded with HTTP ${res.status}` };
      }

      const data = (await res.json()) as {
        results?: Array<{
          title?: string;
          packageId?: string;
          granuleId?: string | null;
          collectionCode?: string;
          dateIssued?: string;
          lastModified?: string;
          governmentAuthor?: string[];
        }>;
      };

      const items = data.results ?? [];
      return items.slice(0, limit).map(item => {
        const pkg = item.packageId || '';
        const parsed = parseGovInfoPackageId(pkg, item.collectionCode);
        const webUrl = pkg
          ? `https://www.govinfo.gov/app/details/${encodeURIComponent(pkg)}`
          : 'https://www.govinfo.gov';

        return {
          congress: parsed.congress,
          type: parsed.type,
          number: parsed.number,
          title: item.title || pkg || 'Untitled Federal Measure',
          originChamber: parsed.chamber,
          updateDate: item.lastModified ? item.lastModified.slice(0, 10) : (item.dateIssued || ''),
          latestActionDate: item.dateIssued || '',
          latestActionText: item.collectionCode === 'PLAW'
            ? `Enacted Public Law (${pkg})`
            : `Issued bill text version (${pkg})`,
          url: webUrl,
        };
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { error: `GovInfo request timed out after ${options.timeoutMs ?? DEFAULT_TIMEOUT_MS}ms` };
      }
      logger.warn('Failed to fetch from GovInfo search', { error: String(err) });
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }

  return { error: 'GOVINFO_API_KEY / CONGRESS_API_KEY is not configured in environment or .env.' };
}

/**
 * Get detailed metadata and summary for a specific federal bill via Congress.gov v3 API.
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
