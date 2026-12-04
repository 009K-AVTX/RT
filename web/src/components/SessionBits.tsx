import { useEffect, useState } from 'react'
import { type SupportSession, api, joinUrl, patch, post } from '../lib/api'
import { ago, bytes, dateTime, osIcon } from '../lib/format'
import { computerName, isLive, statusOf, useStore } from '../lib/store'
import { closeSessionWindow, openSessionWindow } from '../lib/windows'
import { IconCopy, IconExternal, IconMaximize, IconMore, IconPower, IconSearch, IconTrash, IconX } from './Icons'
import { Avatar, Badge, CopyButton, CopyField, Dropdown, MenuItem, OsIcon, useToast } from './ui'

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative w-64">
      <IconSearch className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
      <input className="input pl-9" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

export function ConnectButton({ s, size = '' }: { s: SupportSession; size?: string }) {
  const { openWindows } = useStore()
  const isOpen = openWindows.has(s.id)
  const live = isLive(s)
  if (s.ended_at) return null
  if (!live && !isOpen && s.mode === 'attended' && s.code && !s.guest_connected) {
    return <CopyButton value={joinUrl(s.code)} label="Copy link" className={`btn-secondary ${size}`} />
  }
  if (!live && !isOpen && s.mode === 'unattended') {
    return <button className={`btn-secondary ${size}`} disabled title="The computer is offline">Offline</button>
  }
  return (
    <button className={`${isOpen ? 'btn-secondary' : 'btn-primary'} ${size}`} disabled={!live && !isOpen}
      title={isOpen ? 'Bring the session window to the front' : live ? 'Opens in a new window' : 'Not connected yet'}
      onClick={(e) => { e.stopPropagation(); openSessionWindow(s.id, { isOpen }) }}>
      {isOpen ? <IconMaximize /> : <IconExternal />}{isOpen ? 'Show window' : 'Connect'}
    </button>
  )
}

export function useEndSession() {
  const { reload } = useStore()
  const toast = useToast()
  return async (s: SupportSession) => {
    if (s.mode === 'unattended') {
      if (!s.device || !confirm(`Remove ${s.name}? The agent on that computer will be disabled and it disappears from your list.`)) return false
      await post(`/devices/${s.device.id}/remove`)
      toast(`${s.name} removed`)
    } else {
      if (!confirm(`End “${s.name}”? The team member is disconnected and the code stops working.`)) return false
      await post(`/sessions/${s.id}/end`)
      toast('Session ended')
    }
    closeSessionWindow(s.id)
    reload()
    return true
  }
}

export function SessionMenu({ s, onDetails }: { s: SupportSession; onDetails?: () => void }) {
  const end = useEndSession()
  const toast = useToast()
  return (
    <Dropdown trigger={(open, toggle) => (
      <button className={`btn-ghost btn-icon h-8 w-8 ${open ? 'bg-surface-2' : ''}`} onClick={(e) => { e.stopPropagation(); toggle() }} aria-label="More"><IconMore /></button>
    )}>
      {(close) => (
        <div onClick={(e) => e.stopPropagation()}>
          {onDetails && <MenuItem onClick={() => { close(); onDetails() }}>Details & notes</MenuItem>}
          {s.code && !s.ended_at && (
            <MenuItem onClick={async () => { close(); await navigator.clipboard.writeText(joinUrl(s.code!)); toast('Link copied') }}><IconCopy />Copy team member link</MenuItem>
          )}
          {!s.ended_at && (
            <MenuItem danger onClick={() => { close(); end(s) }}>
              {s.mode === 'unattended' ? <><IconTrash />Remove computer</> : <><IconPower />End session</>}
            </MenuItem>
          )}
        </div>
      )}
    </Dropdown>
  )
}

export type AuditRow = { at: string; action: string; user: string; detail: string; ip: string }

export const ACTION_LABELS: Record<string, string> = {
  session_created: 'created the session',
  agent_connected: 'Computer connected',
  agent_offline: 'Computer went offline',
  consent_granted: 'Team member allowed access',
  consent_declined: 'Team member refused access',
  operator_joined: 'opened the screen',
  operator_left: 'closed the screen',
  term_open: 'opened a terminal',
  fs_download: 'downloaded a file',
  fs_upload_begin: 'uploaded a file',
  session_ended: 'ended the session',
  guest_ended_session: 'Team member ended the session',
  privacy_on: 'hid the screen of the computer',
  privacy_off: 'showed the screen of the computer again',
}

