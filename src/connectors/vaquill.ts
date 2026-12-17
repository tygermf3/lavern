/**
 * Vaquill Live Legal API Connector — read-only access to codified U.S. federal
 * and 50-state statutes, regulations, court rules, and case law via https://api.vaquill.ai.
 *
 * Contract:
 *   - Read-only
 *   - Provenance on every hit (citation, title, displayPath, year, binding status, excerpt, URL)
 *   - 15s timeout via AbortController, graceful ConnectorError on failures
 */

import { config } from '../config.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('VAQUILL');

const DEFAULT_TIMEOUT_MS = 15_000;

export interface VaquillStatuteResult {
  actId: string;
  citation: string;
  title: string;
  state: string;
  authority: string;
  binding: boolean;
  year: number | null;
  displayPath: string;
  excerpt: string;
  sourceUrl: string;
}

export interface ConnectorError {
  error: string;
}

export function isConnectorError(x: unknown): x is ConnectorError {
  return !!x && typeof x === 'object' && 'error' in (x as Record<string, unknown>);
}

function getVaquillApiKey(): string {
  return config.vaquill.apiKey || process.env.VAQUILL_API_KEY || '';
}

/**
 * Search codified U.S. federal & state statutes, regulations, and court rules via Vaquill API.
 */
export async function searchVaquillStatutes(
  query: string,
  options: {
    state?: string;
    limit?: number;
    excludeRepealed?: boolean;
    timeoutMs?: number;
  } = {},
): Promise<VaquillStatuteResult[] | ConnectorError> {
  const apiKey = getVaquillApiKey();
  if (!apiKey) {
    return { error: 'VAQUILL_API_KEY is not configured in environment or .env.' };
  }

  const baseUrl = config.vaquill.baseUrl.replace(/\/$/, '');
  const url = `${baseUrl}/api/v1/us/statutes/search`;

  const payload: Record<string, unknown> = {
    query,
    limit: Math.min(Math.max(options.limit ?? 5, 1), 20),
  };
  if (options.state && options.state.trim()) {
    payload.state = options.state.trim().toUpperCase();
  }
  if (options.excludeRepealed !== undefined) {
    payload.excludeRepealed = options.excludeRepealed;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (res.status === 429) {
      return { error: 'Vaquill API rate limit reached. Retry after a short backoff.' };
    }
    if (res.status === 401 || res.status === 403) {
      return { error: `Vaquill API rejected request (HTTP ${res.status}). Verify VAQUILL_API_KEY.` };
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { error: `Vaquill API responded with HTTP ${res.status}${errText ? `: ${errText.slice(0, 200)}` : ''}` };
    }

    const data = (await res.json()) as {
      results?: Array<{
        actId?: string;
        citation?: string;
        citationShort?: string;
        title?: string;
        sectionTitle?: string;
        state?: string;
        authority?: string;
        binding?: boolean;
        year?: number | null;
        displayPath?: string;
        excerpt?: string;
        sourceUrl?: string;
        url?: string;
      }>;
    };

    const items = data.results ?? [];
    return items.map(r => ({
      actId: r.actId || '',
      citation: r.citation || r.citationShort || '',
      title: r.title || r.sectionTitle || 'Untitled Section',
      state: (r.state || options.state || 'US').toUpperCase(),
      authority: r.authority || 'statute',
      binding: Boolean(r.binding),
      year: r.year ?? null,
      displayPath: r.displayPath || '',
      excerpt: r.excerpt || '',
      sourceUrl: r.sourceUrl || r.url || '',
    }));
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { error: `Vaquill API request timed out after ${options.timeoutMs ?? DEFAULT_TIMEOUT_MS}ms` };
    }
    logger.warn('Failed to fetch from Vaquill API', { error: String(err) });
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
