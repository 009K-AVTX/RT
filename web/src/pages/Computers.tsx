import { useMemo, useState } from 'react'
import type { Dialog } from '../components/AppShell'
import { IconPlus, IconSearch, IconServer } from '../components/Icons'
import { ConnectButton, Drawer, SessionMenu } from '../components/SessionBits'
import { Badge, Empty, OsIcon } from '../components/ui'
import type { SupportSession } from '../lib/api'
import { ago, bytes, osIcon } from '../lib/format'
import { computerName, statusOf, useStore } from '../lib/store'
import { PageHeader } from './Console'
import { SearchBox, SessionTable, ViewToggle, matches, useViewMode } from './Sessions'

export default function Computers({ setDialog }: { setDialog: (d: Dialog) => void }) {
  const { sessions, loaded } = useStore()
  const [query, setQuery] = useState('')
  const [onlyOnline, setOnlyOnline] = useState(false)
  const [view, setView] = useViewMode('rt_view_computers')
  const [selected, setSelected] = useState<number | null>(null)

  const all = useMemo(() => sessions.filter((s) => s.mode === 'unattended' && !s.ended_at), [sessions])
  const online = all.filter((s) => s.device_online).length
  const rows = all
    .filter((s) => (!onlyOnline || s.device_online) && matches(s, query))
    .sort((a, b) => Number(b.device_online) - Number(a.device_online) || a.name.localeCompare(b.name))
  const selectedSession = sessions.find((s) => s.id === selected)

  return (
    <div className="mx-auto max-w-[1280px] p-8">
      <PageHeader title="Computers" description="Managed computers you can reach without a code.">
        <button className="btn-primary" onClick={() => setDialog('computer')}><IconPlus />Add computer</button>
      </PageHeader>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-4 text-[13px]">
          <span className="text-fg-2"><b className="font-semibold text-fg tabular-nums">{all.length}</b> computers</span>
          <span className="flex items-center gap-1.5 text-fg-2"><span className="size-2 rounded-full bg-ok" /><b className="font-semibold text-fg tabular-nums">{online}</b> online</span>
        </div>
        <label className="ml-2 flex cursor-pointer items-center gap-2 text-[13px] text-fg-2">
          <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={onlyOnline} onChange={(e) => setOnlyOnline(e.target.checked)} />Online only
        </label>
        <div className="ml-auto flex items-center gap-2">
          <SearchBox value={query} onChange={setQuery} placeholder="Name, hostname, user, IP…" />
          <ViewToggle value={view} onChange={setView} />
        </div>
      </div>

      {!loaded ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-[208px] rounded-xl" />)}</div>
      ) : rows.length === 0 ? (
        <div className="card">
          {query || onlyOnline
            ? <Empty icon={<IconSearch />} title="No matching computers">Try a different search.</Empty>
            : <Empty icon={<IconServer />} title="No computers yet" action={<button className="btn-primary" onClick={() => setDialog('computer')}><IconPlus />Add computer</button>}>
                Install the agent once on computers you manage, then connect any time with one click.
              </Empty>}
        </div>
      ) : view === 'grid' ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((s) => <ComputerCard key={s.id} s={s} onOpen={() => setSelected(s.id)} />)}
        </div>
      ) : (
        <SessionTable rows={rows} onOpen={setSelected} />
      )}

      {selectedSession && <Drawer s={selectedSession} onClose={() => setSelected(null)} />}
    </div>
  )
}

function ComputerCard({ s, onOpen }: { s: SupportSession; onOpen: () => void }) {
  const st = statusOf(s)
  const g = s.guest_info
  const disk = g.disks?.[0]
  const diskPct = disk ? (disk.used / Math.max(1, disk.total)) * 100 : 0
  return (
    <div onClick={onOpen} className={`card flex cursor-pointer flex-col p-4 transition hover:border-line-strong hover:shadow-pop ${s.device_online ? '' : 'opacity-80'}`}>
      <div className="flex items-start gap-3">
        <div className={`relative grid size-11 shrink-0 place-items-center rounded-xl border ${s.device_online ? 'border-ok/25 bg-ok-soft text-ok' : 'border-line bg-surface-2 text-muted'}`}>
          <OsIcon os={g.os || s.device?.os} className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold text-fg">{s.name}</div>
          <div className="truncate text-xs text-muted">{computerName(s) || '—'} · {osIcon(g.os || s.device?.os)}</div>
        </div>
        <SessionMenu s={s} onDetails={onOpen} />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-[12px]">
        <Fact k="User" v={g.user} />
        <Fact k="IP" v={s.guest_ip} />
        <Fact k="Memory" v={g.ram_total ? bytes(g.ram_total) : undefined} />
        <Fact k={s.device_online ? 'Status' : 'Last seen'} v={s.device_online ? 'Online now' : ago(s.device?.last_seen)} />
      </div>
      {disk && (
        <div className="mt-3">
          <div className="flex justify-between text-[11px] text-muted"><span>Disk {disk.mount}</span><span>{bytes(disk.total - disk.used)} free</span></div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div className={`h-full rounded-full ${diskPct > 90 ? 'bg-danger' : diskPct > 75 ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${diskPct}%` }} />
          </div>
        </div>
      )}
      <div className="mt-4 flex items-center gap-2 border-t border-line pt-3">
        <Badge tone={st.tone} dot pulse={st.pulse}>{st.label}</Badge>
        <div className="ml-auto"><ConnectButton s={s} size="btn-sm" /></div>
      </div>
    </div>
  )
}

function Fact({ k, v }: { k: string; v?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-muted">{k}</div>
      <div className="truncate font-medium text-fg-2">{v || '—'}</div>
    </div>
  )
}
