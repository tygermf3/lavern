/**
 * SEC EDGAR Connector — read-only access to public company regulatory filings
 * (10-K, 10-Q, 8-K, Form 4) via the official SEC EDGAR data API (https://data.sec.gov/).
 *
 * Contract:
 *   - Read-only
 *   - Provenance on every filing (company name, CIK, form type, filing date, accession number, URL)
 *   - Valid User-Agent declaration compliance
 *   - Graceful degradation on rate-limits or network failures
 */

import { config } from '../config.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('SEC-EDGAR');

const DEFAULT_TIMEOUT_MS = 15_000;

export interface SecFilingResult {
  cik: string;
  companyName: string;
  form: string;
  filingDate: string;
  reportDate?: string;
  accessionNumber: string;
  primaryDocument: string;
  description: string;
  url: string;
}

export interface ConnectorError {
  error: string;
}

export function isConnectorError(x: unknown): x is ConnectorError {
  return !!x && typeof x === 'object' && 'error' in (x as Record<string, unknown>);
}

function getUserAgent(): string {
  return config.secEdgar.userAgent || process.env.SEC_EDGAR_USER_AGENT || 'LavernLegalResearch legal@localhost';
}

function padCik(cik: string | number): string {
  const digits = String(cik).replace(/[^0-9]/g, '');
  return digits.padStart(10, '0');
}

/**
 * Resolve a ticker symbol to a 10-digit CIK string using the SEC company_tickers directory.
 */
let tickerCache: Record<string, { cik: string; title: string }> | null = null;
let lastTickerFetch = 0;

export async function lookupCikByTicker(
  ticker: string,
  options: { timeoutMs?: number } = {},
): Promise<{ cik: string; companyName: string } | ConnectorError> {
  const cleanTicker = ticker.trim().toUpperCase();
  const now = Date.now();

  if (tickerCache && now - lastTickerFetch < 86_400_000 && tickerCache[cleanTicker]) {
    return { cik: tickerCache[cleanTicker].cik, companyName: tickerCache[cleanTicker].title };
  }

  const url = 'https://www.sec.gov/files/company_tickers.json';
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': getUserAgent(),
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!res.ok) {
      return { error: `SEC ticker directory returned HTTP ${res.status}` };
    }

    const data = (await res.json()) as Record<string, { cik_str: number; ticker: string; title: string }>;
    const map: Record<string, { cik: string; title: string }> = {};

    for (const item of Object.values(data)) {
      if (item && item.ticker) {
        map[item.ticker.toUpperCase()] = {
          cik: padCik(item.cik_str),
          title: item.title,
        };
      }
    }

    tickerCache = map;
    lastTickerFetch = now;

    if (map[cleanTicker]) {
      return { cik: map[cleanTicker].cik, companyName: map[cleanTicker].title };
    }

    return { error: `Ticker symbol "${cleanTicker}" not found in SEC EDGAR directory.` };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Retrieve recent SEC filings for a company by CIK or ticker.
 */
export async function getCompanyFilings(
  tickerOrCik: string,
  options: {
    formTypes?: string[];
    limit?: number;
    timeoutMs?: number;
  } = {},
): Promise<SecFilingResult[] | ConnectorError> {
  let cik = tickerOrCik.trim();
  let resolvedName = '';

  if (!/^\d+$/.test(cik)) {
    const lookup = await lookupCikByTicker(cik, options);
    if (isConnectorError(lookup)) {
      return lookup;
    }
    cik = lookup.cik;
    resolvedName = lookup.companyName;
  } else {
    cik = padCik(cik);
  }

  const url = `https://data.sec.gov/submissions/CIK${cik}.json`;
  const limit = Math.min(Math.max(options.limit ?? 5, 1), 25);

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': getUserAgent(),
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (res.status === 429) {
      return { error: 'SEC EDGAR rate limit exceeded. Upstream limit is 10 requests per second.' };
    }
    if (!res.ok) {
      return { error: `SEC EDGAR responded with HTTP ${res.status}` };
    }

    const data = (await res.json()) as {
      name?: string;
      cik?: string;
      filings?: {
        recent?: {
          accessionNumber?: string[];
          filingDate?: string[];
          reportDate?: string[];
          form?: string[];
          primaryDocument?: string[];
          primaryDocDescription?: string[];
        };
      };
    };

    const companyName = data.name || resolvedName || `CIK ${cik}`;
    const recent = data.filings?.recent;
    if (!recent || !recent.form || recent.form.length === 0) {
      return [];
    }

    const allowedForms = options.formTypes?.map(f => f.trim().toUpperCase());
    const count = recent.form.length;
    const results: SecFilingResult[] = [];

    const rawCikNumber = String(parseInt(cik, 10)); // Unpadded for URL archive path

    for (let i = 0; i < count && results.length < limit; i++) {
      const form = recent.form[i] ?? '';
      if (allowedForms && allowedForms.length > 0 && !allowedForms.includes(form.toUpperCase())) {
        continue;
      }

      const accession = (recent.accessionNumber?.[i] ?? '').replace(/-/g, '');
      const rawAccession = recent.accessionNumber?.[i] ?? '';
      const doc = recent.primaryDocument?.[i] ?? '';
      const filingDate = recent.filingDate?.[i] ?? '';
      const reportDate = recent.reportDate?.[i] ?? '';
      const desc = recent.primaryDocDescription?.[i] ?? form;

      const filingUrl = doc && accession
        ? `https://www.sec.gov/Archives/edgar/data/${rawCikNumber}/${accession}/${doc}`
        : `https://www.sec.gov/edgar/browse/?CIK=${cik}`;

      results.push({
        cik,
        companyName,
        form,
        filingDate,
        reportDate,
        accessionNumber: rawAccession,
        primaryDocument: doc,
        description: desc,
        url: filingUrl,
      });
    }

    return results;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { error: `SEC EDGAR lookup timed out after ${options.timeoutMs ?? DEFAULT_TIMEOUT_MS}ms` };
    }
    logger.warn('Failed to fetch from SEC EDGAR', { error: String(err) });
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
