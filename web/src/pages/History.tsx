import { useMemo, useState } from 'react'
import { IconHistory, IconSearch } from '../components/Icons'
import { Drawer, SearchBox } from '../components/SessionBits'
import { Avatar, Badge, Empty, OsIcon } from '../components/ui'
import { dateTime } from '../lib/format'
import { matches } from '../lib/search'
import { computerName, statusOf, useStore } from '../lib/store'
import { PageHeader } from './Console'

function duration(from: string, to: string | null) {
  if (!to) return '—'
  const mins = Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000)
  if (mins < 60) return `${mins} min`
  return `${Math.floor(mins / 60)} h ${mins % 60} min`
}

export default function History() {
  const { sessions, loaded } = useStore()
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<'all' | 'attended' | 'unattended'>('all')
  const [selected, setSelected] = useState<number | null>(null)

  const rows = useMemo(() => sessions
    .filter((s) => mode === 'all' || s.mode === mode)
    .filter((s) => matches(s, query))
    .sort((a, b) => b.created_at.localeCompare(a.created_at)), [sessions, query, mode])
  const selectedSession = sessions.find((s) => s.id === selected)

  return (
    <div className="mx-auto max-w-[1280px] p-8">
      <PageHeader title="History" description="Every session, with who connected and what they did." />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex gap-1 rounded-lg bg-surface-2 p-1">
          {([['all', 'All'], ['attended', 'Attended'], ['unattended', 'Unattended']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setMode(k)}
              className={`h-7 rounded-md px-3 text-[13px] font-medium transition ${mode === k ? 'bg-surface text-fg shadow-card' : 'text-muted hover:text-fg'}`}>{label}</button>
          ))}
        </div>
        <div className="ml-auto"><SearchBox value={query} onChange={setQuery} placeholder="Search history…" /></div>
      </div>
      {!loaded ? <div className="skeleton h-64 rounded-xl" /> : rows.length === 0 ? (
        <div className="card">{query ? <Empty icon={<IconSearch />} title="Nothing found" /> : <Empty icon={<IconHistory />} title="No sessions yet" />}</div>
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-4 py-2.5 font-medium">Session</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Computer</th>
                <th className="px-4 py-2.5 font-medium">Technician</th>
                <th className="px-4 py-2.5 font-medium">Started</th>
                <th className="px-4 py-2.5 font-medium">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((s) => {
                const st = statusOf(s)
                return (
                  <tr key={s.id} onClick={() => setSelected(s.id)} className="cursor-pointer hover:bg-surface-2/60">
                    <td className="px-4 py-3">
                      <div className="font-medium text-fg">{s.name}</div>
                      <div className="text-[11.5px] text-muted">{s.mode === 'unattended' ? 'Unattended' : `Attended · ${s.code}`}</div>
                    </td>
                    <td className="px-4 py-3"><Badge tone={st.tone} dot>{st.label}</Badge></td>
                    <td className="px-4 py-3"><div className="flex items-center gap-2 text-fg-2"><OsIcon os={s.guest_info.os} className="size-3.5 text-muted" />{computerName(s) || '—'}</div></td>
                    <td className="px-4 py-3"><div className="flex items-center gap-2 text-fg-2"><Avatar name={s.created_by} size={22} />{s.created_by}</div></td>
                    <td className="px-4 py-3 whitespace-nowrap text-fg-2">{dateTime(s.created_at)}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted tabular-nums">{s.mode === 'unattended' ? '—' : duration(s.created_at, s.ended_at)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {selectedSession && <Drawer s={selectedSession} onClose={() => setSelected(null)} />}
    </div>
  )
}
