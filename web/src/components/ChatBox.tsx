import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { type ChatMessage, type SupportSession, api, getUser, post } from '../lib/api'
import { computerName, isLive, useStore } from '../lib/store'
import { IconArrowRight, IconMonitor, IconX } from './Icons'
import { type Tone, useToast } from './ui'

// The chat box on the Support page: talk to the person at a computer without opening its
// session window. Messages pop up in a chat window on their screen; their answers come
// back here. The server keeps the conversation, so it is all still here after a reload.

const QUICK_REPLIES = ['One moment', 'Keep the computer on', 'All done']
const POLL_MS = 2500

const DOT: Record<Tone, string> = { ok: 'bg-ok', warn: 'bg-warn', danger: 'bg-danger', idle: 'bg-muted', accent: 'bg-accent' }

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const dayKey = (iso: string) => new Date(iso).toDateString()

function dayLabel(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
}

/** Adds newly fetched lines to the ones shown, without duplicates, oldest first. */
function merge(prev: ChatMessage[] | null, rows: ChatMessage[]): ChatMessage[] {
  if (!prev?.length) return rows
  if (!rows.length) return prev
  const seen = new Set(prev.map((m) => m.id))
  const fresh = rows.filter((m) => !seen.has(m.id))
  return fresh.length ? [...prev, ...fresh].sort((a, b) => a.id - b.id) : prev
}

