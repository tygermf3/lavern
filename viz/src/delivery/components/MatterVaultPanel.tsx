/**
 * MatterVaultPanel — Browser UI drawer for Matter Vault & 100+ Doc Working Memory.
 *
 * Connects the v23/v24 backend endpoints straight into the Chat tab:
 *   - Link or create a Matter Workspace (`Records/`, `Redacted/`, `Drafts/`, `PII/`)
 *   - One-click `Sync Folder` (PDF, DOCX, RTF, HTML, MD, TXT, CSV, JSON — skips `PII/`)
 *   - Quick inline `+ Add Note / Document` indexing & per-doc delete
 *   - Live FTS5 search test (with optional Hierarchy Tier A `law` hits)
 *   - Live `MATTER_LEDGER.md` preview + disk sync
 *   - Matter Deadlines & Tasks checklist + one-click Outlook `.ics` export
 */

import { useState, useEffect, useCallback } from 'react';
import { colors, fonts, radii, spacing } from '../../staffing/styles/tokens.js';

interface MatterWorkspace {
  id: string;
  nickname: string;
  title: string;
  root_path: string;
  root_session_id: string | null;
  status: string;
}

interface MemoryDoc {
  id: string;
  title: string;
  doc_type: string;
  char_count: number;
  chunk_count: number;
  updated_at: string;
}

interface MatterTask {
  id: string;
  title: string;
  due_date: string | null;
  completed: number;
}

interface SearchHit {
  docId: string;
  title: string;
  heading: string;
  content: string;
  score: number;
}

interface HierarchyHit {
  dbId: string;
  subDomain: string;
  title: string;
  summary: string;
  freshness: string;
  sourceUrl: string;
}

interface Props {
  sessionId: string;
  onCountChange?: (docCount: number) => void;
  onClose: () => void;
}

