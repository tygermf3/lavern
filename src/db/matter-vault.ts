/**
 * Matter Vault — Typed CRUD helpers for the v23 hierarchy tables.
 *
 * Tables (created idempotently in database.ts runMigrations):
 *   - matters_workspace      (per-matter nickname, root disk path, status)
 *   - session_chats          (persistent multi-chat threads per session/matter)
 *   - session_chat_messages  (messages + tool calls + verified citations)
 *   - session_revisions      (persistent versioned deliverables)
 *   - matter_artifacts       (standalone descriptively named deliverables)
 *   - matter_tasks           (checklist/deadlines + received date + Outlook UID)
 */

import * as crypto from 'node:crypto';
import { getDb } from './database.js';

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

// ── Types ────────────────────────────────────────────────────────────────

export interface MatterWorkspaceRow {
  id: string;
  nickname: string;
  title: string;
  root_path: string;
  root_session_id: string | null;
  status: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface SessionChatRow {
  id: string;
  session_id: string;
  matter_id: string | null;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface SessionChatMessageRow {
  id: string;
  chat_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  tool_calls_json: string;
  citations_json: string;
  created_at: string;
}

export interface SessionRevisionRow {
  id: string;
  session_id: string;
  version: number;
  label: string;
  document: string;
  instructions: string;
  cost_usd: number;
  created_at: string;
}

export interface MatterArtifactRow {
  id: string;
  matter_id: string | null;
  session_id: string;
  name: string;
  topic: string;
  file_path: string;
  folder_path: string;
  status: string;
  verified: number;
  summary_json: string;
  created_at: string;
}

export interface MatterTaskRow {
  id: string;
  matter_id: string | null;
  session_id: string | null;
  artifact_id: string | null;
  title: string;
  due_date: string | null;
  received_date: string | null;
  completed: number;
  notes: string;
  outlook_uid: string | null;
  created_at: string;
  updated_at: string;
}

// ── Matters Workspace ────────────────────────────────────────────────────

export function createMatterWorkspace(input: {
  id?: string;
  nickname: string;
  title?: string;
  rootPath?: string;
  rootSessionId?: string | null;
  notes?: string;
}): MatterWorkspaceRow {
  const db = getDb();
  const id = input.id ?? makeId('matter');
  const now = nowIso();
  db.prepare(`
    INSERT INTO matters_workspace (id, nickname, title, root_path, root_session_id, status, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)
  `).run(id, input.nickname.trim(), (input.title ?? '').trim(), (input.rootPath ?? '').trim(), input.rootSessionId ?? null, (input.notes ?? '').trim(), now, now);
  return getMatterWorkspace(id)!;
}

export function getMatterWorkspace(id: string): MatterWorkspaceRow | undefined {
  return getDb().prepare(`SELECT * FROM matters_workspace WHERE id = ?`).get(id) as MatterWorkspaceRow | undefined;
}

export function getMatterWorkspaceBySession(sessionId: string): MatterWorkspaceRow | undefined {
  const db = getDb();
  const byRoot = db.prepare(`SELECT * FROM matters_workspace WHERE root_session_id = ? ORDER BY updated_at DESC LIMIT 1`).get(sessionId) as MatterWorkspaceRow | undefined;
  if (byRoot) return byRoot;
  const byChat = db.prepare(`
    SELECT mw.*
      FROM session_chats sc
      JOIN matters_workspace mw ON mw.id = sc.matter_id
     WHERE sc.session_id = ? AND sc.matter_id IS NOT NULL
     ORDER BY sc.updated_at DESC
     LIMIT 1
  `).get(sessionId) as MatterWorkspaceRow | undefined;
  return byChat;
}

export function listMatterWorkspaces(): MatterWorkspaceRow[] {
  return getDb().prepare(`SELECT * FROM matters_workspace ORDER BY updated_at DESC`).all() as MatterWorkspaceRow[];
}

export function updateMatterWorkspace(id: string, patch: Partial<{
  nickname: string;
  title: string;
  rootPath: string;
  rootSessionId: string | null;
  status: string;
  notes: string;
}>): MatterWorkspaceRow | undefined {
  const existing = getMatterWorkspace(id);
  if (!existing) return undefined;
  const now = nowIso();
  getDb().prepare(`
    UPDATE matters_workspace
       SET nickname = ?, title = ?, root_path = ?, root_session_id = ?, status = ?, notes = ?, updated_at = ?
     WHERE id = ?
  `).run(
    patch.nickname !== undefined ? patch.nickname.trim() : existing.nickname,
    patch.title !== undefined ? patch.title.trim() : existing.title,
    patch.rootPath !== undefined ? patch.rootPath.trim() : existing.root_path,
    patch.rootSessionId !== undefined ? patch.rootSessionId : existing.root_session_id,
    patch.status !== undefined ? patch.status : existing.status,
    patch.notes !== undefined ? patch.notes : existing.notes,
    now,
    id,
  );
  return getMatterWorkspace(id);
}

// ── Persistent Session Chats ─────────────────────────────────────────────

export function createSessionChat(input: {
  sessionId: string;
  matterId?: string | null;
  title?: string;
}): SessionChatRow {
  const id = makeId('chat');
  const now = nowIso();
  getDb().prepare(`
    INSERT INTO session_chats (id, session_id, matter_id, title, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, input.sessionId, input.matterId ?? null, (input.title ?? 'New Chat').trim(), now, now);
  return getDb().prepare(`SELECT * FROM session_chats WHERE id = ?`).get(id) as SessionChatRow;
}

let archivedColumnReady = false;
function ensureArchivedColumn(): void {
  if (archivedColumnReady) return;
  try {
    const cols = getDb().prepare(`PRAGMA table_info(session_chats)`).all() as { name: string }[];
    if (!cols.some(c => c.name === 'archived')) {
      getDb().prepare(`ALTER TABLE session_chats ADD COLUMN archived INTEGER NOT NULL DEFAULT 0`).run();
    }
    archivedColumnReady = true;
  } catch {
    // Non-fatal — retry next call
  }
}

export function listSessionChats(sessionId: string, includeArchived = false): SessionChatRow[] {
  ensureArchivedColumn();
  if (includeArchived) {
    return getDb().prepare(`
      SELECT * FROM session_chats WHERE session_id = ? ORDER BY archived ASC, updated_at DESC
    `).all(sessionId) as SessionChatRow[];
  }
  return getDb().prepare(`
    SELECT * FROM session_chats WHERE session_id = ? AND COALESCE(archived, 0) = 0 ORDER BY updated_at DESC
  `).all(sessionId) as SessionChatRow[];
}

export function setSessionChatArchived(chatId: string, archived: boolean): void {
  ensureArchivedColumn();
  getDb().prepare(`UPDATE session_chats SET archived = ?, updated_at = ? WHERE id = ?`)
    .run(archived ? 1 : 0, nowIso(), chatId);
}

export function renameSessionChat(chatId: string, title: string): void {
  getDb().prepare(`UPDATE session_chats SET title = ?, updated_at = ? WHERE id = ?`)
    .run(title.trim(), nowIso(), chatId);
}

export function deleteSessionChat(chatId: string): void {
  getDb().prepare(`DELETE FROM session_chats WHERE id = ?`).run(chatId);
}

export function addChatMessage(input: {
  chatId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  toolCalls?: unknown[];
  citations?: unknown[];
}): SessionChatMessageRow {
  const id = makeId('msg');
  const now = nowIso();
  const db = getDb();
  db.prepare(`
    INSERT INTO session_chat_messages (id, chat_id, role, content, tool_calls_json, citations_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.chatId,
    input.role,
    input.content,
    JSON.stringify(input.toolCalls ?? []),
    JSON.stringify(input.citations ?? []),
    now,
  );
  db.prepare(`UPDATE session_chats SET updated_at = ? WHERE id = ?`).run(now, input.chatId);
  return db.prepare(`SELECT * FROM session_chat_messages WHERE id = ?`).get(id) as SessionChatMessageRow;
}

export function listChatMessages(chatId: string): SessionChatMessageRow[] {
  return getDb().prepare(`
    SELECT * FROM session_chat_messages WHERE chat_id = ? ORDER BY created_at ASC
  `).all(chatId) as SessionChatMessageRow[];
}

// ── Persistent Session Revisions ─────────────────────────────────────────

export function saveSessionRevision(input: {
  sessionId: string;
  version: number;
  label?: string;
  document: string;
  instructions?: string;
  costUsd?: number;
}): SessionRevisionRow {
  const id = makeId('rev');
  const now = nowIso();
  getDb().prepare(`
    INSERT INTO session_revisions (id, session_id, version, label, document, instructions, cost_usd, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(session_id, version) DO UPDATE SET
      label = excluded.label,
      document = excluded.document,
      instructions = excluded.instructions,
      cost_usd = excluded.cost_usd
  `).run(id, input.sessionId, input.version, (input.label ?? '').trim(), input.document, input.instructions ?? '', input.costUsd ?? 0, now);
  return getDb().prepare(`SELECT * FROM session_revisions WHERE session_id = ? AND version = ?`).get(input.sessionId, input.version) as SessionRevisionRow;
}

export function listSessionRevisions(sessionId: string): SessionRevisionRow[] {
  return getDb().prepare(`
    SELECT * FROM session_revisions WHERE session_id = ? ORDER BY version ASC
  `).all(sessionId) as SessionRevisionRow[];
}

// ── Matter Artifacts (Standalone Deliverables) ───────────────────────────

export function createMatterArtifact(input: {
  matterId?: string | null;
  sessionId: string;
  name: string;
  topic?: string;
  filePath?: string;
  folderPath?: string;
  status?: string;
  verified?: boolean;
  summary?: Record<string, unknown>;
}): MatterArtifactRow {
  const id = makeId('art');
  const now = nowIso();
  getDb().prepare(`
    INSERT INTO matter_artifacts (id, matter_id, session_id, name, topic, file_path, folder_path, status, verified, summary_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.matterId ?? null,
    input.sessionId,
    input.name.trim(),
    (input.topic ?? '').trim(),
    (input.filePath ?? '').trim(),
    (input.folderPath ?? '').trim(),
    input.status ?? 'draft',
    input.verified ? 1 : 0,
    JSON.stringify(input.summary ?? {}),
    now,
  );
  return getDb().prepare(`SELECT * FROM matter_artifacts WHERE id = ?`).get(id) as MatterArtifactRow;
}

export function listMatterArtifacts(filter: { matterId?: string; sessionId?: string }): MatterArtifactRow[] {
  if (filter.matterId) {
    return getDb().prepare(`SELECT * FROM matter_artifacts WHERE matter_id = ? ORDER BY created_at DESC`).all(filter.matterId) as MatterArtifactRow[];
  }
  if (filter.sessionId) {
    return getDb().prepare(`SELECT * FROM matter_artifacts WHERE session_id = ? ORDER BY created_at DESC`).all(filter.sessionId) as MatterArtifactRow[];
  }
  return getDb().prepare(`SELECT * FROM matter_artifacts ORDER BY created_at DESC`).all() as MatterArtifactRow[];
}

// ── Matter Tasks & Deadlines ─────────────────────────────────────────────

export function createMatterTask(input: {
  matterId?: string | null;
  sessionId?: string | null;
  artifactId?: string | null;
  title: string;
  dueDate?: string | null;
  receivedDate?: string | null;
  notes?: string;
}): MatterTaskRow {
  const id = makeId('task');
  const now = nowIso();
  const outlookUid = `${id}@lavern.local`;
  getDb().prepare(`
    INSERT INTO matter_tasks (id, matter_id, session_id, artifact_id, title, due_date, received_date, completed, notes, outlook_uid, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
  `).run(
    id,
    input.matterId ?? null,
    input.sessionId ?? null,
    input.artifactId ?? null,
    input.title.trim(),
    input.dueDate ?? null,
    input.receivedDate ?? null,
    (input.notes ?? '').trim(),
    outlookUid,
    now,
    now,
  );
  return getDb().prepare(`SELECT * FROM matter_tasks WHERE id = ?`).get(id) as MatterTaskRow;
}

export function listMatterTasks(filter: { matterId?: string; sessionId?: string }): MatterTaskRow[] {
  if (filter.matterId) {
    return getDb().prepare(`SELECT * FROM matter_tasks WHERE matter_id = ? ORDER BY completed ASC, due_date ASC`).all(filter.matterId) as MatterTaskRow[];
  }
  if (filter.sessionId) {
    return getDb().prepare(`SELECT * FROM matter_tasks WHERE session_id = ? ORDER BY completed ASC, due_date ASC`).all(filter.sessionId) as MatterTaskRow[];
  }
  return getDb().prepare(`SELECT * FROM matter_tasks ORDER BY completed ASC, due_date ASC`).all() as MatterTaskRow[];
}

export function updateMatterTask(id: string, patch: Partial<{
  title: string;
  dueDate: string | null;
  receivedDate: string | null;
  completed: boolean;
  notes: string;
}>): MatterTaskRow | undefined {
  const existing = getDb().prepare(`SELECT * FROM matter_tasks WHERE id = ?`).get(id) as MatterTaskRow | undefined;
  if (!existing) return undefined;
  const now = nowIso();
  getDb().prepare(`
    UPDATE matter_tasks
       SET title = ?, due_date = ?, received_date = ?, completed = ?, notes = ?, updated_at = ?
     WHERE id = ?
  `).run(
    patch.title !== undefined ? patch.title.trim() : existing.title,
    patch.dueDate !== undefined ? patch.dueDate : existing.due_date,
    patch.receivedDate !== undefined ? patch.receivedDate : existing.received_date,
    patch.completed !== undefined ? (patch.completed ? 1 : 0) : existing.completed,
    patch.notes !== undefined ? patch.notes : existing.notes,
    now,
    id,
  );
  return getDb().prepare(`SELECT * FROM matter_tasks WHERE id = ?`).get(id) as MatterTaskRow;
}
