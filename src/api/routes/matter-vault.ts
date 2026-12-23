/**
 * Matter Vault Routes — API endpoints for the v23 hierarchy tables:
 *   - GET/POST/PATCH  /api/matter-vault               (workspaces + auto-created folders)
 *   - GET/POST        /api/matter-vault/:id/artifacts (standalone deliverables)
 *   - GET/POST        /api/matter-vault/:id/tasks     (checklist / deadlines)
 *   - PATCH           /api/matter-vault/tasks/:taskId (update due/received/completed)
 *   - GET/POST        /api/sessions/:id/chats         (persistent multi-chat threads)
 *   - PATCH/DELETE    /api/chats/:chatId              (rename / delete thread)
 *   - GET             /api/chats/:chatId/messages     (load thread messages)
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  createMatterWorkspace,
  getMatterWorkspace,
  getMatterWorkspaceBySession,
  listMatterWorkspaces,
  updateMatterWorkspace,
  createSessionChat,
  listSessionChats,
  renameSessionChat,
  setSessionChatArchived,
  deleteSessionChat,
  addChatMessage,
  listChatMessages,
  listMatterArtifacts,
  createMatterArtifact,
  listMatterTasks,
  createMatterTask,
  updateMatterTask,
} from '../../db/matter-vault.js';
import { getArchivedSessionById, updateArchiveLineage } from '../../db/database.js';

const MATTER_SUBFOLDERS = ['Records', 'Redacted', 'Drafts', 'PII'] as const;

const BLOCKED_PATH_SEGMENTS = new Set([
  'windows', 'system32', 'program files', 'program files (x86)', 'programdata',
  'etc', 'proc', 'sys', 'var', '.ssh', '.gnupg', '.aws', '.git', 'pii',
]);

/**
 * Validate that a user-supplied matter folder path is non-empty, free of null
 * bytes, not a root drive (`C:\` or `/`), not inside OS/credential/PII folders,
 * and within `LAVERN_MATTER_VAULT_ROOTS` (semicolon/comma-separated) when set.
 */
export function validateMatterFolderPath(rawPath: string): { ok: true; resolved: string } | { ok: false; error: string } {
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes('\0')) {
    return { ok: false, error: 'Invalid folder path.' };
  }
  const resolved = path.resolve(trimmed);
  const parsed = path.parse(resolved);
  if (resolved === parsed.root) {
    return { ok: false, error: 'Cannot use filesystem root as a matter folder.' };
  }
  const segments = resolved
    .slice(parsed.root.length)
    .split(/[\\/]+/)
    .map(s => s.toLowerCase())
    .filter(Boolean);
  if (segments.some(seg => BLOCKED_PATH_SEGMENTS.has(seg))) {
    return { ok: false, error: 'Folder path points to a restricted system, credential, or PII directory.' };
  }

  const allowRootsRaw = (process.env.LAVERN_MATTER_VAULT_ROOTS ?? '').trim();
  if (allowRootsRaw) {
    const allowedRoots = allowRootsRaw
      .split(/[;,]/)
      .map(s => s.trim())
      .filter(Boolean)
      .map(r => path.resolve(r));
    const insideAllowed = allowedRoots.some(
      root => resolved === root || resolved.toLowerCase().startsWith((root + path.sep).toLowerCase()),
    );
    if (!insideAllowed) {
      return { ok: false, error: 'Folder path is outside configured LAVERN_MATTER_VAULT_ROOTS.' };
    }
  }

  return { ok: true, resolved };
}

function ensureMatterFolders(rootPath: string): { created: string[]; error?: string } {
  const trimmed = rootPath.trim();
  if (!trimmed) return { created: [] };
  const check = validateMatterFolderPath(trimmed);
  if (!check.ok) return { created: [], error: check.error };
  try {
    const resolved = check.resolved;
    const created: string[] = [];
    for (const sub of MATTER_SUBFOLDERS) {
      const dir = path.join(resolved, sub);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
        created.push(dir);
      }
    }
    return { created };
  } catch (err) {
    return { created: [], error: err instanceof Error ? err.message : String(err) };
  }
}

