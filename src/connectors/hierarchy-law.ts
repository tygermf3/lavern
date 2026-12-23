/**
 * Hierarchy Specialist Hub (Tier A) Connector — Zero-egress local SQLite FTS5
 * search across `C:\dev\hierarchy\data\work\index.db` and `db\law\law.db`
 * (plus `civic`, `economy`, etc.), plus opt-in Tier A publish for de-identified
 * legal research findings.
 *
 * Follows `.agents/rules/connector-guidelines.md`:
 *   - Read-only SQLite connections (`readonly: true, fileMustExist: true`)
 *   - Never throws uncaught exceptions — returns typed `ConnectorError`
 *   - Zero network egress on search ($0, <10ms)
 *   - Never touches Tier B (`health`, `estate`) or Tier C (`PII/`)
 */

import Database from 'better-sqlite3';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { config } from '../config.js';
import { createLogger } from '../utils/logger.js';
import type { ConnectorError } from './open-us-law.js';

const logger = createLogger('HIERARCHY-LAW');

export interface HierarchyLawHit {
  entityId: string;
  dbId: string;
  domain: string;
  subDomain: string;
  title: string;
  summary: string;
  sourceUrl: string;
  signalScore: number | null;
  updatedAt: string;
  freshness: string;
}

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'do', 'does', 'for', 'from',
  'how', 'if', 'in', 'into', 'is', 'it', 'its', 'of', 'on', 'or', 'that', 'the',
  'their', 'this', 'to', 'under', 'was', 'were', 'what', 'when', 'where', 'which',
  'who', 'with',
]);

function buildSafeFtsOrQuery(raw: string): string | null {
  const tokens = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .split(/\s+/)
    .filter(t => t.length >= 2 && !STOPWORDS.has(t));
  const unique = Array.from(new Set(tokens)).slice(0, 14);
  if (unique.length === 0) return null;
  return unique.map(t => (t.length >= 5 ? `("${t}" OR ${t}*)` : `"${t}"`)).join(' OR ');
}

function freshnessLabel(updatedAt: string | null | undefined, ttlHours = 168): string {
  if (!updatedAt) return 'UNKNOWN';
  const dt = new Date(updatedAt);
  if (Number.isNaN(dt.getTime())) return 'UNKNOWN';
  const ageHours = Math.max(0, (Date.now() - dt.getTime()) / 3_600_000);
  return ageHours <= ttlHours ? 'FRESH' : `STALE(${Math.round(ageHours)}h)`;
}

function truncate(text: string, max = 340): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

