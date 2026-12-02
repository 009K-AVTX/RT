import { useMemo, useState } from 'react'
import type { Dialog } from '../components/AppShell'
import { IconGrid, IconHeadset, IconList, IconPlus, IconSearch } from '../components/Icons'
import { ConnectButton, Drawer, SessionMenu } from '../components/SessionBits'
import { Avatar, Badge, CopyButton, Empty, OsIcon } from '../components/ui'
import type { SupportSession } from '../lib/api'
import { ago } from '../lib/format'
import { computerName, isActive, statusOf, useStore } from '../lib/store'
import { PageHeader } from './Console'

type Filter = 'all' | 'connected' | 'waiting'

export function useViewMode(key: string): ['grid' | 'list', (v: 'grid' | 'list') => void] {
  const [v, setV] = useState<'grid' | 'list'>(() => (localStorage.getItem(key) as 'grid' | 'list') || 'grid')
  return [v, (x) => { localStorage.setItem(key, x); setV(x) }]
}

export function ViewToggle({ value, onChange }: { value: 'grid' | 'list'; onChange: (v: 'grid' | 'list') => void }) {
  return (
    <div className="flex rounded-lg border border-line bg-surface p-0.5 shadow-card">
      {([['grid', IconGrid], ['list', IconList]] as const).map(([v, Icon]) => (
        <button key={v} onClick={() => onChange(v)} title={v === 'grid' ? 'Cards' : 'List'}
          className={`grid h-7 w-8 place-items-center rounded-md ${value === v ? 'bg-surface-2 text-fg' : 'text-muted hover:text-fg'}`}><Icon className="size-4" /></button>
      ))}
    </div>
  )
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative w-64">
      <IconSearch className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
      <input className="input pl-9" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

export function matches(s: SupportSession, q: string) {
  const t = q.trim().toLowerCase()
  if (!t) return true
  return [s.name, s.code, computerName(s), s.guest_ip, s.created_by, s.guest_info.user, s.guest_info.os]
    .some((v) => v?.toLowerCase().includes(t))
}

export default function Sessions({ setDialog }: { setDialog: (d: Dialog) => void }) {
  const { sessions, loaded } = useStore()
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [view, setView] = useViewMode('rt_view_sessions')
  const [selected, setSelected] = useState<number | null>(null)

  const active = useMemo(() => sessions.filter((s) => s.mode === 'attended' && isActive(s)), [sessions])
  const counts = {
    all: active.length,
    connected: active.filter((s) => s.guest_connected).length,
    waiting: active.filter((s) => !s.guest_connected).length,
  }
  const rows = active
    .filter((s) => filter === 'all' || (filter === 'connected' ? s.guest_connected : !s.guest_connected))
    .filter((s) => matches(s, query))
    .sort((a, b) => Number(b.guest_connected) - Number(a.guest_connected) || b.created_at.localeCompare(a.created_at))

  const selectedSession = sessions.find((s) => s.id === selected)

  return (
    <div className="mx-auto max-w-[1280px] p-8">
      <PageHeader title="Support sessions" description="One-time codes for team members who need help right now.">
        <button className="btn-primary" onClick={() => setDialog('session')}><IconPlus />New session</button>
      </PageHeader>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex gap-1 rounded-lg bg-surface-2 p-1">
          {([['all', 'All'], ['connected', 'Connected'], ['waiting', 'Waiting for team member']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setFilter(k)}
              className={`flex h-7 items-center gap-2 rounded-md px-3 text-[13px] font-medium transition ${filter === k ? 'bg-surface text-fg shadow-card' : 'text-muted hover:text-fg'}`}>
              {label}<span className="text-[11px] text-muted tabular-nums">{counts[k]}</span>
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <SearchBox value={query} onChange={setQuery} placeholder="Name, code, computer, IP…" />
          <ViewToggle value={view} onChange={setView} />
        </div>
      </div>

      {!loaded ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-[188px] rounded-xl" />)}</div>
      ) : rows.length === 0 ? (
        <div className="card">
          {query || filter !== 'all'
            ? <Empty icon={<IconSearch />} title="No matching sessions">Try a different search or filter.</Empty>
            : <Empty icon={<IconHeadset />} title="No open sessions" action={<button className="btn-primary" onClick={() => setDialog('session')}><IconPlus />New session</button>}>
                Create a session and send the team member the code or link. They connect in under a minute.
              </Empty>}
        </div>
      ) : view === 'grid' ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((s) => <SessionCard key={s.id} s={s} onOpen={() => setSelected(s.id)} />)}
        </div>
      ) : (
        <SessionTable rows={rows} onOpen={setSelected} />
      )}

      {selectedSession && <Drawer s={selectedSession} onClose={() => setSelected(null)} />}
    </div>
  )
}

