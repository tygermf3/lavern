/**
 * Offline Open US Law Connector — 100% local, zero-egress SQLite FTS5 search
 * over downloaded Vaquill Open US Law Parquet snapshots (CC BY-NC 4.0).
 *
 * Default DB path: C:\dev\data\open-us-law\open_us_law.sqlite
 * Synced/expanded via: C:\dev\data\open-us-law\sync_open_us_law.py
 *
 * Because this runs strictly against a local file on disk, zero client data
 * leaves the machine — safe to use even in air-gapped local privilege mode.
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

function sanitizeFtsQuery(raw: string): string {
  // Keep alphanumeric words and join with spaces; wrap tokens to avoid FTS5 syntax errors on §, -, :
  const tokens = raw
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 2);
  if (tokens.length === 0) return '';
  return tokens.map(t => `"${t}"`).join(' ');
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

  const ftsQuery = sanitizeFtsQuery(query);
  if (!ftsQuery) {
    return { error: 'Query must contain at least one searchable keyword.' };
  }

  const limit = Math.min(Math.max(options.limit ?? 5, 1), 20);
  let db: Database.Database | null = null;

  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true });

    const whereClauses: string[] = ['documents_fts MATCH ?'];
    const params: unknown[] = [ftsQuery];

    if (options.state && options.state.trim()) {
      whereClauses.push('d.jurisdiction = ?');
      params.push(options.state.trim().toUpperCase());
    }
    if (options.docType && options.docType.trim()) {
      whereClauses.push('d.doc_type = ?');
      params.push(options.docType.trim().toLowerCase());
    }

    params.push(limit);

    const sql = `
      SELECT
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
      ORDER BY bm25(documents_fts)
      LIMIT ?
    `;

    const rows = db.prepare(sql).all(...params) as Array<{
      jurisdiction: string;
      doc_type: string;
      citation: string;
      title: string;
      snippet: string;
      source_url: string;
      source_file: string;
    }>;

    return rows.map(r => ({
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