export function MatterVaultPanel({ sessionId, onCountChange, onClose }: Props) {
  const [subTab, setSubTab] = useState<'docs' | 'ledger' | 'tasks'>('docs');
  const [matters, setMatters] = useState<MatterWorkspace[]>([]);
  const [linkedMatter, setLinkedMatter] = useState<MatterWorkspace | null>(null);
  const [docs, setDocs] = useState<MemoryDoc[]>([]);
  const [stats, setStats] = useState({ docCount: 0, chunkCount: 0, charCount: 0 });
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  // Create new Matter Vault form
  const [creatingMatter, setCreatingMatter] = useState(false);
  const [newNickname, setNewNickname] = useState('');
  const [newRootPath, setNewRootPath] = useState('');

  // Custom folder path override for quick ingest without creating a workspace
  const [adhocFolder, setAdhocFolder] = useState('');

  // Quick paste doc form
  const [addingDoc, setAddingDoc] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docContent, setDocContent] = useState('');

  // Quick search test
  const [searchQuery, setSearchQuery] = useState('');
  const [includeHierarchy, setIncludeHierarchy] = useState(true);
  const [searchHits, setSearchHits] = useState<SearchHit[] | null>(null);
  const [hierarchyHits, setHierarchyHits] = useState<HierarchyHit[]>([]);

  // Ledger state
  const [ledgerMd, setLedgerMd] = useState('');

  // Tasks state
  const [tasks, setTasks] = useState<MatterTask[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDue, setNewTaskDue] = useState('');

  const loadDocs = useCallback(async (matterId?: string | null) => {
    try {
      const qs = matterId ? `?matterId=${encodeURIComponent(matterId)}` : '';
      const res = await fetch(`/api/sessions/${sessionId}/memory/docs${qs}`, { credentials: 'include' });
      if (!res.ok) return;
      const d = await res.json() as {
        docs?: MemoryDoc[];
        stats?: { docCount: number; chunkCount: number; charCount: number };
      };
      const nextDocs = d.docs ?? [];
      setDocs(nextDocs);
      const nextStats = d.stats ?? { docCount: nextDocs.length, chunkCount: 0, charCount: 0 };
      setStats(nextStats);
      onCountChange?.(nextStats.docCount);
    } catch {
      // Non-fatal
    }
  }, [sessionId, onCountChange]);

  const loadTasks = useCallback(async (matterId?: string | null) => {
    if (!matterId) {
      setTasks([]);
      return;
    }
    try {
      const res = await fetch(`/api/matter-vault/${matterId}/tasks`, { credentials: 'include' });
      if (!res.ok) return;
      const d = await res.json() as { tasks?: MatterTask[] };
      setTasks(d.tasks ?? []);
    } catch {
      // Non-fatal
    }
  }, []);

  const loadLedger = useCallback(async (matterId?: string | null, syncDisk = false) => {
    try {
      const params = new URLSearchParams();
      if (matterId) params.set('matterId', matterId);
      if (syncDisk) params.set('sync', '1');
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await fetch(`/api/sessions/${sessionId}/memory/ledger${qs}`, { credentials: 'include' });
      if (!res.ok) return;
      const d = await res.json() as { markdown?: string; written?: boolean; path?: string };
      setLedgerMd(d.markdown ?? '');
      if (syncDisk) {
        setStatusMsg(d.written ? `Wrote MATTER_LEDGER.md to ${d.path ?? 'disk'}` : 'Ledger generated (link a Matter folder to write to disk).');
      }
    } catch {
      // Non-fatal
    }
  }, [sessionId]);

  // Reset and reload cleanly whenever sessionId changes
  useEffect(() => {
    let cancelled = false;
    setLinkedMatter(null);
    setDocs([]);
    setTasks([]);
    setSearchHits(null);
    setHierarchyHits([]);
    setStatusMsg('');

    fetch(`/api/sessions/${sessionId}/matter-vault`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : { linked: null, matters: [] }))
      .then((d: { linked?: MatterWorkspace | null; matters?: MatterWorkspace[] }) => {
        if (cancelled) return;
        const linked = d.linked ?? null;
        setLinkedMatter(linked);
        setMatters(d.matters ?? []);
        void loadDocs(linked?.id ?? null);
        if (linked?.id) void loadTasks(linked.id);
      })
      .catch(() => {
        if (!cancelled) void loadDocs(null);
      });

    return () => { cancelled = true; };
  }, [sessionId, loadDocs, loadTasks]);

  useEffect(() => {
    if (subTab === 'ledger') {
      void loadLedger(linkedMatter?.id ?? null, false);
    } else if (subTab === 'tasks' && linkedMatter?.id) {
      void loadTasks(linkedMatter.id);
    }
  }, [subTab, linkedMatter?.id, loadLedger, loadTasks]);

  const handleSelectMatter = async (matterId: string) => {
    setBusy(true);
    setStatusMsg('');
    try {
      const res = await fetch(`/api/sessions/${sessionId}/matter-vault/link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ matterId: matterId || null }),
      });
      if (!res.ok) return;
      const d = await res.json() as { linked: MatterWorkspace | null };
      setLinkedMatter(d.linked);
      await loadDocs(d.linked?.id ?? null);
      await loadTasks(d.linked?.id ?? null);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateMatter = async () => {
    if (!newNickname.trim()) return;
    setBusy(true);
    setStatusMsg('');
    try {
      const res = await fetch('/api/matter-vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          nickname: newNickname.trim(),
          rootPath: newRootPath.trim() || undefined,
          rootSessionId: sessionId,
        }),
      });
      const d = await res.json() as { matter?: MatterWorkspace; folders?: { created?: string[] }; error?: string };
      if (!res.ok || !d.matter) {
        setStatusMsg(`Error: ${d.error ?? 'Failed to create matter vault'}`);
        return;
      }
      setMatters(prev => [d.matter!, ...prev]);
      setLinkedMatter(d.matter);
      setCreatingMatter(false);
      setNewNickname('');
      setNewRootPath('');
      const createdCount = d.folders?.created?.length ?? 0;
      setStatusMsg(createdCount > 0 ? `Created Matter "${d.matter.nickname}" + ${createdCount} folders (Records/Redacted/Drafts/PII).` : `Created Matter "${d.matter.nickname}".`);
      await loadDocs(d.matter.id);
    } finally {
      setBusy(false);
    }
  };

  const handleSyncFolder = async () => {
    const folderToUse = adhocFolder.trim() || linkedMatter?.root_path?.trim() || '';
    if (!linkedMatter?.id && !folderToUse) {
      setStatusMsg('Link a Matter Vault with a folder path (or enter a folder path) first.');
      return;
    }
    setBusy(true);
    setStatusMsg('Scanning Records/, Redacted/, Drafts/ (skipping PII/)…');
    try {
      const res = await fetch(`/api/sessions/${sessionId}/memory/ingest-folder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          matterId: linkedMatter?.id ?? undefined,
          folderPath: adhocFolder.trim() || undefined,
          maxFiles: 0,
        }),
      });
      const d = await res.json() as {
        scanned?: number;
        indexed?: number;
        deduplicated?: number;
        skipped?: number;
        ledgerWritten?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setStatusMsg(`Sync error: ${d.error ?? 'Folder ingest failed'}`);
        return;
      }
      setStatusMsg(
        `Scanned ${d.scanned ?? 0} file(s): +${d.indexed ?? 0} newly indexed, ${d.deduplicated ?? 0} unchanged` +
          (d.skipped ? `, ${d.skipped} skipped` : '') +
          (d.ledgerWritten ? ' · MATTER_LEDGER.md updated' : ''),
      );
      await loadDocs(linkedMatter?.id ?? null);
    } finally {
      setBusy(false);
    }
  };

  const handleAddDoc = async () => {
    if (!docTitle.trim() || !docContent.trim()) return;
    setBusy(true);
    setStatusMsg('');
    try {
      const res = await fetch(`/api/sessions/${sessionId}/memory/docs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          title: docTitle.trim(),
          content: docContent,
          docType: 'note',
          matterId: linkedMatter?.id ?? null,
        }),
      });
      const d = await res.json() as { deduplicated?: boolean; error?: string };
      if (!res.ok) {
        setStatusMsg(`Error: ${d.error ?? 'Could not index document'}`);
        return;
      }
      setDocTitle('');
      setDocContent('');
      setAddingDoc(false);
      setStatusMsg(d.deduplicated ? 'Document already indexed (unchanged).' : 'Indexed into Working Memory FTS5.');
      await loadDocs(linkedMatter?.id ?? null);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    const res = await fetch(`/api/memory/docs/${docId}`, { method: 'DELETE', credentials: 'include' });
    if (!res.ok) return;
    await loadDocs(linkedMatter?.id ?? null);
  };

  const handleSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    const params = new URLSearchParams({ q, limit: '6' });
    if (linkedMatter?.id) params.set('matterId', linkedMatter.id);
    if (includeHierarchy) params.set('includeHierarchy', '1');
    const res = await fetch(`/api/sessions/${sessionId}/memory/search?${params.toString()}`, { credentials: 'include' });
    if (!res.ok) return;
    const d = await res.json() as { hits?: SearchHit[]; hierarchyHits?: HierarchyHit[] };
    setSearchHits(d.hits ?? []);
    setHierarchyHits(d.hierarchyHits ?? []);
  };

  const handleAddTask = async () => {
    if (!linkedMatter?.id || !newTaskTitle.trim()) return;
    const res = await fetch(`/api/matter-vault/${linkedMatter.id}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        title: newTaskTitle.trim(),
        dueDate: newTaskDue.trim() || null,
        sessionId,
      }),
    });
    if (!res.ok) return;
    setNewTaskTitle('');
    setNewTaskDue('');
    await loadTasks(linkedMatter.id);
  };

  const handleToggleTask = async (task: MatterTask) => {
    const res = await fetch(`/api/matter-vault/tasks/${task.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ completed: !task.completed }),
    });
    if (!res.ok || !linkedMatter?.id) return;
    await loadTasks(linkedMatter.id);
  };

  return (
    <div
      style={{
        marginBottom: spacing.md,
        padding: spacing.md,
        borderRadius: radii.sm,
        border: `1px solid ${colors.border}`,
        backgroundColor: colors.bgPanel,
        display: 'flex',
        flexDirection: 'column',
        gap: spacing.sm,
        fontFamily: fonts.sans,
      }}
    >
      {/* Top Bar: Matter Selector + Sub-tabs + Close */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: colors.text }}>
            Matter Vault & Working Memory
          </span>
          <span style={{ fontSize: 11, color: colors.textMuted }}>
            ({stats.docCount} docs · {stats.chunkCount} chunks · {(stats.charCount / 1000).toFixed(1)}k chars)
          </span>
          <select
            value={linkedMatter?.id ?? ''}
            onChange={e => void handleSelectMatter(e.target.value)}
            disabled={busy}
            style={{
              padding: '4px 8px',
              fontSize: 11,
              borderRadius: radii.sm,
              border: `1px solid ${colors.border}`,
              backgroundColor: colors.bgCard,
              color: colors.text,
            }}
          >
            <option value="">(Session-only — no Matter Vault linked)</option>
            {matters.map(m => (
              <option key={m.id} value={m.id}>
                {m.nickname}{m.root_path ? ` — ${m.root_path}` : ''}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setCreatingMatter(prev => !prev)}
            style={smallBtnStyle}
          >
            {creatingMatter ? 'Cancel' : '+ New Vault'}
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {(['docs', 'ledger', 'tasks'] as const).map(tab => (
            <button
              key={tab}
              type="button"
              onClick={() => setSubTab(tab)}
              style={{
                ...smallBtnStyle,
                backgroundColor: subTab === tab ? colors.text : 'transparent',
                color: subTab === tab ? '#fff' : colors.textSecondary,
              }}
            >
              {tab === 'docs' ? 'Working Memory' : tab === 'ledger' ? 'MATTER_LEDGER.md' : 'Deadlines (.ics)'}
            </button>
          ))}
          <button type="button" onClick={onClose} style={smallBtnStyle}>
            Close
          </button>
        </div>
      </div>

      {/* Create New Matter Vault Form */}
      {creatingMatter && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', paddingTop: 4 }}>
          <input
            type="text"
            placeholder="Matter nickname (e.g. Phoenix Lease Dispute)"
            value={newNickname}
            onChange={e => setNewNickname(e.target.value)}
            style={{ ...inputStyle, minWidth: 210 }}
          />
          <input
            type="text"
            placeholder="Local root folder (e.g. C:\Matters\PhoenixLease) — auto-creates Records/Redacted/Drafts/PII"
            value={newRootPath}
            onChange={e => setNewRootPath(e.target.value)}
            style={{ ...inputStyle, flex: 1, minWidth: 260 }}
          />
          <button type="button" disabled={busy || !newNickname.trim()} onClick={() => void handleCreateMatter()} style={primarySmallBtnStyle}>
            Create & Link
          </button>
        </div>
      )}

      {statusMsg && (
        <div style={{ fontSize: 11, color: statusMsg.includes('Error') || statusMsg.includes('error') ? colors.danger : '#2e6f40' }}>
          {statusMsg}
        </div>
      )}

      {/* SUB-TAB 1: WORKING MEMORY DOCS & FOLDER SYNC */}
      {subTab === 'docs' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              placeholder={linkedMatter?.root_path ? `Vault root: ${linkedMatter.root_path} (or enter override folder)` : 'Folder path to ingest (PDF, DOCX, MD, TXT — skips PII/)'}
              value={adhocFolder}
              onChange={e => setAdhocFolder(e.target.value)}
              style={{ ...inputStyle, flex: 1, minWidth: 240 }}
            />
            <button type="button" disabled={busy} onClick={() => void handleSyncFolder()} style={primarySmallBtnStyle}>
              {busy ? 'Syncing…' : 'Sync Folder (PDF/DOCX/MD)'}
            </button>
            <button type="button" onClick={() => setAddingDoc(prev => !prev)} style={smallBtnStyle}>
              {addingDoc ? 'Cancel Note' : '+ Paste Note / Doc'}
            </button>
          </div>

          {addingDoc && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <input
                type="text"
                placeholder="Document / note title (e.g. Phone Call Notes 2026-12-23.md)"
                value={docTitle}
                onChange={e => setDocTitle(e.target.value)}
                style={inputStyle}
              />
              <textarea
                rows={3}
                placeholder="Paste text or markdown to index into Working Memory FTS5…"
                value={docContent}
                onChange={e => setDocContent(e.target.value)}
                style={{ ...inputStyle, resize: 'vertical' }}
              />
              <div>
                <button type="button" disabled={busy || !docTitle.trim() || !docContent.trim()} onClick={() => void handleAddDoc()} style={primarySmallBtnStyle}>
                  Index Document
                </button>
              </div>
            </div>
          )}

          {/* Quick FTS5 + Hierarchy Search Bar */}
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              type="text"
              placeholder="Test BM25 retrieval across Working Memory…"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void handleSearch(); } }}
              style={{ ...inputStyle, flex: 1, minWidth: 200 }}
            />
            <label style={{ fontSize: 11, color: colors.textSecondary, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={includeHierarchy}
                onChange={e => setIncludeHierarchy(e.target.checked)}
              />
              + Hierarchy Law DB
            </label>
            <button type="button" onClick={() => void handleSearch()} style={smallBtnStyle}>
              Search
            </button>
            {searchHits !== null && (
              <button type="button" onClick={() => { setSearchHits(null); setHierarchyHits([]); }} style={smallBtnStyle}>
                Clear
              </button>
            )}
          </div>

          {searchHits !== null && (
            <div style={{ maxHeight: 150, overflowY: 'auto', fontSize: 11, padding: 8, backgroundColor: colors.bgCard, border: `1px solid ${colors.border}`, borderRadius: radii.sm }}>
              {searchHits.length === 0 && hierarchyHits.length === 0 ? (
                <div style={{ color: colors.textMuted }}>No FTS5 matches for &ldquo;{searchQuery}&rdquo;.</div>
              ) : (
                <>
                  {searchHits.map((h, idx) => (
                    <div key={`${h.docId}-${idx}`} style={{ marginBottom: 6 }}>
                      <strong>[{h.title}{h.heading ? ` — ${h.heading}` : ''}]</strong> (score {h.score}): {h.content.slice(0, 220)}{h.content.length > 220 ? '…' : ''}
                    </div>
                  ))}
                  {hierarchyHits.map((hh, idx) => (
                    <div key={`hier-${idx}`} style={{ marginBottom: 6, color: colors.textSecondary }}>
                      <strong>[Hierarchy {hh.dbId}/{hh.subDomain} · {hh.freshness}] {hh.title}:</strong> {hh.summary}
                    </div>
                  ))}
                </>
              )}
            </div>
          )}

          {/* Indexed Documents List */}
          <div style={{ maxHeight: 150, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {docs.length === 0 ? (
              <div style={{ fontSize: 11, color: colors.textMuted }}>
                No documents indexed yet. Uploaded session documents, completed deliverables, revisions, and synced folder files appear here automatically and are retrieved via BM25 FTS5 on every Chat question.
              </div>
            ) : (
              docs.map(d => (
                <div
                  key={d.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: 11,
                    padding: '4px 8px',
                    borderRadius: radii.sm,
                    backgroundColor: colors.bgCard,
                    border: `1px solid ${colors.border}`,
                  }}
                >
                  <span>
                    <strong>{d.title}</strong>{' '}
                    <span style={{ color: colors.textMuted }}>
                      [{d.doc_type}] · {d.chunk_count} chunk(s) · {d.char_count.toLocaleString()} chars
                    </span>
                  </span>
                  <button
                    type="button"
                    title="Remove from Working Memory"
                    onClick={() => void handleDeleteDoc(d.id)}
                    style={{ ...smallBtnStyle, padding: '1px 6px' }}
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 2: LIVING MATTER LEDGER */}
      {subTab === 'ledger' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, color: colors.textSecondary }}>
              Live deterministic inventory across indexed documents, tasks, and artifacts
            </span>
            <button
              type="button"
              onClick={() => void loadLedger(linkedMatter?.id ?? null, true)}
              style={smallBtnStyle}
            >
              Sync MATTER_LEDGER.md to Disk
            </button>
          </div>
          <pre
            style={{
              margin: 0,
              padding: 8,
              maxHeight: 190,
              overflowY: 'auto',
              fontSize: 11,
              fontFamily: 'ui-monospace, monospace',
              backgroundColor: colors.bgCard,
              border: `1px solid ${colors.border}`,
              borderRadius: radii.sm,
              whiteSpace: 'pre-wrap',
            }}
          >
            {ledgerMd || 'Loading ledger…'}
          </pre>
        </div>
      )}

      {/* SUB-TAB 3: TASKS & OUTLOOK .ICS EXPORT */}
      {subTab === 'tasks' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {!linkedMatter ? (
            <div style={{ fontSize: 11, color: colors.textMuted }}>
              Create or select a Matter Vault above to track deadlines and export Outlook `.ics` calendar reminders.
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  type="text"
                  placeholder="Deadline / task title (e.g. Serve Cure Notice Response)"
                  value={newTaskTitle}
                  onChange={e => setNewTaskTitle(e.target.value)}
                  style={{ ...inputStyle, flex: 1, minWidth: 200 }}
                />
                <input
                  type="date"
                  value={newTaskDue}
                  onChange={e => setNewTaskDue(e.target.value)}
                  style={inputStyle}
                />
                <button type="button" disabled={!newTaskTitle.trim()} onClick={() => void handleAddTask()} style={primarySmallBtnStyle}>
                  + Add Deadline
                </button>
                <a
                  href={`/api/matter-vault/${linkedMatter.id}/tasks/export.ics`}
                  download
                  style={{
                    ...smallBtnStyle,
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                  }}
                >
                  Export Outlook (.ics)
                </a>
              </div>
              <div style={{ maxHeight: 150, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                {tasks.length === 0 ? (
                  <div style={{ fontSize: 11, color: colors.textMuted }}>No deadlines added yet.</div>
                ) : (
                  tasks.map(t => (
                    <label
                      key={t.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 11,
                        padding: '4px 8px',
                        backgroundColor: colors.bgCard,
                        border: `1px solid ${colors.border}`,
                        borderRadius: radii.sm,
                        textDecoration: t.completed ? 'line-through' : 'none',
                        opacity: t.completed ? 0.6 : 1,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(t.completed)}
                        onChange={() => void handleToggleTask(t)}
                      />
                      <span style={{ flex: 1 }}>{t.title}</span>
                      {t.due_date && <span style={{ color: colors.textMuted }}>Due: {t.due_date}</span>}
                    </label>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  padding: '5px 8px',
  fontSize: 11,
  fontFamily: fonts.sans,
  borderRadius: radii.sm,
  border: `1px solid ${colors.border}`,
  backgroundColor: colors.bgCard,
  color: colors.text,
};

const smallBtnStyle: React.CSSProperties = {
  padding: '4px 9px',
  fontSize: 11,
  fontWeight: 600,
  fontFamily: fonts.sans,
  borderRadius: radii.sm,
  border: `1px solid ${colors.border}`,
  backgroundColor: 'transparent',
  color: colors.textSecondary,
  cursor: 'pointer',
};

const primarySmallBtnStyle: React.CSSProperties = {
  ...smallBtnStyle,
  backgroundColor: colors.text,
  color: '#fff',
  border: `1px solid ${colors.text}`,
};
