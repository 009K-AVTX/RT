import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useRef, useState } from 'react'
import type { GuestInfo } from '../lib/api'
import { bytes, dateTime } from '../lib/format'
import type { AgentMessage, SessionSocket } from '../lib/session'
import { IconArrowUp, IconDownload, IconFile, IconFolder, IconRefresh, IconUpload } from './Icons'

export type Bus = { subscribe: (fn: (m: AgentMessage) => void) => () => void }

const rid = () => Math.random().toString(36).slice(2, 10)

// ------------------------------------------------------------------ chat -------------

export type ChatLine = { id?: number; from: 'me' | 'guest' | 'technician' | 'system'; name: string; text: string; at: number }

export function ChatPanel({ lines, onSend, disabled }: { lines: ChatLine[]; onSend: (t: string) => void; disabled: boolean }) {
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => end.current?.scrollIntoView({ block: 'end' }), [lines.length])
  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-2 overflow-auto p-3">
        {lines.length === 0 && <p className="text-sm text-muted">Messages you send appear in a chat window on the team member's screen.</p>}
        {lines.map((l, i) => (
          <div key={l.id ?? `local-${i}`} className={l.from === 'me' ? 'text-right' : ''}>
            {l.from === 'system' ? (
              <div className="text-center text-xs text-muted">{l.text}</div>
            ) : (
              <div className={`inline-block max-w-[85%] rounded-xl px-3 py-2 text-left text-sm ${l.from === 'me' ? 'bg-accent text-white' : 'bg-surface-3 text-fg'}`}>
                {l.from !== 'me' && <div className="mb-0.5 text-xs font-medium text-accent">{l.name}</div>}
                <div className="whitespace-pre-wrap break-words">{l.text}</div>
              </div>
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="flex gap-2 border-t border-line p-3"
        onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onSend(text.trim()); setText('') } }}>
        <input className="flex-1 rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-white outline-none focus:border-accent"
          placeholder={disabled ? 'Team member not connected' : 'Message the team member…'} value={text} disabled={disabled} onChange={(e) => setText(e.target.value)} />
        <button className="btn-primary" disabled={disabled}>Send</button>
      </form>
    </div>
  )
}

// ------------------------------------------------------------------ files ------------

type Entry = { name: string; dir: boolean; size: number; mtime: number }
type Listing = { path: string; parent: string | null; entries: Entry[]; roots: string[]; home: string }
type Transfer = { req: string; name: string; dir: 'down' | 'up'; size: number; done: number; finished?: boolean; error?: string }

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function bytesToB64(buf: Uint8Array): string {
  let s = ''
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return btoa(s)
}

export function FilesPanel({ socket, bus, enabled }: { socket: SessionSocket; bus: Bus; enabled: boolean }) {
  const [listing, setListing] = useState<Listing | null>(null)
  const [pathInput, setPathInput] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [transfers, setTransfers] = useState<Transfer[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const pendingList = useRef<string | null>(null)
  const downloads = useRef(new Map<string, { name: string; parts: Uint8Array<ArrayBuffer>[] }>())
  const [dragging, setDragging] = useState(false)

  const list = (path: string) => {
    const req = rid()
    pendingList.current = req
    setError(null)
    socket.send({ type: 'fs_list', path, req })
  }

  useEffect(() => { if (enabled) list(listing?.path ?? '') }, [enabled]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => bus.subscribe((m) => {
    const req = m.req as string
    const upd = (fn: (t: Transfer) => Transfer) => setTransfers((ts) => ts.map((t) => (t.req === req ? fn(t) : t)))
    switch (m.type) {
      case 'fs_list_result':
        if (req === pendingList.current) {
          const l = m as unknown as Listing
          setListing(l)
          setPathInput(l.path)
          setSelected(null)
        }
        break
      case 'fs_download_begin':
        downloads.current.set(req, { name: m.name as string, parts: [] })
        setTransfers((ts) => [{ req, name: m.name as string, dir: 'down', size: m.size as number, done: 0 }, ...ts])
        break
      case 'fs_chunk': {
        const d = downloads.current.get(req)
        if (!d) break
        const part = b64ToBytes(m.data as string)
        d.parts.push(part)
        upd((t) => ({ ...t, done: t.done + part.length }))
        break
      }
      case 'fs_download_end': {
        const d = downloads.current.get(req)
        if (!d) break
        downloads.current.delete(req)
        const url = URL.createObjectURL(new Blob(d.parts))
        const a = document.createElement('a')
        a.href = url
        a.download = d.name
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 10000)
        upd((t) => ({ ...t, finished: true }))
        break
      }
      case 'fs_upload_done':
        upd((t) => ({ ...t, finished: true, done: t.size }))
        if (listing) list(listing.path)
        break
      case 'error':
        if (req === pendingList.current) setError(m.message as string)
        else if (req) upd((t) => ({ ...t, error: m.message as string }))
        break
    }
  }), [bus, listing]) // eslint-disable-line react-hooks/exhaustive-deps

  function download(e: Entry) {
    if (!listing) return
    socket.send({ type: 'fs_download', path: joinPath(listing.path, e.name), req: rid() })
  }

  async function upload(files: FileList | File[]) {
    if (!listing) return
    for (const file of Array.from(files)) {
      const req = rid()
      setTransfers((ts) => [{ req, name: file.name, dir: 'up', size: file.size, done: 0 }, ...ts])
      socket.send({ type: 'fs_upload_begin', req, dir: listing.path, name: file.name, path: joinPath(listing.path, file.name) })
      const CHUNK = 192 * 1024
      for (let off = 0; off < file.size; off += CHUNK) {
        // Don't queue the whole file in memory: wait while the socket is backed up.
        while (socket.buffered > 2 * 1024 * 1024) await new Promise((r) => setTimeout(r, 50))
        const buf = new Uint8Array(await file.slice(off, off + CHUNK).arrayBuffer())
        socket.send({ type: 'fs_upload_chunk', req, data: bytesToB64(buf) })
        setTransfers((ts) => ts.map((t) => (t.req === req ? { ...t, done: Math.min(file.size, off + CHUNK) } : t)))
      }
      socket.send({ type: 'fs_upload_end', req })
    }
  }

  if (!enabled) return <p className="p-4 text-sm text-muted">Files are available once the team member is connected.</p>

  return (
    <div className={`flex h-full flex-col text-sm ${dragging ? 'ring-2 ring-accent ring-inset' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length) upload(e.dataTransfer.files) }}>
      <div className="space-y-2 border-b border-line p-3">
        <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); list(pathInput) }}>
          <button type="button" className="btn-ghost btn-sm" title="Up one folder" disabled={!listing?.parent} onClick={() => listing?.parent && list(listing.parent)}><IconArrowUp /></button>
          <input className="min-w-0 flex-1 rounded-md border border-line bg-surface-2 px-2 py-1 font-mono text-xs text-white outline-none focus:border-accent" value={pathInput} onChange={(e) => setPathInput(e.target.value)} />
          <button type="button" className="btn-ghost btn-sm" title="Refresh" onClick={() => listing && list(listing.path)}><IconRefresh /></button>
        </form>
        <div className="flex flex-wrap gap-1">
          {listing?.home && <button className="rounded bg-surface-3 px-2 py-0.5 text-xs text-fg-2 hover:bg-line-strong" onClick={() => list(listing.home)}>Home</button>}
          {listing?.roots.map((r) => <button key={r} className="rounded bg-surface-3 px-2 py-0.5 text-xs text-fg-2 hover:bg-line-strong" onClick={() => list(r)}>{r}</button>)}
          <label className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded bg-accent px-2 py-0.5 text-xs text-white hover:bg-accent-hover">
            <IconUpload width={12} height={12} />Upload here
            <input type="file" multiple className="hidden" onChange={(e) => e.target.files && upload(e.target.files)} />
          </label>
        </div>
        {error && <p className="text-xs text-danger">{error}</p>}
      </div>
      <ul className="flex-1 overflow-auto py-1">
        {listing?.entries.map((e) => (
          <li key={e.name}
            className={`group flex cursor-default items-center gap-2 px-3 py-1 ${selected === e.name ? 'bg-surface-3' : 'hover:bg-surface-2'}`}
            onClick={() => setSelected(e.name)}
            onDoubleClick={() => (e.dir ? list(joinPath(listing.path, e.name)) : download(e))}>
            {e.dir ? <IconFolder className="shrink-0 text-warn" /> : <IconFile className="shrink-0 text-muted" />}
            <span className="min-w-0 flex-1 truncate text-fg">{e.name}</span>
            {!e.dir && <span className="text-xs text-muted">{bytes(e.size)}</span>}
            {!e.dir && (
              <button className="invisible rounded p-0.5 text-fg-2 group-hover:visible hover:bg-surface-3" title="Download" onClick={(ev) => { ev.stopPropagation(); download(e) }}>
                <IconDownload width={14} height={14} />
              </button>
            )}
          </li>
        ))}
        {listing && listing.entries.length === 0 && <li className="px-3 py-3 text-muted">This folder is empty.</li>}
      </ul>
      {transfers.length > 0 && (
        <div className="max-h-40 space-y-1.5 overflow-auto border-t border-line p-3 text-xs">
          {transfers.slice(0, 8).map((t) => (
            <div key={t.req}>
              <div className="flex justify-between text-fg-2">
                <span className="truncate">{t.dir === 'down' ? '↓' : '↑'} {t.name}</span>
                <span className={t.error ? 'text-danger' : 'text-muted'}>{t.error ? 'Failed' : t.finished ? 'Done' : `${Math.round((t.done / Math.max(1, t.size)) * 100)}%`}</span>
              </div>
              <div className="mt-0.5 h-1 rounded bg-surface-3"><div className="h-1 rounded bg-accent" style={{ width: `${(t.done / Math.max(1, t.size)) * 100}%` }} /></div>
            </div>
          ))}
        </div>
      )}
      <p className="border-t border-line px-3 py-2 text-xs text-muted">Double-click a folder to open it or a file to download it. Drop files here to upload.</p>
    </div>
  )
}

function joinPath(dir: string, name: string) {
  const sep = dir.includes('\\') ? '\\' : '/'
  return dir.endsWith(sep) ? dir + name : dir + sep + name
}

// ------------------------------------------------------------------ terminal ---------

export function TerminalPanel({ socket, bus, enabled, os }: { socket: SessionSocket; bus: Bus; enabled: boolean; os?: string }) {
  const host = useRef<HTMLDivElement>(null)
  const [generation, setGeneration] = useState(0)
  const [exited, setExited] = useState(false)

  useEffect(() => {
    if (!enabled || !host.current) return
    const id = rid()
    const term = new Terminal({ fontSize: 13, fontFamily: 'Consolas, Menlo, monospace', theme: { background: '#0a0d14', cursor: '#7c7cff', selectionBackground: '#7c7cff55' }, cursorBlink: true, convertEol: false })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(host.current)
    fit.fit()
    socket.send({ type: 'term_open', term: id, cols: term.cols, rows: term.rows })
    setExited(false)
    const sub = bus.subscribe((m) => {
      if (m.term !== id) return
      if (m.type === 'term_output') term.write(m.data as string)
      if (m.type === 'term_exit') { term.write('\r\n\x1b[90m[shell exited]\x1b[0m\r\n'); setExited(true) }
    })
    const data = term.onData((d) => socket.send({ type: 'term_input', term: id, data: d }))
    const ro = new ResizeObserver(() => {
      try { fit.fit() } catch { return }
      socket.send({ type: 'term_resize', term: id, cols: term.cols, rows: term.rows })
    })
    ro.observe(host.current)
    term.focus()
    return () => {
      sub()
      data.dispose()
      ro.disconnect()
      socket.send({ type: 'term_close', term: id })
      term.dispose()
    }
  }, [enabled, socket, bus, generation])

  if (!enabled) return <p className="p-4 text-sm text-muted">The terminal is available once the team member is connected.</p>
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-line px-3 py-2 text-xs text-muted">
        <span>{os?.toLowerCase().includes('windows') ? 'PowerShell' : 'Shell'} on the remote computer, as the signed-in user</span>
        {exited && <button className="text-accent underline" onClick={() => setGeneration((g) => g + 1)}>Restart</button>}
      </div>
      <div ref={host} className="min-h-0 flex-1 bg-[#0a0d14] p-1" />
    </div>
  )
}

// ------------------------------------------------------------------ info -------------

export function InfoPanel({ info, stats, ip }: { info: GuestInfo; stats: { cpu_percent?: number; ram_used?: number; ram_total?: number } | null; ip: string }) {
  const row = (k: string, v: React.ReactNode) => (
    <div className="grid grid-cols-[100px_1fr] gap-2 py-1"><dt className="text-muted">{k}</dt><dd className="break-words text-fg">{v || '—'}</dd></div>
  )
  return (
    <div className="h-full overflow-auto p-4 text-sm">
      {stats && (
        <div className="mb-4 grid grid-cols-2 gap-2">
          <Meter label="CPU" value={stats.cpu_percent ?? 0} text={`${Math.round(stats.cpu_percent ?? 0)}%`} />
          <Meter label="Memory" value={((stats.ram_used ?? 0) / Math.max(1, stats.ram_total ?? 1)) * 100} text={`${bytes(stats.ram_used)} / ${bytes(stats.ram_total)}`} />
        </div>
      )}
      <dl>
        {row('Computer', info.hostname)}
        {row('User', info.user)}
        {row('System', `${info.os ?? ''} ${info.arch ?? ''}`)}
        {row('Version', info.os_version)}
        {row('Processor', info.cpu ? `${info.cpu} (${info.cpu_count} cores)` : undefined)}
        {row('Memory', bytes(info.ram_total))}
        {row('Started', info.boot_time ? dateTime(new Date(info.boot_time * 1000).toISOString()) : undefined)}
        {row('Public IP', ip)}
        {row('Local IPs', info.local_ips?.join(', '))}
        {row('Agent', info.agent_version)}
      </dl>
      {info.disks && info.disks.length > 0 && (
        <div className="mt-4 space-y-2">
          <div className="text-xs font-medium uppercase tracking-wide text-muted">Disks</div>
          {info.disks.map((d) => (
            <Meter key={d.mount} label={d.mount} value={(d.used / Math.max(1, d.total)) * 100} text={`${bytes(d.total - d.used)} free of ${bytes(d.total)}`} />
          ))}
        </div>
      )}
    </div>
  )
}

function Meter({ label, value, text }: { label: string; value: number; text: string }) {
  const color = value > 90 ? 'bg-danger' : value > 75 ? 'bg-warn' : 'bg-accent'
  return (
    <div className="rounded-lg bg-surface-2 p-2">
      <div className="flex justify-between text-xs"><span className="text-fg-2">{label}</span><span className="text-muted">{text}</span></div>
      <div className="mt-1 h-1.5 rounded bg-surface-3"><div className={`h-1.5 rounded ${color}`} style={{ width: `${Math.min(100, value)}%` }} /></div>
    </div>
  )
}