export function searchHierarchyLaw(
  query: string,
  options: {
    domain?: string;
    limit?: number;
  } = {},
): HierarchyLawHit[] | ConnectorError {
  const workDir = config.hierarchy.workDir;
  const indexDbPath = path.join(workDir, 'index.db');
  if (!fs.existsSync(indexDbPath)) {
    return {
      error: `Hierarchy Tier A index.db not found at ${indexDbPath}. Run "uv run hierarchy-cli sync" in C:\\dev\\hierarchy.`,
    };
  }

  const ftsExpr = buildSafeFtsOrQuery(query);
  if (!ftsExpr) {
    return { error: 'Query must contain at least one searchable keyword.' };
  }

  const limit = Math.max(1, Math.min(20, options.limit ?? 6));
  const domainFilter = options.domain?.trim().toLowerCase() || '';

  let indexDb: Database.Database | null = null;
  const domainDbs = new Map<string, Database.Database>();

  try {
    indexDb = new Database(indexDbPath, { readonly: true, fileMustExist: true });

    const regRows = indexDb.prepare(`
      SELECT db_id, file_path FROM db_registry WHERE tier = 'A' AND status = 'active'
    `).all() as Array<{ db_id: string; file_path: string }>;

    const dbPaths = new Map<string, string>();
    for (const r of regRows) {
      if (r.db_id && r.file_path) dbPaths.set(r.db_id, r.file_path);
    }

    const indexRows = domainFilter
      ? (indexDb.prepare(`
          SELECT e.entity_id, e.db_id, e.domain, e.sub_domain, e.title,
                 e.keywords, e.updated_at, bm25(entity_index_fts) AS rank
            FROM entity_index_fts
            JOIN entity_index e ON e.rowid = entity_index_fts.rowid
           WHERE entity_index_fts MATCH ?
             AND e.tier = 'A'
             AND LOWER(e.domain) = ?
           ORDER BY rank ASC, e.updated_at DESC
           LIMIT ?
        `).all(ftsExpr, domainFilter, limit) as Array<Record<string, unknown>>)
      : (indexDb.prepare(`
          SELECT e.entity_id, e.db_id, e.domain, e.sub_domain, e.title,
                 e.keywords, e.updated_at,
                 CASE WHEN e.db_id = 'law' THEN 0 WHEN e.db_id = 'civic' THEN 1 ELSE 2 END AS domain_prio,
                 bm25(entity_index_fts) AS rank
            FROM entity_index_fts
            JOIN entity_index e ON e.rowid = entity_index_fts.rowid
           WHERE entity_index_fts MATCH ?
             AND e.tier = 'A'
           ORDER BY domain_prio ASC, rank ASC, e.updated_at DESC
           LIMIT ?
        `).all(ftsExpr, limit) as Array<Record<string, unknown>>);

    const hits: HierarchyLawHit[] = [];
    for (const row of indexRows) {
      const dbId = String(row.db_id ?? '');
      const entityId = String(row.entity_id ?? '');
      // Hard Tier B exclusion guard
      if (dbId === 'health' || dbId === 'estate') continue;

      let detail: {
        source_reference?: string | null;
        signal_score?: number | null;
        entity_payload?: string | null;
      } | undefined;

      const domPath = dbPaths.get(dbId);
      if (domPath && fs.existsSync(domPath)) {
        try {
          let domConn = domainDbs.get(dbId);
          if (!domConn) {
            domConn = new Database(domPath, { readonly: true, fileMustExist: true });
            domainDbs.set(dbId, domConn);
          }
          detail = domConn.prepare(`
            SELECT source_reference, signal_score, entity_payload
              FROM entities
             WHERE entity_id = ?
             LIMIT 1
          `).get(entityId) as typeof detail;
        } catch {
          // Non-fatal: fall back to index.db fields
        }
      }

      let summary = '';
      if (detail?.entity_payload) {
        try {
          const parsed = JSON.parse(detail.entity_payload) as {
            meat_summary?: string | string[];
            domain_angle?: string;
            summary?: string;
          };
          const raw = parsed.meat_summary ?? parsed.domain_angle ?? parsed.summary ?? '';
          summary = Array.isArray(raw) ? truncate(raw.slice(0, 3).join(' | ')) : truncate(String(raw));
        } catch {
          summary = '';
        }
      }
      if (!summary && row.keywords) {
        summary = truncate(`Keywords: ${String(row.keywords)}`);
      }

      const updatedAt = String(row.updated_at ?? '');
      hits.push({
        entityId,
        dbId,
        domain: String(row.domain ?? dbId),
        subDomain: String(row.sub_domain ?? ''),
        title: String(row.title ?? entityId),
        summary,
        sourceUrl: String(detail?.source_reference ?? ''),
        signalScore: typeof detail?.signal_score === 'number' ? detail.signal_score : null,
        updatedAt,
        freshness: freshnessLabel(updatedAt, dbId === 'law' ? 24 * 30 : 24 * 7),
      });
    }

    return hits;
  } catch (err) {
    logger.warn('Hierarchy Tier A search failed', { error: String(err) });
    return { error: err instanceof Error ? err.message : String(err) };
  } finally {
    for (const conn of domainDbs.values()) {
      try { conn.close(); } catch { /* ignore */ }
    }
    if (indexDb) {
      try { indexDb.close(); } catch { /* ignore */ }
    }
  }
}

/**
 * Optional Tier A publish helper — strictly opt-in (`LAVERN_HIERARCHY_PUBLISH_ENABLED=true`).
 * Publishes de-identified legal authority research to `db_id='law'` via `POST /api/ingest`.
 */
export async function publishDeidentifiedResearchToHierarchy(input: {
  title: string;
  subDomain?: string;
  summary: string;
  canonicalUrl?: string;
  tags?: string[];
}): Promise<{ published: boolean; reason?: string }> {
  if (!config.hierarchy.publishEnabled) {
    return { published: false, reason: 'LAVERN_HIERARCHY_PUBLISH_ENABLED is false' };
  }
  const apiKey = config.hierarchy.adminApiKey.trim();
  if (!apiKey) {
    return { published: false, reason: 'HIERARCHY_ADMIN_API_KEY is not set' };
  }
  try {
    const res = await fetch(`${config.hierarchy.workerUrl.replace(/\/+$/, '')}/api/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        auto_route: false,
        domain: 'law',
        sub_domain: input.subDomain ?? 'legal_research',
        title: input.title,
        canonical_url: input.canonicalUrl ?? `lavern://research/${Date.now()}`,
        raw_text: input.summary,
        tags: input.tags ?? ['lavern'],
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      return { published: false, reason: `Hierarchy Worker returned HTTP ${res.status}` };
    }
    return { published: true };
  } catch (err) {
    return { published: false, reason: err instanceof Error ? err.message : String(err) };
  }
}