function SessionCard({ s, onOpen }: { s: SupportSession; onOpen: () => void }) {
  const st = statusOf(s)
  const host = computerName(s)
  return (
    <div onClick={onOpen} className="card group flex cursor-pointer flex-col p-4 transition hover:border-line-strong hover:shadow-pop">
      <div className="flex items-center justify-between">
        <Badge tone={st.tone} dot pulse={st.pulse}>{st.label}</Badge>
        <SessionMenu s={s} onDetails={onOpen} />
      </div>
      <div className="mt-3 truncate text-[15px] font-semibold text-fg">{s.name}</div>
      <div className="mt-3 flex items-center gap-3 rounded-lg border border-line bg-surface-2/50 px-3 py-2.5">
        <div className={`grid size-8 shrink-0 place-items-center rounded-lg ${host ? 'bg-surface text-fg-2' : 'bg-surface text-muted'}`}><OsIcon os={s.guest_info.os} className="size-4" /></div>
        <div className="min-w-0 flex-1 leading-tight">
          {host ? (
            <>
              <div className="truncate text-[13px] font-medium text-fg">{host}</div>
              <div className="truncate text-[11.5px] text-muted">{s.guest_info.user || 'user'}{s.guest_ip ? ` · ${s.guest_ip}` : ''}</div>
            </>
          ) : (
            <>
              <div className="text-[13px] text-fg-2">No computer yet</div>
              <div className="text-[11.5px] text-muted">Code <span className="font-mono font-semibold text-fg">{s.code}</span></div>
            </>
          )}
        </div>
        {!host && s.code && <CopyButton value={s.code} label="Copy" className="btn-ghost btn-sm" />}
      </div>
      <div className="mt-4 flex items-center gap-2">
        <Avatar name={s.created_by} size={22} />
        <span className="truncate text-xs text-muted">{s.created_by} · {ago(s.created_at)}</span>
        <div className="ml-auto"><ConnectButton s={s} size="btn-sm" /></div>
      </div>
    </div>
  )
}

export function SessionTable({ rows, onOpen, showMode }: { rows: SupportSession[]; onOpen: (id: number) => void; showMode?: boolean }) {
  return (
    <div className="card overflow-hidden">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            <th className="px-4 py-2.5 font-medium">Name</th>
            <th className="px-4 py-2.5 font-medium">Status</th>
            {showMode && <th className="px-4 py-2.5 font-medium">Type</th>}
            <th className="px-4 py-2.5 font-medium">Computer</th>
            <th className="px-4 py-2.5 font-medium">Technician</th>
            <th className="px-4 py-2.5 font-medium">Created</th>
            <th className="px-4 py-2.5" />
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((s) => {
            const st = statusOf(s)
            return (
              <tr key={s.id} onClick={() => onOpen(s.id)} className="cursor-pointer hover:bg-surface-2/60">
                <td className="px-4 py-3">
                  <div className="font-medium text-fg">{s.name}</div>
                  {s.code && <div className="font-mono text-[11.5px] text-muted">{s.code}</div>}
                </td>
                <td className="px-4 py-3"><Badge tone={st.tone} dot pulse={st.pulse}>{st.label}</Badge></td>
                {showMode && <td className="px-4 py-3 text-fg-2">{s.mode === 'unattended' ? 'Unattended' : 'Attended'}</td>}
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2 text-fg-2"><OsIcon os={s.guest_info.os} className="size-3.5 text-muted" />{computerName(s) || '—'}</div>
                  {s.guest_ip && <div className="text-[11.5px] text-muted">{s.guest_ip}</div>}
                </td>
                <td className="px-4 py-3"><div className="flex items-center gap-2 text-fg-2"><Avatar name={s.created_by} size={22} />{s.created_by}</div></td>
                <td className="px-4 py-3 whitespace-nowrap text-muted">{ago(s.created_at)}</td>
                <td className="px-4 py-3">
                  <div className="flex items-center justify-end gap-1"><ConnectButton s={s} size="btn-sm" /><SessionMenu s={s} onDetails={() => onOpen(s.id)} /></div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
