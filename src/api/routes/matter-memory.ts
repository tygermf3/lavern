/**
 * Matter Working Memory Routes — Per-matter FTS5 document index & Living Ledger.
 *
 *   - GET    /api/sessions/:id/memory/docs          — list indexed docs + stats
 *   - POST   /api/sessions/:id/memory/docs          — index a document into FTS5
 *   - POST   /api/sessions/:id/memory/ingest-folder — ingest Records/ & Redacted/ (skips PII/)
 *   - DELETE /api/memory/docs/:docId                — remove an indexed document
 *   - GET    /api/sessions/:id/memory/search        — BM25 FTS5 search (?q=...&limit=8)
 *   - GET    /api/sessions/:id/memory/ledger        — get live MATTER_LEDGER.md (?sync=1 writes disk)
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  indexMatterDocument,
  listMatterMemoryDocs,
  deleteMatterMemoryDoc,
  searchMatterMemory,
  buildMatterLedgerMarkdown,
  syncMatterLedgerFile,
} from '../../db/matter-memory.js';
import { getMatterWorkspace } from '../../db/matter-vault.js';
import { validateMatterFolderPath } from './matter-vault.js';
import { parseDocument } from '../../documents/parser.js';
import { searchHierarchyLaw } from '../../connectors/hierarchy-law.js';
import { isConnectorError } from '../../connectors/open-us-law.js';

const RICH_DOC_EXTS = new Set(['.pdf', '.docx', '.doc', '.rtf', '.html', '.htm']);
const PLAIN_TEXT_EXTS = new Set(['.md', '.txt', '.json', '.csv', '.log']);
const INGESTABLE_EXTS = new Set([...RICH_DOC_EXTS, ...PLAIN_TEXT_EXTS]);
// 0 = unlimited; default 10 MB per file matching SHEM_MAX_UPLOAD_BYTES
const MAX_INGEST_BYTES = (() => {
  const raw = process.env.LAVERN_MAX_INGEST_BYTES;
  if (raw === undefined || raw === '') return 10 * 1024 * 1024;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 10 * 1024 * 1024;
})();
// 0 = unlimited; configurable via LAVERN_MAX_INGEST_FILES env var or per-request maxFiles
const DEFAULT_MAX_INGEST_FILES = (() => {
  const raw = process.env.LAVERN_MAX_INGEST_FILES;
  if (raw === undefined || raw === '') return 1000;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 1000;
})();

function collectIngestableFiles(rootDir: string, out: string[], maxFiles: number): void {
  if (maxFiles > 0 && out.length >= maxFiles) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (maxFiles > 0 && out.length >= maxFiles) break;
    const full = path.join(rootDir, entry.name);
    // Hard security boundary: never ingest PII/ folders
    if (entry.isDirectory()) {
      if (entry.name.toLowerCase() === 'pii') continue;
      collectIngestableFiles(full, out, maxFiles);
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    if (!INGESTABLE_EXTS.has(ext)) continue;
    try {
      const stat = fs.statSync(full);
      if (stat.size > 0 && (MAX_INGEST_BYTES === 0 || stat.size <= MAX_INGEST_BYTES)) out.push(full);
    } catch {
      // Skip unreadable files
    }
  }
}

export function registerMatterMemoryRoutes(fastify: FastifyInstance): void {
  fastify.get('/api/sessions/:id/memory/docs', async (request) => {
    const { id } = request.params as { id: string };
    const { matterId } = (request.query ?? {}) as { matterId?: string };
    const docs = listMatterMemoryDocs({ sessionId: id, matterId });
    return {
      docs,
      stats: {
        docCount: docs.length,
        chunkCount: docs.reduce((s, d) => s + d.chunk_count, 0),
        charCount: docs.reduce((s, d) => s + d.char_count, 0),
      },
    };
  });

  fastify.post('/api/sessions/:id/memory/docs', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = request.body as {
      title?: string;
      content?: string;
      docType?: string;
      sourcePath?: string;
      summary?: string;
      matterId?: string | null;
    } | undefined;

    const title = (body?.title ?? '').trim();
    const content = typeof body?.content === 'string' ? body.content : '';
    if (!title || !content.trim()) {
      return reply.status(400).send({ error: 'title and content are required.' });
    }
    if (content.length > 5_000_000) {
      return reply.status(400).send({ error: 'content exceeds 5,000,000 character limit.' });
    }

    const result = indexMatterDocument({
      sessionId: id,
      matterId: body?.matterId ?? null,
      title,
      content,
      docType: body?.docType ?? 'record',
      sourcePath: body?.sourcePath ?? '',
      summary: body?.summary ?? '',
    });

    if (body?.matterId) {
      syncMatterLedgerFile({ sessionId: id, matterId: body.matterId });
    }

    return reply.status(result.deduplicated ? 200 : 201).send(result);
  });

  fastify.post('/api/sessions/:id/memory/ingest-folder', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = request.body as { matterId?: string; folderPath?: string; maxFiles?: number } | undefined;
    const maxFiles = typeof body?.maxFiles === 'number' && Number.isFinite(body.maxFiles) && body.maxFiles >= 0
      ? Math.floor(body.maxFiles)
      : DEFAULT_MAX_INGEST_FILES;
    const matterId = body?.matterId?.trim() || null;
    const matter = matterId ? getMatterWorkspace(matterId) : undefined;
    const baseRoot = (body?.folderPath ?? matter?.root_path ?? '').trim();

    if (!baseRoot) {
      return reply.status(400).send({ error: 'matterId (with root_path) or folderPath is required.' });
    }

    const pathCheck = validateMatterFolderPath(baseRoot);
    if (!pathCheck.ok) {
      return reply.status(400).send({ error: pathCheck.error });
    }
    const resolved = pathCheck.resolved;
    if (!fs.existsSync(resolved)) {
      return reply.status(404).send({ error: `Folder not found: ${resolved}` });
    }

    // Prefer Records/, Redacted/, Drafts/ if any exist; otherwise scan baseRoot (still skipping PII/)
    const candidateDirs = ['Records', 'Redacted', 'Drafts']
      .map(sub => path.join(resolved, sub))
      .filter(dir => fs.existsSync(dir));
    const scanRoots = candidateDirs.length > 0 ? candidateDirs : [resolved];

    const files: string[] = [];
    for (const dir of scanRoots) collectIngestableFiles(dir, files, maxFiles);

    let indexed = 0;
    let deduplicated = 0;
    let skipped = 0;
    for (const filePath of files) {
      try {
        const baseName = path.basename(filePath);
        const ext = path.extname(baseName).toLowerCase();
        const buf = fs.readFileSync(filePath);
        let content = '';
        if (RICH_DOC_EXTS.has(ext)) {
          const parsed = await parseDocument(buf, baseName, '');
          content = parsed.fullText ?? '';
        } else {
          content = buf.toString('utf8');
        }
        if (!content.trim()) {
          skipped++;
          continue;
        }
        const lowerPath = filePath.toLowerCase();
        const isRedexBundle = /-rd\.md$/i.test(baseName) || /-rd_visuals/i.test(baseName);
        const docType = isRedexBundle
          ? 'redacted-bundle'
          : lowerPath.includes(`${path.sep}redacted${path.sep}`)
            ? 'redacted'
            : lowerPath.includes(`${path.sep}drafts${path.sep}`)
              ? 'draft'
              : 'record';
        const res = indexMatterDocument({
          sessionId: id,
          matterId,
          title: baseName,
          content,
          docType,
          sourcePath: filePath,
        });
        if (res.deduplicated) deduplicated++;
        else indexed++;
      } catch {
        skipped++;
      }
    }

    const ledger = syncMatterLedgerFile({ sessionId: id, matterId });
    return reply.send({
      scanned: files.length,
      indexed,
      deduplicated,
      skipped,
      ledgerWritten: ledger.written,
      ...(ledger.path ? { ledgerPath: ledger.path } : {}),
    });
  });

  fastify.delete('/api/memory/docs/:docId', async (request, reply) => {
    const { docId } = request.params as { docId: string };
    const deleted = deleteMatterMemoryDoc(docId);
    if (!deleted) return reply.status(404).send({ error: `Memory document not found: ${docId}` });
    return { success: true, docId };
  });

  fastify.get('/api/sessions/:id/memory/search', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { q, matterId, limit, includeHierarchy } = (request.query ?? {}) as {
      q?: string;
      matterId?: string;
      limit?: string;
      includeHierarchy?: string;
    };
    const query = (q ?? '').trim();
    if (!query) return reply.status(400).send({ error: 'q query parameter is required.' });
    const parsedLimit = limit ? Number.parseInt(limit, 10) : 8;
    const effectiveLimit = Number.isFinite(parsedLimit) ? parsedLimit : 8;
    const hits = searchMatterMemory({
      sessionId: id,
      matterId: matterId ?? null,
      query,
      limit: effectiveLimit,
    });
    let hierarchyHits: unknown[] | undefined;
    if (includeHierarchy === '1' || includeHierarchy === 'true') {
      const hRes = searchHierarchyLaw(query, { limit: Math.min(6, effectiveLimit) });
      hierarchyHits = isConnectorError(hRes) ? [] : hRes;
    }
    return {
      query,
      count: hits.length,
      hits,
      ...(hierarchyHits !== undefined ? { hierarchyHits } : {}),
    };
  });

  fastify.get('/api/sessions/:id/memory/ledger', async (request) => {
    const { id } = request.params as { id: string };
    const { matterId, sync } = (request.query ?? {}) as { matterId?: string; sync?: string };
    if (sync === '1' || sync === 'true') {
      const result = syncMatterLedgerFile({ sessionId: id, matterId: matterId ?? null });
      return result;
    }
    return {
      written: false,
      markdown: buildMatterLedgerMarkdown({ sessionId: id, matterId: matterId ?? null }),
    };
  });
}