export function registerMatterVaultRoutes(fastify: FastifyInstance): void {
  // ── Matter Workspaces ───────────────────────────────────────────────
  fastify.get('/api/matter-vault', async () => {
    return { matters: listMatterWorkspaces() };
  });

  fastify.get('/api/matter-vault/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const matter = getMatterWorkspace(id);
    if (!matter) return reply.status(404).send({ error: `Matter not found: ${id}` });
    return { matter };
  });

  fastify.post('/api/matter-vault', async (request, reply) => {
    const body = request.body as {
      nickname?: string;
      title?: string;
      rootPath?: string;
      rootSessionId?: string;
      notes?: string;
    } | undefined;
    const nickname = (body?.nickname ?? '').trim();
    if (!nickname || nickname.length > 120) {
      return reply.status(400).send({ error: 'nickname is required (1–120 characters).' });
    }
    if (body?.rootPath?.trim()) {
      const check = validateMatterFolderPath(body.rootPath);
      if (!check.ok) return reply.status(400).send({ error: check.error });
    }
    const matter = createMatterWorkspace({
      nickname,
      title: body?.title,
      rootPath: body?.rootPath,
      rootSessionId: body?.rootSessionId ?? null,
      notes: body?.notes,
    });
    if (body?.rootSessionId) {
      try {
        updateArchiveLineage(body.rootSessionId, { matterWorkspaceId: matter.id });
      } catch { /* non-fatal */ }
    }
    const folders = body?.rootPath ? ensureMatterFolders(body.rootPath) : { created: [] };
    return reply.status(201).send({ matter, folders });
  });

  // Resolve + list Matter Workspaces for a given session
  fastify.get('/api/sessions/:id/matter-vault', async (request) => {
    const { id } = request.params as { id: string };
    const archived = getArchivedSessionById(id);
    const linkedId = archived?.matter_workspace_id ?? getMatterWorkspaceBySession(id)?.id ?? null;
    const linked = linkedId ? (getMatterWorkspace(linkedId) ?? null) : null;
    return { linked, matters: listMatterWorkspaces() };
  });

  // Link an existing Matter Workspace to a session
  fastify.post('/api/sessions/:id/matter-vault/link', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = request.body as { matterId?: string | null } | undefined;
    const matterId = body?.matterId?.trim() || null;
    if (matterId) {
      const existing = getMatterWorkspace(matterId);
      if (!existing) return reply.status(404).send({ error: `Matter not found: ${matterId}` });
      if (!existing.root_session_id) {
        updateMatterWorkspace(matterId, { rootSessionId: id });
      }
      try {
        updateArchiveLineage(id, { matterWorkspaceId: matterId });
      } catch { /* non-fatal */ }
      return { linked: getMatterWorkspace(matterId) ?? existing };
    }
    return { linked: null };
  });

  fastify.patch('/api/matter-vault/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = request.body as {
      nickname?: string;
      title?: string;
      rootPath?: string;
      rootSessionId?: string | null;
      status?: string;
      notes?: string;
    } | undefined;
    if (body?.rootPath?.trim()) {
      const check = validateMatterFolderPath(body.rootPath);
      if (!check.ok) return reply.status(400).send({ error: check.error });
    }
    const updated = updateMatterWorkspace(id, body ?? {});
    if (!updated) return reply.status(404).send({ error: `Matter not found: ${id}` });
    const folders = body?.rootPath ? ensureMatterFolders(body.rootPath) : undefined;
    return { matter: updated, ...(folders ? { folders } : {}) };
  });

  // ── Standalone Artifacts ────────────────────────────────────────────
  fastify.get('/api/matter-vault/:id/artifacts', async (request) => {
    const { id } = request.params as { id: string };
    return { artifacts: listMatterArtifacts({ matterId: id }) };
  });

  fastify.post('/api/matter-vault/:id/artifacts', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = request.body as {
      sessionId?: string;
      name?: string;
      topic?: string;
      filePath?: string;
      folderPath?: string;
      status?: string;
      verified?: boolean;
      summary?: Record<string, unknown>;
    } | undefined;
    if (!body?.name?.trim() || !body?.sessionId?.trim()) {
      return reply.status(400).send({ error: 'name and sessionId are required.' });
    }
    const artifact = createMatterArtifact({
      matterId: id,
      sessionId: body.sessionId.trim(),
      name: body.name.trim(),
      topic: body.topic,
      filePath: body.filePath,
      folderPath: body.folderPath,
      status: body.status,
      verified: body.verified,
      summary: body.summary,
    });
    return reply.status(201).send({ artifact });
  });

  // ── Tasks & Deadlines ───────────────────────────────────────────────
  fastify.get('/api/matter-vault/:id/tasks', async (request) => {
    const { id } = request.params as { id: string };
    return { tasks: listMatterTasks({ matterId: id }) };
  });

  fastify.post('/api/matter-vault/:id/tasks', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = request.body as {
      title?: string;
      dueDate?: string | null;
      receivedDate?: string | null;
      sessionId?: string | null;
      artifactId?: string | null;
      notes?: string;
    } | undefined;
    if (!body?.title?.trim()) {
      return reply.status(400).send({ error: 'title is required.' });
    }
    const task = createMatterTask({
      matterId: id,
      title: body.title.trim(),
      dueDate: body.dueDate ?? null,
      receivedDate: body.receivedDate ?? null,
      sessionId: body.sessionId ?? null,
      artifactId: body.artifactId ?? null,
      notes: body.notes,
    });
    return reply.status(201).send({ task });
  });

  fastify.patch('/api/matter-vault/tasks/:taskId', async (request, reply) => {
    const { taskId } = request.params as { taskId: string };
    const body = request.body as {
      title?: string;
      dueDate?: string | null;
      receivedDate?: string | null;
      completed?: boolean;
      notes?: string;
    } | undefined;
    const task = updateMatterTask(taskId, body ?? {});
    if (!task) return reply.status(404).send({ error: `Task not found: ${taskId}` });
    return { task };
  });

  // ── Export Matter Tasks as Outlook-compatible .ics ──────────────────
  fastify.get('/api/matter-vault/:id/tasks/export.ics', async (request, reply) => {
    const { id } = request.params as { id: string };
    const matter = getMatterWorkspace(id);
    const tasks = listMatterTasks({ matterId: id }).filter(t => !t.completed && t.due_date);
    const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, '\\$&');
    const toIcsDate = (d: string) => d.replace(/[^0-9]/g, '').slice(0, 8);
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Lavern//Matter Tasks//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
    ];
    for (const t of tasks) {
      const dt = toIcsDate(t.due_date!);
      if (dt.length !== 8) continue;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${t.outlook_uid ?? `${t.id}@lavern.local`}`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${dt}`,
        `SUMMARY:${esc(`${matter ? `[${matter.nickname}] ` : ''}${t.title}`)}`,
        ...(t.notes ? [`DESCRIPTION:${esc(t.notes)}`] : []),
        'BEGIN:VALARM',
        'TRIGGER:-P1D',
        'ACTION:DISPLAY',
        `DESCRIPTION:${esc(t.title)}`,
        'END:VALARM',
        'END:VEVENT',
      );
    }
    lines.push('END:VCALENDAR', '');
    reply.header('Content-Type', 'text/calendar; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="lavern-tasks-${id}.ics"`);
    return reply.send(lines.join('\r\n'));
  });

  // ── Persistent Multi-Chat Threads ───────────────────────────────────
  fastify.get('/api/sessions/:id/chats', async (request) => {
    const { id } = request.params as { id: string };
    const { includeArchived } = (request.query ?? {}) as { includeArchived?: string };
    return { chats: listSessionChats(id, includeArchived === '1' || includeArchived === 'true') };
  });

  fastify.post('/api/sessions/:id/chats', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = request.body as { title?: string; matterId?: string | null } | undefined;
    const chat = createSessionChat({
      sessionId: id,
      matterId: body?.matterId ?? null,
      title: body?.title ?? 'New Chat',
    });
    return reply.status(201).send({ chat });
  });

  fastify.patch('/api/chats/:chatId', async (request, reply) => {
    const { chatId } = request.params as { chatId: string };
    const body = request.body as { title?: string; archived?: boolean } | undefined;
    const hasTitle = typeof body?.title === 'string';
    const hasArchived = typeof body?.archived === 'boolean';
    if (!hasTitle && !hasArchived) {
      return reply.status(400).send({ error: 'title or archived is required.' });
    }
    if (hasTitle) {
      const title = (body?.title ?? '').trim();
      if (!title) return reply.status(400).send({ error: 'title cannot be empty.' });
      renameSessionChat(chatId, title);
    }
    if (hasArchived) {
      setSessionChatArchived(chatId, Boolean(body?.archived));
    }
    return {
      success: true,
      chatId,
      ...(hasTitle ? { title: (body?.title ?? '').trim() } : {}),
      ...(hasArchived ? { archived: Boolean(body?.archived) } : {}),
    };
  });

  fastify.delete('/api/chats/:chatId', async (request) => {
    const { chatId } = request.params as { chatId: string };
    deleteSessionChat(chatId);
    return { success: true, chatId };
  });

  fastify.get('/api/chats/:chatId/messages', async (request) => {
    const { chatId } = request.params as { chatId: string };
    return { messages: listChatMessages(chatId) };
  });

  fastify.post('/api/chats/:chatId/messages', async (request, reply) => {
    const { chatId } = request.params as { chatId: string };
    const body = request.body as {
      messages?: { role: 'user' | 'assistant'; content: string }[];
    } | undefined;
    const items = Array.isArray(body?.messages) ? body.messages : [];
    const valid = items.filter(
      (m): m is { role: 'user' | 'assistant'; content: string } =>
        m != null &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string' &&
        m.content.trim().length > 0 &&
        m.content.length <= 50_000,
    );
    if (valid.length === 0) {
      return reply.status(400).send({ error: 'messages array with at least one valid user/assistant entry is required.' });
    }
    const saved = valid.map(m => addChatMessage({ chatId, role: m.role, content: m.content }));
    return reply.status(201).send({ saved: saved.length, messages: saved });
  });
}
