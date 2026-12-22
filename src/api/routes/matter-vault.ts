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
  listMatterWorkspaces,
  updateMatterWorkspace,
  createSessionChat,
  listSessionChats,
  renameSessionChat,
  deleteSessionChat,
  listChatMessages,
  listMatterArtifacts,
  createMatterArtifact,
  listMatterTasks,
  createMatterTask,
  updateMatterTask,
} from '../../db/matter-vault.js';

const MATTER_SUBFOLDERS = ['Records', 'Redacted', 'Drafts', 'PII'] as const;

function ensureMatterFolders(rootPath: string): { created: string[]; error?: string } {
  const trimmed = rootPath.trim();
  if (!trimmed) return { created: [] };
  try {
    const resolved = path.resolve(trimmed);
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
    const matter = createMatterWorkspace({
      nickname,
      title: body?.title,
      rootPath: body?.rootPath,
      rootSessionId: body?.rootSessionId ?? null,
      notes: body?.notes,
    });
    const folders = body?.rootPath ? ensureMatterFolders(body.rootPath) : { created: [] };
    return reply.status(201).send({ matter, folders });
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

  // ── Persistent Multi-Chat Threads ───────────────────────────────────
  fastify.get('/api/sessions/:id/chats', async (request) => {
    const { id } = request.params as { id: string };
    return { chats: listSessionChats(id) };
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
    const body = request.body as { title?: string } | undefined;
    const title = (body?.title ?? '').trim();
    if (!title) return reply.status(400).send({ error: 'title is required.' });
    renameSessionChat(chatId, title);
    return { success: true, chatId, title };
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
}