export function Drawer({ s, onClose }: { s: SupportSession; onClose: () => void }) {
  const { reload } = useStore()
  const end = useEndSession()
  const [name, setName] = useState(s.name)
  const [notes, setNotes] = useState(s.notes)
  const [audit, setAudit] = useState<AuditRow[] | null>(null)
  const toast = useToast()
  const st = statusOf(s)
  const g = s.guest_info

  useEffect(() => { setName(s.name); setNotes(s.notes) }, [s.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    api<AuditRow[]>(`/sessions/${s.id}/audit`).then(setAudit).catch(() => setAudit([]))
  }, [s.id, s.guest_connected, s.operators, s.consent])
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [onClose])

  async function save(fields: { name?: string; notes?: string }) {
    await patch(`/sessions/${s.id}`, fields)
    toast('Saved')
    reload()
  }

  const facts: [string, React.ReactNode][] = [
    ['Computer', computerName(s) || '—'],
    ['Signed-in user', g.user || '—'],
    ['System', g.os ? <span className="inline-flex items-center gap-1.5"><OsIcon os={g.os} className="size-3.5" />{osIcon(g.os)} · {g.os} {g.arch}</span> : '—'],
    ['Memory', bytes(g.ram_total)],
    ['Public IP', s.guest_ip || '—'],
    ['Local IPs', g.local_ips?.join(', ') || '—'],
    ['Agent', g.agent_version || '—'],
    ['Created', `${dateTime(s.created_at)} by ${s.created_by}`],
  ]
  if (s.ended_at) facts.push(['Ended', dateTime(s.ended_at)])

  return (
    <div className="animate-fade fixed inset-0 z-40 bg-black/30" onMouseDown={onClose}>
      <aside className="animate-enter absolute top-0 right-0 flex h-full w-[440px] max-w-full flex-col border-l border-line bg-surface shadow-pop" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <div className="grid size-10 place-items-center rounded-xl bg-surface-2 text-fg-2"><OsIcon os={g.os} className="size-5" /></div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-semibold text-fg">{s.name}</div>
            <div className="mt-0.5"><Badge tone={st.tone} dot pulse={st.pulse}>{st.label}</Badge></div>
          </div>
          <button className="btn-ghost btn-icon" onClick={onClose} aria-label="Close"><IconX /></button>
        </div>

        <div className="flex-1 space-y-6 overflow-auto p-5">
          {!s.ended_at && (
            <div className="flex gap-2">
              <div className="flex-1 [&>button]:w-full"><ConnectButton s={s} /></div>
              <button className="btn-danger" onClick={async () => { if (await end(s)) onClose() }}>
                {s.mode === 'unattended' ? <><IconTrash />Remove</> : <><IconPower />End</>}
              </button>
            </div>
          )}

          <div>
            <label className="label">Name</label>
            <input className="input" value={name} disabled={!!s.ended_at} onChange={(e) => setName(e.target.value)}
              onBlur={() => name.trim() && name !== s.name && save({ name })} />
          </div>

          {s.code && !s.ended_at && <CopyField label="Team member link" value={joinUrl(s.code)} hint={`Code ${s.code}${s.expires_at ? ` · expires ${dateTime(s.expires_at)}` : ''}`} />}

          <div>
            <div className="eyebrow mb-2">Computer</div>
            <dl className="divide-y divide-line rounded-xl border border-line">
              {facts.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[120px_1fr] gap-3 px-3.5 py-2 text-[13px]">
                  <dt className="text-muted">{k}</dt><dd className="min-w-0 break-words text-fg">{v}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div>
            <label className="label">Notes</label>
            <textarea className="input h-auto min-h-24 py-2 leading-relaxed" value={notes} placeholder="What was done, ticket number…"
              onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== s.notes && save({ notes })} />
          </div>

          <div>
            <div className="eyebrow mb-3">Activity</div>
            {audit === null ? (
              <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-9" />)}</div>
            ) : audit.length === 0 ? <p className="text-[13px] text-muted">No activity yet.</p> : (
              <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-[13px] before:w-px before:bg-line">
                {audit.map((a, i) => (
                  <li key={i} className="relative flex gap-3">
                    {a.user ? <Avatar name={a.user} size={27} /> : <span className="relative z-10 grid size-[27px] place-items-center rounded-full border border-line bg-surface"><span className="size-2 rounded-full bg-muted/60" /></span>}
                    <div className="min-w-0 pt-0.5 text-[13px]">
                      <div className="text-fg-2">{a.user && <b className="font-medium text-fg">{a.user} </b>}{ACTION_LABELS[a.action] ?? a.action}</div>
                      <div className="truncate text-xs text-muted">{ago(a.at)}{a.detail ? ` · ${a.detail}` : ''}{a.ip ? ` · ${a.ip}` : ''}</div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </aside>
    </div>
  )
}
