/**
 * ConversationTab — Post-delivery Q&A with the team.
 *
 * After the analysis lands, the user can ask questions about findings,
 * request alternative clause drafts, drill into specific issues, or
 * ask for follow-up analyses. The backend responds in-character as the
 * team lead who ran the analysis, with full session context.
 *
 * Messages stream via SSE from POST /api/sessions/:id/conversation.
 * State is lifted to DeliveryView so conversation persists across tab switches.
 */

import { useRef, useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { colors, fonts, spacing, radii } from '../../staffing/styles/tokens.js';
import { useVoiceInput } from '../../partner/hooks/useVoiceInput.js';
import { MatterVaultPanel } from './MatterVaultPanel.js';

// ── Minimal markdown renderer ──────────────────────────────────────────
// Ask the Team responses include **bold**, *italic*, `code`, headings,
// and bullet lists. Render them as React nodes instead of dumping raw
// markdown into a <div>.

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  // Process **bold**, *italic*, `code` — in that order, non-overlapping.
  // Tokenize into segments so we don't double-process.
  const nodes: ReactNode[] = [];
  const regex = /(\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    const key = `${keyPrefix}-${i++}`;
    if (match[2] !== undefined) {
      nodes.push(<strong key={key}>{match[2]}</strong>);
    } else if (match[3] !== undefined) {
      nodes.push(<span key={key}>{match[3]}</span>);
    } else if (match[4] !== undefined) {
      nodes.push(<code key={key} style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.92em', backgroundColor: 'rgba(0,0,0,0.05)', padding: '1px 4px', borderRadius: 3 }}>{match[4]}</code>);
    }
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < text.length) nodes.push(text.slice(lastIdx));
  return nodes;
}

function renderMarkdown(src: string): ReactNode {
  const lines = src.split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let paraBuf: string[] = [];
  let listBuf: string[] = [];

  const flushPara = () => {
    if (paraBuf.length) {
      const text = paraBuf.join(' ');
      blocks.push(
        <p key={`p-${blocks.length}`} style={{ margin: '0 0 8px 0' }}>
          {renderInline(text, `p-${blocks.length}`)}
        </p>,
      );
      paraBuf = [];
    }
  };
  const flushList = () => {
    if (listBuf.length) {
      const items = listBuf;
      blocks.push(
        <ul key={`ul-${blocks.length}`} style={{ margin: '0 0 8px 0', paddingLeft: 20 }}>
          {items.map((it, k) => (
            <li key={k} style={{ marginBottom: 2 }}>{renderInline(it, `li-${blocks.length}-${k}`)}</li>
          ))}
        </ul>,
      );
      listBuf = [];
    }
  };

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === '') {
      flushPara();
      flushList();
      i++;
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushPara();
      flushList();
      const level = heading[1].length;
      const content = heading[2];
      const size = level <= 2 ? 15 : level === 3 ? 14 : 13;
      blocks.push(
        <div
          key={`h-${blocks.length}`}
          style={{ fontWeight: 600, fontSize: size, margin: '10px 0 6px 0', lineHeight: 1.35 }}
        >
          {renderInline(content, `h-${blocks.length}`)}
        </div>,
      );
      i++;
      continue;
    }

    const bullet = trimmed.match(/^[-*]\s+(.*)$/);
    if (bullet) {
      flushPara();
      listBuf.push(bullet[1]);
      i++;
      continue;
    }

    const numbered = trimmed.match(/^\d+\.\s+(.*)$/);
    if (numbered) {
      flushPara();
      listBuf.push(numbered[1]);
      i++;
      continue;
    }

    flushList();
    paraBuf.push(trimmed);
    i++;
  }
  flushPara();
  flushList();

  return <>{blocks}</>;
}

export interface ConversationMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface Props {
  sessionId: string;
  messages: ConversationMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ConversationMessage[]>>;
  input: string;
  setInput: React.Dispatch<React.SetStateAction<string>>;
  streaming: boolean;
  setStreaming: React.Dispatch<React.SetStateAction<boolean>>;
}