export default function ChatBox({ s, status, onClose }: { s: SupportSession; status: { tone: Tone; label: string }; onClose: () => void }) {
  const { reload } = useStore()
  const toast = useToast()
  const me = getUser()
  const live = isLive(s)
  const [lines, setLines] = useState<ChatMessage[] | null>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const newestRef = useRef(0)
  const readRef = useRef(0)
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const after = newestRef.current
      const rows = await api<ChatMessage[]>(`/sessions/${s.id}/chat${after ? `?after=${after}` : ''}`)
      setLines((prev) => merge(prev, rows))
    } catch {
      setLines((prev) => prev ?? [])
    }
  }, [s.id])

  useEffect(() => { newestRef.current = lines?.length ? lines[lines.length - 1].id : 0 }, [lines])

  // Fetch now, whenever the session list sees a newer line, and every few seconds while open.
  useEffect(() => { load() }, [load, s.chat_last_id])
  useEffect(() => {
    const t = window.setInterval(() => { if (!document.hidden) load() }, POLL_MS)
    return () => window.clearInterval(t)
  }, [load])

  // Everything shown here counts as read: clears the badge on the session's row.
  useEffect(() => {
    if (lines === null) return
    const newestGuest = lines.reduce((n, m) => (m.from === 'guest' && m.id > n ? m.id : n), 0)
    if (newestGuest === 0 || (newestGuest <= readRef.current && s.chat_unread === 0)) return
    readRef.current = Math.max(readRef.current, newestGuest)
    post(`/sessions/${s.id}/chat/read`, { last_id: newestGuest }).then(() => reload()).catch(() => {})
  }, [lines, s.id, s.chat_unread, reload])

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }) }, [lines?.length])
  useEffect(() => { if (live) inputRef.current?.focus() }, [live, s.id])

  async function send(message: string) {
    const t = message.trim()
    if (!t || sending || !live) return
    setSending(true)
    try {
      const line = await post<ChatMessage>(`/sessions/${s.id}/chat`, { text: t })
      setLines((prev) => merge(prev, [line]))
      if (t === text.trim()) setText('')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'The message was not sent', 'danger')
    } finally {
      setSending(false)
      inputRef.current?.focus()
    }
  }

  const host = computerName(s)
  const showDays = !!lines?.some((m) => dayLabel(m.at) !== 'Today')

  return createPortal(
    <div role="dialog" aria-label={`Chat with ${s.name}`}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}
      style={{ right: 'max(1.25rem, calc((100vw - 1480px) / 2 + 1.25rem))' }}
      className="fixed bottom-5 z-40 flex h-[min(480px,calc(100vh-40px))] w-[340px] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-(--shadow-lg)">
      {/* ---- header ---- */}
      <div className="flex shrink-0 items-center gap-2.5 border-b border-line px-3.5 py-3">
        <span className="relative grid size-8 shrink-0 place-items-center rounded-lg bg-[#0d1730] text-white/70">
          <IconMonitor className="size-[15px]" strokeWidth={1.75} />
          <span className={`absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-(--surface) ${DOT[status.tone]}`} />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate font-mono text-[12.5px] font-bold tracking-wide text-fg">{s.name}</span>
          <span className="mt-0.5 block truncate text-[11px] text-muted">{status.label}{host ? ` · ${host}` : ''}</span>
        </span>
        <button type="button" onClick={onClose} aria-label="Close chat" title="Close (Esc)"
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-fg">
          <IconX className="size-[15px]" />
        </button>
      </div>

      {/* ---- messages ---- */}
      <div className="min-h-0 flex-1 overflow-auto bg-bg/60 px-3.5 py-3">
        <div className="mb-3 flex justify-center">
          <span className="rounded-full bg-surface-2 px-2.5 py-1 text-[10.5px] text-muted">
            {live ? "Messages pop up on the guest's screen" : 'The computer is not connected. You can read earlier messages.'}
          </span>
        </div>
        {lines === null ? (
          <div className="space-y-2">
            <div className="skeleton h-8 w-2/3 rounded-lg" />
            <div className="skeleton ml-auto h-8 w-1/2 rounded-lg" />
          </div>
        ) : lines.length === 0 ? (
          <p className="pt-6 text-center text-[12px] text-muted">No messages yet.</p>
        ) : lines.map((m, i) => {
          const mine = m.from === 'technician' && m.user_id === me?.id
          const right = m.from === 'technician'
          const newDay = showDays && (i === 0 || dayKey(lines[i - 1].at) !== dayKey(m.at))
          return (
            <div key={m.id}>
              {newDay && <div className="my-2.5 text-center text-[10.5px] font-medium text-muted">{dayLabel(m.at)}</div>}
              <div className={`mb-2.5 flex flex-col ${right ? 'items-end' : 'items-start'}`}>
                <div className={`max-w-[85%] rounded-xl px-3 py-2 text-[12.5px] leading-snug break-words whitespace-pre-wrap ${
                  mine ? 'bg-accent text-accent-fg' : right ? 'border border-accent/20 bg-accent-soft text-fg' : 'border border-line bg-surface text-fg shadow-(--shadow)'}`}>
                  {m.text}
                </div>
                <span className="mt-1 px-0.5 text-[10px] text-muted">
                  {mine ? `You · ${time(m.at)}` : right ? `${m.name} · ${time(m.at)}` : time(m.at)}
                </span>
              </div>
            </div>
          )
        })}
        <div ref={endRef} />
      </div>

      {/* ---- write ---- */}
      <div className="shrink-0 border-t border-line px-3 pt-2.5 pb-3">
        <div className="mb-2.5 flex flex-wrap gap-1.5">
          {QUICK_REPLIES.map((q) => (
            <button key={q} type="button" disabled={!live || sending} onClick={() => send(q)}
              className="h-6 rounded-full border border-line bg-surface px-2.5 text-[11px] text-fg-2 transition-colors hover:border-accent/40 hover:text-accent disabled:pointer-events-none disabled:opacity-50">
              {q}
            </button>
          ))}
        </div>
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); send(text) }}>
          <input ref={inputRef} value={text} maxLength={4000} disabled={!live} onChange={(e) => setText(e.target.value)}
            aria-label={`Message ${s.name}`}
            placeholder={live ? `Message ${s.name}…` : 'Available once the computer is connected'}
            className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 text-[12.5px] text-fg outline-none transition placeholder:text-muted focus:border-accent focus:ring-4 focus:ring-(--ring) disabled:bg-surface-2" />
          <button type="submit" disabled={!live || sending || !text.trim()} aria-label="Send"
            className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-50">
            <IconArrowRight className="size-4" />
          </button>
        </form>
      </div>
    </div>,
    document.body,
  )
}
