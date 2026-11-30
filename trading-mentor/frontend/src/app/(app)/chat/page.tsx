'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { Card, DataState, Empty, Notice, PageHeader } from '@/components/ui';
import { del, get, post } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useAsync } from '@/lib/hooks';
import { useSettings } from '@/lib/settings-context';
import type { ChatMessage, ChatReply, ChatSession } from '@/lib/types';

const SUGGESTIONS = [
  'Jak mi šel poslední měsíc?',
  'Kdy porušuji svá pravidla?',
  'Jaký je můj psychologický profil?',
  'Jaké jsou moje nejlepší a nejslabší hodiny a setupy?',
  'Shrň poslední report.',
];

export default function ChatPage() {
  const { timezone } = useSettings();
  const sessions = useAsync(() => get<ChatSession[]>('/chat/sessions'), []);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight });
  }, [messages]);

  const open = async (id: string | null) => {
    setError(null);
    setSessionId(id);
    if (!id) {
      setMessages([]);
      return;
    }
    try {
      setMessages(await get<ChatMessage[]>(`/chat/sessions/${id}/messages`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Konverzaci se nepodařilo načíst');
    }
  };

  const send = async (content: string) => {
    const message = content.trim();
    if (!message || busy) return;
    setBusy(true);
    setError(null);
    try {
      const reply = await post<ChatReply>('/chat/messages', { message, ...(sessionId ? { sessionId } : {}) });
      setSessionId(reply.sessionId);
      setMessages((m) => [...m, reply.userMessage, reply.mentorMessage]);
      setText('');
      if (!sessionId) sessions.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Odeslání selhalo');
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(text);
  };

  const remove = async (id: string) => {
    if (!window.confirm('Smazat tuto konverzaci?')) return;
    try {
      await del(`/chat/sessions/${id}`);
      if (id === sessionId) await open(null);
      sessions.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Smazání selhalo');
    }
  };

  return (
    <>
      <PageHeader title="Mentor" subtitle="Odpovídá jen z tvé historie, reportů a psychologického profilu. Nedává doporučení k obchodům." />
      <div className="chat-layout">
        <Card title="Konverzace" actions={<button type="button" className="btn btn-sm" onClick={() => void open(null)}>Nová</button>}>
          <div className="chat-sessions">
            <DataState state={sessions}>
              {(list) =>
                list.length === 0 ? (
                  <Empty>Zatím žádné konverzace.</Empty>
                ) : (
                  <>
                    {list.map((s) => (
                      <div key={s.id} className="row" style={{ flexWrap: 'nowrap' }}>
                        <button type="button" className={`btn btn-sm ${s.id === sessionId ? 'active' : ''}`} onClick={() => void open(s.id)} title={formatDateTime(s.createdAt, timezone)}>
                          {s.title}
                        </button>
                        <button type="button" className="btn btn-sm btn-ghost" aria-label={`Smazat konverzaci ${s.title}`} onClick={() => void remove(s.id)}>✕</button>
                      </div>
                    ))}
                  </>
                )
              }
            </DataState>
          </div>
        </Card>

        <Card>
          {error ? <Notice kind="error">{error}</Notice> : null}
          {messages.length === 0 ? (
            <div className="suggestions" aria-label="Nápady na otázky">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" className="btn btn-sm" disabled={busy} onClick={() => void send(s)}>{s}</button>
              ))}
            </div>
          ) : null}
          <div className="chat-thread" ref={threadRef} aria-live="polite" data-testid="chat-thread">
            {messages.length === 0 ? <Empty>Zeptej se na svoje výsledky, disciplínu, psychologii nebo vzory.</Empty> : null}
            {messages.map((m) => (
              <div key={m.id} className={`bubble ${m.role}${m.guard?.status === 'refused_input' || m.guard?.status === 'blocked_output' ? ' refused' : ''}`} data-role={m.role}>
                {m.content}
                {m.role === 'mentor' && m.sources.length > 0 ? (
                  <div className="sources">Zdroje: {m.sources.map((s) => s.label).join(' · ')}</div>
                ) : null}
              </div>
            ))}
            {busy ? <div className="bubble mentor muted">Mentor píše…</div> : null}
          </div>
          <form className="chat-input" onSubmit={submit} aria-label="Zpráva mentorovi">
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Zeptej se mentora…" maxLength={1000} aria-label="Zpráva" />
            <button type="submit" className="btn btn-primary" disabled={busy || text.trim().length === 0}>Odeslat</button>
          </form>
        </Card>
      </div>
    </>
  );
}