export function ConversationTab({
  sessionId, messages, setMessages, input, setInput, streaming, setStreaming,
}: Props) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Stable ref for messages to avoid recreating sendMessage on every streaming chunk
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const {
    isSupported: voiceSupported,
    isListening: voiceListening,
    finalTranscript: voiceFinalTranscript,
    startListening: voiceStart,
    stopListening: voiceStop,
    clearTranscript: voiceClear,
  } = useVoiceInput();
  const [micActive, setMicActive] = useState(false);
  const sendTextRef = useRef<((text: string) => void) | null>(null);
  const [chats, setChats] = useState<{ id: string; title: string; archived?: number }[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  // Ephemeral Side-Chat (/btw) & Local Only (Ollama) mode
  const [localOnly, setLocalOnly] = useState(false);
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [selectedLocalModel, setSelectedLocalModel] = useState<string>('');
  const [sideChatOpen, setSideChatOpen] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [memoryDocCount, setMemoryDocCount] = useState(0);

  // Refresh available local Ollama models whenever Local Only is enabled
  useEffect(() => {
    if (!localOnly) return;
    let cancelled = false;
    fetch('/api/ollama/models', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : { models: [], defaultModel: '' }))
      .then((d: { models?: string[]; defaultModel?: string }) => {
        if (cancelled) return;
        const list = d.models ?? [];
        setOllamaModels(list);
        setSelectedLocalModel(prev => {
          if (prev && list.includes(prev)) return prev;
          if (d.defaultModel && list.includes(d.defaultModel)) return d.defaultModel;
          const firstOnDevice = list.find(m => !m.includes(':cloud') && !m.includes('-cloud'));
          return firstOnDevice ?? list[0] ?? '';
        });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [localOnly]);
  const [sideMessages, setSideMessages] = useState<(ConversationMessage & { moved?: boolean })[]>([]);
  const [sideInput, setSideInput] = useState('');
  const [sideStreaming, setSideStreaming] = useState(false);
  const sideInputRef = useRef<HTMLTextAreaElement>(null);
  const sideMessagesRef = useRef(sideMessages);
  sideMessagesRef.current = sideMessages;

  // Load saved chat threads whenever sessionId mounts or changes, resetting
  // prior session state cleanly and loading the first active thread's messages.
  useEffect(() => {
    let cancelled = false;
    setActiveChatId(null);
    setMessages([]);
    setSideMessages([]);
    setEditingChatId(null);
    setMemoryDocCount(0);

    fetch(`/api/sessions/${sessionId}/memory/docs`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : { stats: { docCount: 0 } }))
      .then((d: { stats?: { docCount?: number } }) => {
        if (!cancelled) setMemoryDocCount(d.stats?.docCount ?? 0);
      })
      .catch(() => {});

    fetch(`/api/sessions/${sessionId}/chats?includeArchived=1`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : { chats: [] }))
      .then(async (d: { chats?: { id: string; title: string; archived?: number }[] }) => {
        if (cancelled) return;
        const list = d.chats ?? [];
        setChats(list);
        const firstActive = list.find(c => !c.archived) ?? list[0];
        if (!firstActive) return;
        setActiveChatId(firstActive.id);
        try {
          const msgRes = await fetch(`/api/chats/${firstActive.id}/messages`, { credentials: 'include' });
          if (!msgRes.ok || cancelled) return;
          const msgData = await msgRes.json() as { messages?: { role: string; content: string }[] };
          if (cancelled) return;
          const loaded: ConversationMessage[] = (msgData.messages ?? [])
            .filter(m => m.role === 'user' || m.role === 'assistant')
            .map(m => ({ role: m.role as 'user' | 'assistant', content: m.content }));
          setMessages(loaded);
        } catch {
          // Non-fatal
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [sessionId, setMessages]);

  const handleToggleArchiveChat = useCallback(async (chatId: string, archive: boolean) => {
    const res = await fetch(`/api/chats/${chatId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ archived: archive }),
    });
    if (!res.ok) return;
    setChats(prev => {
      const updated = prev.map(c => (c.id === chatId ? { ...c, archived: archive ? 1 : 0 } : c));
      if (archive && activeChatId === chatId) {
        const nextActive = updated.find(c => !c.archived);
        setActiveChatId(nextActive ? nextActive.id : null);
        if (!nextActive) setMessages([]);
      }
      return updated;
    });
  }, [activeChatId, setMessages]);

  const handleDeleteChat = useCallback(async (chatId: string, title: string) => {
    if (!window.confirm(`Delete chat "${title}" permanently?`)) return;
    const res = await fetch(`/api/chats/${chatId}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    if (!res.ok) return;
    setChats(prev => {
      const updated = prev.filter(c => c.id !== chatId);
      if (activeChatId === chatId) {
        const nextActive = updated.find(c => !c.archived);
        setActiveChatId(nextActive ? nextActive.id : null);
        if (!nextActive) setMessages([]);
      }
      return updated;
    });
  }, [activeChatId, setMessages]);

  const selectChat = useCallback(async (chatId: string) => {
    setActiveChatId(chatId);
    try {
      const res = await fetch(`/api/chats/${chatId}/messages`, { credentials: 'include' });
      if (!res.ok) return;
      const d = await res.json() as { messages?: { role: string; content: string }[] };
      const loaded: ConversationMessage[] = (d.messages ?? [])
        .filter(m => m.role === 'user' || m.role === 'assistant')
        .map(m => ({ role: m.role as 'user' | 'assistant', content: m.content }));
      setMessages(loaded);
    } catch { /* non-fatal */ }
  }, [setMessages]);

  const saveRenameChat = useCallback(async (chatId: string, originalTitle: string) => {
    const trimmed = editingTitle.trim();
    setEditingChatId(null);
    if (!trimmed || trimmed === originalTitle) return;
    try {
      const res = await fetch(`/api/chats/${chatId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ title: trimmed }),
      });
      if (!res.ok) return;
      setChats(prev => prev.map(c => (c.id === chatId ? { ...c, title: trimmed } : c)));
    } catch { /* non-fatal */ }
  }, [editingTitle]);

  const handleNewChat = useCallback(async () => {
    const title = window.prompt('Chat title (optional):', `Chat ${chats.length + 1}`)?.trim() || `Chat ${chats.length + 1}`;
    try {
      const res = await fetch(`/api/sessions/${sessionId}/chats`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ title }),
      });
      if (!res.ok) return;
      const d = await res.json() as { chat: { id: string; title: string } };
      setChats(prev => [d.chat, ...prev]);
      setActiveChatId(d.chat.id);
      setMessages([]);
      inputRef.current?.focus();
    } catch { /* non-fatal */ }
  }, [sessionId, chats.length, setMessages]);

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Abort any in-flight request on unmount
  useEffect(() => {
    return () => { abortRef.current?.abort(); };
  }, []);

  const sendSideMessage = useCallback(async (overrideText?: string) => {
    const text = (overrideText ?? sideInput).trim();
    if (!text || sideStreaming) return;
    setSideChatOpen(true);

    const userMsg = { role: 'user' as const, content: text };
    const history = sideMessagesRef.current.map(m => ({ role: m.role, content: m.content }));
    setSideMessages(prev => [...prev, userMsg, { role: 'assistant', content: '' }]);
    if (!overrideText) setSideInput('');
    setSideStreaming(true);

    try {
      const res = await fetch(`/api/sessions/${sessionId}/conversation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          message: text,
          history,
          ephemeral: true,
          localOnly,
          localModel: localOnly && selectedLocalModel ? selectedLocalModel : undefined,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Request failed' }));
        setSideMessages(prev => {
          const updated = [...prev];
          if (updated.length > 0) {
            updated[updated.length - 1] = { role: 'assistant', content: `Error: ${err.error || 'Something went wrong.'}` };
          }
          return updated;
        });
        if (!overrideText) setSideInput(text);
        return;
      }
      const data = await res.json().catch(() => null) as { content?: string; error?: string } | null;
      const answer = data?.content ?? '';
      setSideMessages(prev => {
        const updated = [...prev];
        if (updated.length > 0) {
          updated[updated.length - 1] = {
            role: 'assistant',
            content: answer || (data?.error ? `Error: ${data.error}` : 'No response received from the server.'),
          };
        }
        return updated;
      });
    } catch (err) {
      setSideMessages(prev => {
        const updated = [...prev];
        if (updated.length > 0) {
          updated[updated.length - 1] = {
            role: 'assistant',
            content: `Connection error: ${err instanceof Error ? err.message : 'Unable to reach the server.'}`,
          };
        }
        return updated;
      });
      if (!overrideText) setSideInput(text);
    } finally {
      setSideStreaming(false);
      sideInputRef.current?.focus();
    }
  }, [sideInput, sideStreaming, sessionId, localOnly, selectedLocalModel]);

  const moveSideExchangeToMain = useCallback(async (assistantIdx: number) => {
    const assistantMsg = sideMessagesRef.current[assistantIdx];
    const userMsg = assistantIdx > 0 && sideMessagesRef.current[assistantIdx - 1]?.role === 'user'
      ? sideMessagesRef.current[assistantIdx - 1]
      : null;
    if (!assistantMsg || assistantMsg.role !== 'assistant' || !assistantMsg.content) return;

    const toPromote: ConversationMessage[] = [
      ...(userMsg ? [{ role: 'user' as const, content: userMsg.content }] : []),
      { role: 'assistant' as const, content: assistantMsg.content },
    ];
    setMessages(prev => [...prev, ...toPromote]);
    setSideMessages(prev => prev.map((m, idx) => (idx === assistantIdx ? { ...m, moved: true } : m)));

    try {
      let chatIdToUse = activeChatId;
      if (!chatIdToUse) {
        const createRes = await fetch(`/api/sessions/${sessionId}/chats`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ title: (userMsg?.content ?? assistantMsg.content).slice(0, 60) || 'New Chat' }),
        });
        if (createRes.ok) {
          const created = await createRes.json() as { chat: { id: string; title: string } };
          chatIdToUse = created.chat.id;
          setActiveChatId(created.chat.id);
          setChats(prev => [created.chat, ...prev]);
        }
      }
      if (chatIdToUse) {
        await fetch(`/api/chats/${chatIdToUse}/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ messages: toPromote }),
        });
      }
    } catch { /* UI already updated optimistically */ }
  }, [activeChatId, sessionId, setMessages]);

  const sendMessage = useCallback(async (overrideText?: string) => {
    const rawText = (overrideText ?? input).trim();
    if (!rawText || streaming) return;

    // Auto-route `/btw <question>` into the ephemeral side-chat
    if (/^\/btw\b/i.test(rawText)) {
      const sideText = rawText.replace(/^\/btw\b\s*/i, '').trim();
      if (!overrideText) setInput('');
      setSideChatOpen(true);
      if (sideText) {
        void sendSideMessage(sideText);
      } else {
        setTimeout(() => sideInputRef.current?.focus(), 0);
      }
      return;
    }
    const text = rawText;

    const userMessage: ConversationMessage = { role: 'user', content: text };
    const history = [...messagesRef.current];

    setMessages(prev => [...prev, userMessage]);
    if (!overrideText) setInput(''); // Clear immediately for responsiveness — restored on error below
    setStreaming(true);

    // Add empty assistant message that we'll stream into
    setMessages(prev => [...prev, { role: 'assistant', content: '' }]);

    // Create abort controller for this request
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let chatIdToUse = activeChatId;
      if (!chatIdToUse) {
        try {
          const createRes = await fetch(`/api/sessions/${sessionId}/chats`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ title: text.slice(0, 60) || 'New Chat' }),
          });
          if (createRes.ok) {
            const created = await createRes.json() as { chat: { id: string; title: string } };
            chatIdToUse = created.chat.id;
            setActiveChatId(created.chat.id);
            setChats(prev => [created.chat, ...prev]);
          }
        } catch { /* proceed without persistence */ }
      }

      const res = await fetch(`/api/sessions/${sessionId}/conversation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          message: text,
          history,
          localOnly,
          localModel: localOnly && selectedLocalModel ? selectedLocalModel : undefined,
          ...(chatIdToUse ? { chatId: chatIdToUse } : {}),
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Request failed' }));
        setMessages(prev => {
          const updated = [...prev];
          if (updated.length > 0) {
            updated[updated.length - 1] = { role: 'assistant', content: `Error: ${err.error || 'Something went wrong.'}` };
          }
          return updated;
        });
        setInput(text); // Restore user input so they can retry
        setStreaming(false);
        return;
      }

      // Backend returns JSON { content: "..." } now (was SSE). Simpler and more
      // reliable than the old reply.hijack() + raw write pattern.
      const data = await res.json().catch(() => null) as { content?: string; error?: string } | null;
      const answer = data?.content ?? '';
      if (answer) {
        setMessages(prev => {
          const updated = [...prev];
          if (updated.length === 0) return updated;
          updated[updated.length - 1] = { role: 'assistant', content: answer };
          return updated;
        });
      } else {
        setMessages(prev => {
          const updated = [...prev];
          if (updated.length > 0) {
            updated[updated.length - 1] = {
              role: 'assistant',
              content: data?.error ? `Error: ${data.error}` : 'No response received from the server.',
            };
          }
          return updated;
        });
      }
    } catch (err) {
      // Don't update state if aborted (component unmounting)
      if (controller.signal.aborted) return;
      setMessages(prev => {
        const updated = [...prev];
        if (updated.length > 0) {
          updated[updated.length - 1] = {
            role: 'assistant',
            content: `Connection error: ${err instanceof Error ? err.message : 'Unable to reach the server.'}`,
          };
        }
        return updated;
      });
      setInput(text); // Restore user input so they can retry
    } finally {
      if (!controller.signal.aborted) {
        setStreaming(false);
        inputRef.current?.focus();
      }
      abortRef.current = null;
    }
  }, [input, streaming, sessionId, activeChatId, localOnly, selectedLocalModel, sendSideMessage, setMessages, setInput, setStreaming]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  }, [sendMessage]);

  // Keep stable ref to sendMessage for voice effect (must be after sendMessage declaration)
  useEffect(() => {
    sendTextRef.current = (text: string) => { void sendMessage(text); };
  }, [sendMessage]);

  // Voice: when finalTranscript arrives, clear input and auto-send
  useEffect(() => {
    if (!voiceFinalTranscript || !micActive) return;
    const text = voiceFinalTranscript.trim();
    if (!text) return;
    setInput('');
    setMicActive(false);
    voiceStop();
    voiceClear();
    sendTextRef.current?.(text);
  }, [voiceFinalTranscript, micActive, voiceStop, voiceClear]);

  const handleMicToggle = useCallback(() => {
    if (micActive) {
      setMicActive(false);
      voiceStop();
      voiceClear();
    } else {
      setMicActive(true);
      voiceClear();
      voiceStart();
    }
  }, [micActive, voiceStart, voiceStop, voiceClear]);

  return (
    <div style={styles.container}>
      {/* Header */}
      <div style={styles.header}>
        <div style={styles.headerDot} />
        <div style={{ flex: 1 }}>
          <div style={styles.headerTitle}>Chat</div>
          <div style={styles.headerSub}>
            Persistent project chats — questions, what-ifs, strategy, and follow-up analysis
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            onClick={() => setLocalOnly(prev => !prev)}
            title="Route chat strictly to local Ollama (http://127.0.0.1:11434) — never leaves this machine"
            style={{
              padding: '6px 10px',
              fontSize: 11,
              fontWeight: 600,
              fontFamily: fonts.sans,
              letterSpacing: 0.3,
              borderRadius: radii.sm,
              border: `1px solid ${localOnly ? '#2e6f40' : colors.border}`,
              backgroundColor: localOnly ? 'rgba(46,111,64,0.1)' : 'transparent',
              color: localOnly ? '#2e6f40' : colors.textSecondary,
              cursor: 'pointer',
            }}
          >
            {localOnly ? '● Local Only (Ollama)' : 'Local Only (Ollama)'}
          </button>
          {localOnly && ollamaModels.length > 0 && (
            <select
              value={selectedLocalModel}
              onChange={e => setSelectedLocalModel(e.target.value)}
              title="Choose which downloaded Ollama model to use"
              style={{
                padding: '5px 8px',
                fontSize: 11,
                fontFamily: fonts.sans,
                borderRadius: radii.sm,
                border: `1px solid ${colors.border}`,
                backgroundColor: colors.bgCard,
                color: colors.text,
                cursor: 'pointer',
              }}
            >
              {ollamaModels.map(m => (
                <option key={m} value={m}>
                  {m.includes(':cloud') || m.includes('-cloud') ? `${m} (cloud)` : m}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setVaultOpen(prev => !prev)}
            title="Manage Matter Vault folder (Records/Redacted/Drafts), sync 100+ PDF/DOCX/MD files into Working Memory FTS5, view MATTER_LEDGER.md, and export Outlook .ics deadlines"
            style={{
              padding: '6px 10px',
              fontSize: 11,
              fontWeight: 600,
              fontFamily: fonts.sans,
              letterSpacing: 0.3,
              borderRadius: radii.sm,
              border: `1px solid ${vaultOpen ? colors.accent : colors.border}`,
              backgroundColor: vaultOpen ? 'rgba(0,0,0,0.05)' : 'transparent',
              color: vaultOpen ? colors.text : colors.textSecondary,
              cursor: 'pointer',
            }}
          >
            Vault & Memory{memoryDocCount > 0 ? ` (${memoryDocCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => {
              setSideChatOpen(prev => {
                const next = !prev;
                if (next) setTimeout(() => sideInputRef.current?.focus(), 0);
                return next;
              });
            }}
            title="Toggle ephemeral Side-Chat (/btw) — not saved unless moved to Main Chat"
            style={{
              padding: '6px 10px',
              fontSize: 11,
              fontWeight: 600,
              fontFamily: fonts.sans,
              letterSpacing: 0.3,
              borderRadius: radii.sm,
              border: `1px solid ${sideChatOpen ? colors.accent : colors.border}`,
              backgroundColor: sideChatOpen ? 'rgba(0,0,0,0.05)' : 'transparent',
              color: sideChatOpen ? colors.text : colors.textSecondary,
              cursor: 'pointer',
            }}
          >
            /btw Side-Chat
          </button>
          <button
            type="button"
            onClick={() => void handleNewChat()}
            disabled={streaming}
            style={{
              padding: '6px 12px',
              fontSize: 11,
              fontWeight: 600,
              fontFamily: fonts.sans,
              letterSpacing: 0.4,
              borderRadius: radii.sm,
              border: `1px solid ${colors.border}`,
              backgroundColor: 'transparent',
              color: colors.text,
              cursor: streaming ? 'not-allowed' : 'pointer',
            }}
          >
            + New Chat
          </button>
        </div>
      </div>

      {/* Matter Vault & 100+ Doc Working Memory drawer */}
      {vaultOpen && (
        <MatterVaultPanel
          sessionId={sessionId}
          onCountChange={setMemoryDocCount}
          onClose={() => setVaultOpen(false)}
        />
      )}

      {/* Ephemeral Side-Chat (/btw) drawer */}
      {sideChatOpen && (
        <div
          style={{
            marginBottom: spacing.md,
            padding: spacing.md,
            borderRadius: radii.sm,
            border: `1px dashed ${colors.border}`,
            backgroundColor: colors.bgPanel,
            display: 'flex',
            flexDirection: 'column',
            gap: spacing.sm,
            maxHeight: 280,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: colors.textSecondary, fontFamily: fonts.sans }}>
              Side-Chat (/btw) · Ephemeral (not saved to matter)
              {localOnly ? ' · Local Ollama' : ''}
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              {sideMessages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSideMessages([])}
                  style={{
                    padding: '2px 8px',
                    fontSize: 10,
                    fontFamily: fonts.sans,
                    borderRadius: radii.sm,
                    border: `1px solid ${colors.border}`,
                    backgroundColor: 'transparent',
                    color: colors.textMuted,
                    cursor: 'pointer',
                  }}
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setSideChatOpen(false)}
                style={{
                  padding: '2px 8px',
                  fontSize: 10,
                  fontFamily: fonts.sans,
                  borderRadius: radii.sm,
                  border: `1px solid ${colors.border}`,
                  backgroundColor: 'transparent',
                  color: colors.textMuted,
                  cursor: 'pointer',
                }}
              >
                Close
              </button>
            </div>
          </div>

          {sideMessages.length > 0 && (
            <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 160 }}>
              {sideMessages.map((m, idx) => (
                <div
                  key={`side-${idx}-${m.content.length}`}
                  style={{
                    alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                    maxWidth: '90%',
                    padding: '6px 10px',
                    borderRadius: radii.sm,
                    fontSize: 12,
                    fontFamily: fonts.sans,
                    lineHeight: 1.5,
                    backgroundColor: m.role === 'user' ? colors.text : colors.bgCard,
                    color: m.role === 'user' ? '#fff' : colors.text,
                    border: m.role === 'assistant' ? `1px solid ${colors.border}` : 'none',
                  }}
                >
                  {m.role === 'assistant' && m.content === '' && sideStreaming ? (
                    <span style={styles.thinking}>Thinking...</span>
                  ) : m.role === 'assistant' ? (
                    <>
                      <div>{renderMarkdown(m.content)}</div>
                      {m.content && !m.content.startsWith('Error:') && !m.content.startsWith('Connection error:') && (
                        <div style={{ marginTop: 6, display: 'flex', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            disabled={Boolean(m.moved)}
                            onClick={() => void moveSideExchangeToMain(idx)}
                            style={{
                              padding: '3px 8px',
                              fontSize: 10,
                              fontWeight: 600,
                              fontFamily: fonts.sans,
                              borderRadius: radii.sm,
                              border: `1px solid ${colors.border}`,
                              backgroundColor: m.moved ? 'rgba(46,111,64,0.08)' : 'transparent',
                              color: m.moved ? '#2e6f40' : colors.textSecondary,
                              cursor: m.moved ? 'default' : 'pointer',
                            }}
                          >
                            {m.moved ? '✓ Moved to Main Chat' : 'Move to Main Chat →'}
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <span>{m.content}</span>
                  )}
                </div>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', gap: 6 }}>
            <textarea
              ref={sideInputRef}
              rows={1}
              placeholder="Quick ephemeral question… (Enter to send)"
              value={sideInput}
              disabled={sideStreaming}
              onChange={e => setSideInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendSideMessage();
                }
              }}
              style={{
                ...styles.input,
                padding: '8px 10px',
                fontSize: 12,
                minHeight: 34,
                maxHeight: 90,
                resize: 'vertical',
              }}
            />
            <button
              type="button"
              disabled={sideStreaming || sideInput.trim().length === 0}
              onClick={() => void sendSideMessage()}
              style={{
                ...styles.sendBtn,
                padding: '8px 14px',
                fontSize: 11,
                opacity: sideStreaming || sideInput.trim().length === 0 ? 0.4 : 1,
                cursor: sideStreaming || sideInput.trim().length === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              Ask
            </button>
          </div>
        </div>
      )}

      {/* Saved thread pills */}
      {chats.length > 0 && (() => {
        const archivedCount = chats.filter(c => Boolean(c.archived)).length;
        const visibleChats = showArchived ? chats : chats.filter(c => !c.archived);
        return (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: spacing.md }}>
          {visibleChats.map(c => {
            const active = c.id === activeChatId;
            const isEditing = editingChatId === c.id;
            const isArchived = Boolean(c.archived);
            return (
              <div key={c.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, opacity: isArchived ? 0.65 : 1 }}>
                {isEditing ? (
                  <input
                    type="text"
                    value={editingTitle}
                    autoFocus
                    onChange={e => setEditingTitle(e.target.value)}
                    onBlur={() => void saveRenameChat(c.id, c.title)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void saveRenameChat(c.id, c.title);
                      } else if (e.key === 'Escape') {
                        setEditingChatId(null);
                      }
                    }}
                    style={{
                      padding: '4px 8px',
                      fontSize: 11,
                      fontFamily: fonts.sans,
                      borderRadius: radii.sm,
                      border: `1px solid ${colors.accent}`,
                      backgroundColor: colors.bgCard,
                      color: colors.text,
                      outline: 'none',
                      minWidth: 120,
                    }}
                  />
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void selectChat(c.id)}
                      style={{
                        padding: '4px 10px',
                        fontSize: 11,
                        fontFamily: fonts.sans,
                        borderRadius: radii.sm,
                        border: `1px solid ${active ? colors.text : colors.border}`,
                        backgroundColor: active ? colors.text : 'transparent',
                        color: active ? '#fff' : colors.textSecondary,
                        cursor: 'pointer',
                      }}
                    >
                      {isArchived ? `[Archived] ${c.title}` : c.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingChatId(c.id);
                        setEditingTitle(c.title);
                      }}
                      title="Edit chat title"
                      aria-label={`Edit chat title: ${c.title}`}
                      style={{
                        padding: '3px 6px',
                        fontSize: 11,
                        borderRadius: radii.sm,
                        border: `1px solid ${colors.border}`,
                        backgroundColor: 'transparent',
                        color: colors.textMuted,
                        cursor: 'pointer',
                      }}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleArchiveChat(c.id, !isArchived)}
                      title={isArchived ? 'Restore chat from archive' : 'Archive chat'}
                      aria-label={isArchived ? `Restore chat: ${c.title}` : `Archive chat: ${c.title}`}
                      style={{
                        padding: '3px 6px',
                        fontSize: 11,
                        borderRadius: radii.sm,
                        border: `1px solid ${colors.border}`,
                        backgroundColor: 'transparent',
                        color: colors.textMuted,
                        cursor: 'pointer',
                      }}
                    >
                      {isArchived ? 'Restore' : 'Archive'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteChat(c.id, c.title)}
                      title="Delete chat permanently"
                      aria-label={`Delete chat: ${c.title}`}
                      style={{
                        padding: '3px 6px',
                        fontSize: 11,
                        borderRadius: radii.sm,
                        border: `1px solid ${colors.border}`,
                        backgroundColor: 'transparent',
                        color: colors.textMuted,
                        cursor: 'pointer',
                      }}
                    >
                      ×
                    </button>
                  </>
                )}
              </div>
            );
          })}
          {archivedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowArchived(prev => !prev)}
              style={{
                padding: '4px 8px',
                fontSize: 11,
                fontFamily: fonts.sans,
                borderRadius: radii.sm,
                border: `1px dashed ${colors.border}`,
                backgroundColor: 'transparent',
                color: colors.textMuted,
                cursor: 'pointer',
              }}
            >
              {showArchived ? 'Hide archived' : `Show archived (${archivedCount})`}
            </button>
          )}
        </div>
        );
      })()}

      {/* Messages */}
      <div style={styles.messageArea} aria-live="polite" aria-label="Conversation messages">
        {messages.length === 0 && (
          <div style={styles.emptyState}>
            <div style={styles.emptyTitle}>What would you like to know?</div>
            <div style={styles.emptyHints}>
              {[
                { text: 'Summarize the key risks', prompt: 'Summarize the key risks in plain language' },
                { text: 'Draft an alternative clause', prompt: 'Draft an alternative clause for the most critical finding' },
                { text: 'What to fix first?', prompt: 'What should we prioritize fixing first?' },
              ].map(({ text, prompt }) => (
                <button
                  key={text}
                  style={{ ...styles.hint, ...(streaming ? { opacity: 0.4, cursor: 'not-allowed' } : {}) }}
                  disabled={streaming}
                  onClick={() => { setInput(prompt); inputRef.current?.focus(); }}
                  onMouseEnter={e => { if (!streaming) { e.currentTarget.style.borderColor = colors.textMuted; e.currentTarget.style.color = colors.text; } }}
                  onMouseLeave={e => { e.currentTarget.style.borderColor = colors.border; e.currentTarget.style.color = colors.textSecondary; }}
                >
                  {text}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg, i) => (
          <div
            key={`${msg.role}-${i}-${msg.content.length}`}
            style={msg.role === 'user' ? styles.userRow : styles.assistantRow}
          >
            <div style={msg.role === 'user' ? styles.userBubble : styles.assistantBubble}>
              {msg.role === 'assistant' && msg.content === '' && streaming ? (
                <span style={styles.thinking}>Thinking<span style={styles.thinkingDots}>...</span></span>
              ) : msg.role === 'assistant' ? (
                <div style={styles.messageText}>{renderMarkdown(msg.content)}</div>
              ) : (
                <div style={styles.messageText}>{msg.content}</div>
              )}
            </div>
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div style={styles.inputRow}>
        <textarea
          ref={inputRef}
          rows={2}
          aria-label="Ask a question about the analysis"
          placeholder={micActive && voiceListening ? 'Listening\u2026' : 'Ask a question about the analysis\u2026 (Shift+Enter for new line)'}
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          style={{
            ...styles.input,
            resize: 'vertical',
            minHeight: 44,
            maxHeight: 240,
            lineHeight: 1.5,
            borderColor: voiceListening ? 'rgba(180,60,40,0.4)' : undefined,
          }}
          disabled={streaming}
          autoFocus
          onFocus={e => { e.currentTarget.style.borderColor = colors.accent; }}
          onBlur={e => { e.currentTarget.style.borderColor = colors.border; }}
        />
        {voiceSupported && (
          <button
            onClick={handleMicToggle}
            disabled={streaming}
            title={micActive ? 'Stop listening' : 'Ask by voice'}
            style={{
              ...styles.micBtn,
              backgroundColor: micActive ? (voiceListening ? 'rgba(180,60,40,0.1)' : 'rgba(26,26,26,0.04)') : 'transparent',
              borderColor: micActive ? 'rgba(180,60,40,0.35)' : colors.border,
              opacity: streaming ? 0.3 : 1,
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={voiceListening ? '#b43c28' : colors.textMuted} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="2" width="6" height="12" rx="3"/>
              <path d="M19 10a7 7 0 0 1-14 0"/>
              <line x1="12" y1="19" x2="12" y2="22"/>
              <line x1="8" y1="22" x2="16" y2="22"/>
            </svg>
          </button>
        )}
        <button
          onClick={() => void sendMessage()}
          disabled={streaming || input.trim().length === 0}
          style={{
            ...styles.sendBtn,
            opacity: streaming || input.trim().length === 0 ? 0.4 : 1,
            cursor: streaming || input.trim().length === 0 ? 'not-allowed' : 'pointer',
          }}
        >
          Send
        </button>
      </div>
    </div>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────

const styles: Record<string, React.CSSProperties> = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    height: 'calc(100vh - 260px)',
    minHeight: 360,
    maxHeight: 'calc(100vh - 180px)',
  },

  header: {
    display: 'flex',
    alignItems: 'center',
    gap: spacing.md,
    paddingBottom: spacing.lg,
    borderBottom: `1px solid ${colors.border}`,
    marginBottom: spacing.lg,
  },
  headerDot: {
    width: 10,
    height: 10,
    borderRadius: '50%',
    backgroundColor: colors.accent,
    flexShrink: 0,
  },
  headerTitle: {
    fontFamily: fonts.serif,
    fontSize: 18,
    fontWeight: 400,
    color: colors.text,
    letterSpacing: -0.3,
  },
  headerSub: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
  },

  messageArea: {
    flex: 1,
    overflowY: 'auto' as const,
    display: 'flex',
    flexDirection: 'column',
    gap: spacing.lg,
    paddingBottom: spacing.lg,
  },

  emptyState: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    gap: spacing.xl,
    paddingTop: spacing.xxxl,
  },
  emptyTitle: {
    fontFamily: fonts.serif,
    fontSize: 20,
    fontWeight: 300,
    color: colors.textMuted,
    letterSpacing: -0.3,
  },
  emptyHints: {
    display: 'flex',
    flexWrap: 'wrap' as const,
    gap: spacing.sm,
    justifyContent: 'center',
    maxWidth: 500,
  },
  hint: {
    padding: '8px 16px',
    borderRadius: radii.pill,
    border: `1px solid ${colors.border}`,
    backgroundColor: 'transparent',
    color: colors.textSecondary,
    fontFamily: fonts.sans,
    fontSize: 12,
    cursor: 'pointer',
    transition: 'border-color 0.15s ease, color 0.15s ease',
  },

  userRow: {
    display: 'flex',
    justifyContent: 'flex-end',
  },
  assistantRow: {
    display: 'flex',
    justifyContent: 'flex-start',
  },
  userBubble: {
    maxWidth: '75%',
    padding: '10px 16px',
    borderRadius: `${radii.md}px ${radii.md}px 2px ${radii.md}px`,
    backgroundColor: colors.text,
    color: '#fff',
  },
  assistantBubble: {
    maxWidth: '85%',
    padding: '10px 16px',
    borderRadius: `${radii.md}px ${radii.md}px ${radii.md}px 2px`,
    backgroundColor: colors.bgPanel,
    color: colors.text,
    border: `1px solid ${colors.border}`,
  },
  messageText: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 1.6,
    whiteSpace: 'pre-wrap' as const,
    wordBreak: 'break-word' as const,
  },
  thinking: {
    fontFamily: fonts.sans,
    fontSize: 13,
    color: colors.textMuted,
  },
  thinkingDots: {
    animation: 'thinkingPulse 1.4s ease-in-out infinite',
  },

  inputRow: {
    display: 'flex',
    gap: spacing.sm,
    paddingTop: spacing.lg,
    borderTop: `1px solid ${colors.border}`,
  },
  input: {
    flex: 1,
    padding: '12px 16px',
    fontSize: 13,
    fontFamily: fonts.sans,
    color: colors.text,
    backgroundColor: colors.bgInput,
    border: `1.5px solid ${colors.border}`,
    borderRadius: radii.sm,
    boxSizing: 'border-box' as const,
    transition: 'border-color 0.2s ease',
  },
  sendBtn: {
    padding: '12px 24px',
    fontSize: 12,
    fontWeight: 600,
    fontFamily: fonts.sans,
    letterSpacing: 1,
    textTransform: 'uppercase' as const,
    color: '#fff',
    backgroundColor: colors.text,
    border: `2px solid ${colors.text}`,
    borderRadius: radii.sm,
    cursor: 'pointer',
    transition: 'opacity 0.2s ease',
    flexShrink: 0,
  },
  micBtn: {
    width: 42,
    height: 42,
    flexShrink: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '50%',
    border: `1.5px solid ${colors.border}`,
    backgroundColor: 'transparent',
    cursor: 'pointer',
    transition: 'background-color 0.2s ease, border-color 0.2s ease',
  },
};
