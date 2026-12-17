/**
 * Offline Open US Law Connector — 100% local, zero-egress SQLite FTS5 search
 * over downloaded Vaquill Open US Law Parquet snapshots (CC BY-NC 4.0).
 *
 * Default DB path: C:\dev\data\open-us-law\open_us_law.sqlite
 * Synced/expanded via: C:\dev\data\open-us-law\sync_open_us_law.py
 *
 * Uses a 2-pass weighted BM25 search (citation 10x, title 5x, body 1x):
 *   Pass 1: Boolean AND across core legal keywords (high precision)
 *   Pass 2: Boolean OR fallback (deduped) if Pass 1 returns fewer than `limit` hits,
 *           so natural-language queries like "arizona statute of limitations breach written contract"
 *           reliably surface A.R.S. § 12-548 ("Contract in writing for debt; six year limitation").
 */

import Database from 'better-sqlite3';
import { existsSync } from 'node:fs';
import { config } from '../config.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('OPEN-US-LAW');

export interface OfflineLawResult {
  jurisdiction: string;
  docType: string;
  citation: string;
  title: string;
  snippet: string;
  sourceUrl: string;
  sourceFile: string;
}

export interface ConnectorError {
  error: string;
}

export function isConnectorError(x: unknown): x is ConnectorError {
  return !!x && typeof x === 'object' && 'error' in (x as Record<string, unknown>);
}

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'do', 'does', 'for', 'from',
  'how', 'if', 'in', 'into', 'is', 'it', 'its', 'of', 'on', 'or', 'that', 'the',
  'their', 'this', 'to', 'under', 'was', 'were', 'what', 'when', 'where', 'which',
  'who', 'with', 'arizona', 'az', 'maryland', 'md', 'state', 'federal', 'statute',
  'statutes', 'statutory', 'code', 'codes', 'section', 'sections', 'law', 'laws',
  'rule', 'rules', 'regulation', 'regulations', 'ars', 'comar',
]);

const SYNONYM_EXPANSIONS: Record<string, string[]> = {
  written: ['written', 'writing'],
  writing: ['writing', 'written'],
  limitations: ['limitations', 'limitation'],
  limitation: ['limitation', 'limitations'],
  contracts: ['contracts', 'contract'],
  contract: ['contract', 'contracts'],
  noncompete: ['noncompete', 'compete', 'competition', 'covenant'],
};

function buildFtsExpressions(raw: string): { andExpr: string; orExpr: string } | null {
  const rawTokens = raw
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 2);

  if (rawTokens.length === 0) return null;

  // Filter stopwords unless filtering would leave zero tokens
  const core = rawTokens.filter(t => !STOPWORDS.has(t));
  const effective = core.length > 0 ? Array.from(new Set(core)) : Array.from(new Set(rawTokens));

  const termGroups = effective.map(tok => {
    const variants = SYNONYM_EXPANSIONS[tok];
    if (variants && variants.length > 1) {
      return `(${variants.map(v => `"${v}"`).join(' OR ')})`;
    }
    // Prefix wildcard for words >= 5 chars improves morphological recall (e.g. indemnif* -> indemnity/indemnification)
    if (tok.length >= 5 && /^[a-z]+$/.test(tok)) {
      return `("${tok}" OR ${tok}*)`;
    }
    return `"${tok}"`;
  });

  return {
    andExpr: termGroups.join(' AND '),
    orExpr: termGroups.join(' OR '),
  };
}

interface RawRow {
  id: number;
  jurisdiction: string;
  doc_type: string;
  citation: string;
  title: string;
  snippet: string;
  source_url: string;
  source_file: string;
}

/**
 * Search the local Open US Law SQLite FTS5 index (statutes, regulations, AG opinions, constitutions).
 */
export function searchOfflineLaw(
  query: string,
  options: {
    state?: string;
    docType?: string;
    limit?: number;
  } = {},
): OfflineLawResult[] | ConnectorError {
  const dbPath = config.openUsLaw.dbPath;
  if (!existsSync(dbPath)) {
    return {
      error: `Offline Open US Law database not found at ${dbPath}. Run "python C:\\dev\\data\\open-us-law\\sync_open_us_law.py" to build it.`,
    };
  }

  const exprs = buildFtsExpressions(query);
  if (!exprs) {
    return { error: 'Query must contain at least one searchable keyword.' };
  }

  const limit = Math.min(Math.max(options.limit ?? 5, 1), 20);
  let db: Database.Database | null = null;

  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true });

    const runQuery = (matchExpr: string, maxRows: number): RawRow[] => {
      const whereClauses: string[] = ['documents_fts MATCH ?'];
      const params: unknown[] = [matchExpr];

      if (options.state && options.state.trim()) {
        whereClauses.push('d.jurisdiction = ?');
        params.push(options.state.trim().toUpperCase());
      }
      if (options.docType && options.docType.trim()) {
        whereClauses.push('d.doc_type = ?');
        params.push(options.docType.trim().toLowerCase());
      }

      params.push(maxRows);

      const sql = `
        SELECT
          d.id,
          d.jurisdiction,
          d.doc_type,
          d.citation,
          d.title,
          snippet(documents_fts, 2, '[', ']', '...', 32) AS snippet,
          d.source_url,
          d.source_file
        FROM documents_fts
        JOIN documents d ON d.id = documents_fts.rowid
        WHERE ${whereClauses.join(' AND ')}
        ORDER BY bm25(documents_fts, 10.0, 5.0, 1.0)
        LIMIT ?
      `;

      return db!.prepare(sql).all(...params) as RawRow[];
    };

    const seenIds = new Set<number>();
    const combined: RawRow[] = [];

    // Pass 1: High-precision AND match
    for (const row of runQuery(exprs.andExpr, limit)) {
      if (!seenIds.has(row.id)) {
        seenIds.add(row.id);
        combined.push(row);
      }
    }

    // Pass 2: Weighted BM25 OR fallback if Pass 1 didn't fill `limit`
    if (combined.length < limit && exprs.orExpr !== exprs.andExpr) {
      for (const row of runQuery(exprs.orExpr, limit * 2)) {
        if (combined.length >= limit) break;
        if (!seenIds.has(row.id)) {
          seenIds.add(row.id);
          combined.push(row);
        }
      }
    }

    return combined.map(r => ({
      jurisdiction: r.jurisdiction,
      docType: r.doc_type,
      citation: r.citation || '',
      title: r.title || '',
      snippet: r.snippet || '',
      sourceUrl: r.source_url || '',
      sourceFile: r.source_file || '',
    }));
  } catch (err) {
    logger.warn('Offline Open US Law query failed', { error: String(err) });
    return { error: err instanceof Error ? err.message : String(err) };
  } finally {
    if (db) {
      try { db.close(); } catch { /* ignore */ }
    }
  }
}
