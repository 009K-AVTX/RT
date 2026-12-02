import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Dialog } from '../components/AppShell'
import { IconActivity, IconArrowRight, IconClock, IconHeadset, IconPlus, IconServer, IconWifi } from '../components/Icons'
import { ACTION_LABELS, ConnectButton, Drawer } from '../components/SessionBits'
import { Avatar, Badge, Empty, Modal, OsIcon } from '../components/ui'
import { type SupportSession, api, getUser } from '../lib/api'
import { ago } from '../lib/format'
import { computerName, isActive, statusOf, useStore } from '../lib/store'

type Activity = { at: string; action: string; user: string; detail: string; session_id: number; session: string }

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

export default function Overview({ setDialog }: { setDialog: (d: Dialog) => void }) {
  const { sessions, loaded } = useStore()
  const [activity, setActivity] = useState<Activity[] | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [allActivity, setAllActivity] = useState(false)
  const user = getUser()

  useEffect(() => {
    const load = () => api<Activity[]>('/activity?limit=10').then(setActivity).catch(() => setActivity([]))
    load()
    const t = window.setInterval(() => !document.hidden && load(), 8000)
    return () => window.clearInterval(t)
  }, [])

  const stats = useMemo(() => {
    const startOfDay = new Date()
    startOfDay.setHours(0, 0, 0, 0)
    const attended = sessions.filter((s) => s.mode === 'attended')
    const computers = sessions.filter((s) => s.mode === 'unattended' && !s.ended_at)
    return {
      live: sessions.filter((s) => !s.ended_at && s.operators > 0).length,
      ready: attended.filter((s) => !s.ended_at && s.guest_connected).length,
      waiting: attended.filter((s) => isActive(s) && !s.guest_connected).length,
      online: computers.filter((s) => s.device_online).length,
      computers: computers.length,
      today: attended.filter((s) => new Date(s.created_at) >= startOfDay).length,
    }
  }, [sessions])

  const attention = useMemo(() => {
    const rank = (s: SupportSession) => (s.guest_connected && !s.consent ? 0 : s.guest_connected && s.operators === 0 ? 1 : s.operators > 0 ? 2 : 3)
    return sessions
      .filter((s) => !s.ended_at && (s.mode === 'attended' ? s.guest_connected : s.device_online && s.operators > 0))
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, 6)
  }, [sessions])

  const selectedSession = sessions.find((s) => s.id === selected)

  return (
    <div className="mx-auto max-w-[1280px] p-8">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-7">
        <div>
          <div className="text-[13px] text-muted">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
          <h1 className="mt-1 text-[24px] font-semibold tracking-tight text-fg">{greeting()}, {user?.name.split(' ')[0]}</h1>
        </div>
        <div className="flex gap-2">
          <button className="btn-secondary" onClick={() => setDialog('computer')}><IconServer />Add computer</button>
          <button className="btn-primary" onClick={() => setDialog('session')}><IconPlus />New session</button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon={<IconActivity />} label="Live now" value={stats.live} hint="Sessions with a technician on screen" tone="accent" loading={!loaded} />
        <Stat icon={<IconHeadset />} label="Team members connected" value={stats.ready} hint={`${stats.waiting} code${stats.waiting === 1 ? '' : 's'} not used yet`} tone="ok" loading={!loaded} />
        <Stat icon={<IconWifi />} label="Computers online" value={stats.computers ? `${stats.online}/${stats.computers}` : '0'} hint="Unattended access" tone="sky" loading={!loaded} />
        <Stat icon={<IconClock />} label="Sessions today" value={stats.today} hint="Attended sessions created" tone="amber" loading={!loaded} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.35fr_1fr] lg:items-stretch">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <div>
              <h2 className="text-[14px] font-semibold text-fg">Ready for you</h2>
              <p className="text-xs text-muted">Team members who are connected, and sessions in progress</p>
            </div>
            <Link to="/sessions" className="btn-ghost btn-sm">All sessions<IconArrowRight /></Link>
          </div>
          {attention.length === 0 ? (
            <Empty icon={<IconHeadset />} title="Nobody is waiting"
              action={<button className="btn-primary" onClick={() => setDialog('session')}><IconPlus />New session</button>}>
              When a team member joins with their code, they show up here.
            </Empty>
          ) : (
            <ul className="divide-y divide-line">
              {attention.map((s) => {
                const st = statusOf(s)
                return (
                  <li key={s.id} onClick={() => setSelected(s.id)} className="flex cursor-pointer items-center gap-4 px-5 py-3.5 hover:bg-surface-2/60">
                    <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-fg-2"><OsIcon os={s.guest_info.os} className="size-[18px]" /></div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-medium text-fg">{s.name}</div>
                      <div className="truncate text-xs text-muted">{computerName(s) || 'Unknown computer'}{s.guest_info.user ? ` · ${s.guest_info.user}` : ''}{s.guest_ip ? ` · ${s.guest_ip}` : ''}</div>
                    </div>
                    <Badge tone={st.tone} dot pulse={st.pulse}>{st.label}</Badge>
                    <ConnectButton s={s} size="btn-sm" />
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {/* Same height as the card beside it: what doesn't fit fades out, "View more" opens the rest. */}
        <section className="card flex flex-col overflow-hidden">
          <div className="border-b border-line px-5 py-3.5">
            <h2 className="text-[14px] font-semibold text-fg">Recent activity</h2>
            <p className="text-xs text-muted">Everything is recorded in the audit log</p>
          </div>
          {activity === null ? (
            <div className="space-y-3 p-5">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skeleton h-8" />)}</div>
          ) : activity.length === 0 ? (
            <Empty icon={<IconActivity />} title="No activity yet">Sign-ins, connections and file transfers will appear here.</Empty>
          ) : (
            <>
              <div className="relative min-h-[280px] flex-1">
                <div className="absolute inset-0 overflow-hidden [mask-image:linear-gradient(to_bottom,black_78%,transparent)]">
                  <ActivityList items={activity} onOpen={setSelected} />
                </div>
              </div>
              <button onClick={() => setAllActivity(true)}
                className="flex items-center justify-center gap-1.5 border-t border-line py-3 text-[13px] font-medium text-fg-2 transition hover:bg-surface-2/60 hover:text-fg">
                View more<IconArrowRight className="size-3.5" />
              </button>
            </>
          )}
        </section>
      </div>

      {allActivity && <AllActivity onClose={() => setAllActivity(false)} onOpen={(id) => { setAllActivity(false); setSelected(id) }} />}
      {selectedSession && <Drawer s={selectedSession} onClose={() => setSelected(null)} />}
    </div>
  )
}

const TONES = {
  accent: 'bg-accent-soft text-accent',
  ok: 'bg-ok-soft text-ok',
  sky: 'bg-sky-500/12 text-sky-500',
  amber: 'bg-warn-soft text-warn',
}

function Stat({ icon, label, value, hint, tone, loading }: { icon: React.ReactNode; label: string; value: React.ReactNode; hint: string; tone: keyof typeof TONES; loading: boolean }) {
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-medium text-fg-2">{label}</span>
        <span className={`grid size-8 place-items-center rounded-lg [&_svg]:size-4 ${TONES[tone]}`}>{icon}</span>
      </div>
      {loading ? <div className="skeleton mt-3 h-8 w-16" /> : <div className="mt-2 text-[30px] font-semibold tracking-tight text-fg tabular-nums">{value}</div>}
      <div className="mt-0.5 text-xs text-muted">{hint}</div>
    </div>
  )
}

function ActivityList({ items, onOpen }: { items: Activity[]; onOpen: (sessionId: number) => void }) {
  return (
    <ol className="space-y-0.5 p-2">
      {items.map((a, i) => (
        <li key={i} className="flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2 hover:bg-surface-2/60" onClick={() => onOpen(a.session_id)}>
          {a.user ? <Avatar name={a.user} size={26} /> : <span className="grid size-[26px] shrink-0 place-items-center rounded-full bg-surface-2"><span className="size-1.5 rounded-full bg-muted" /></span>}
          <div className="min-w-0 flex-1 text-[13px] leading-snug">
            <div className="text-fg-2">
              {a.user && <b className="font-medium text-fg">{a.user} </b>}
              {ACTION_LABELS[a.action] ?? a.action}
              <span className="text-muted"> · {a.session}</span>
            </div>
            <div className="text-[11.5px] text-muted">{ago(a.at)}</div>
          </div>
        </li>
      ))}
    </ol>
  )
}

function AllActivity({ onClose, onOpen }: { onClose: () => void; onOpen: (sessionId: number) => void }) {
  const [items, setItems] = useState<Activity[] | null>(null)
  useEffect(() => { api<Activity[]>('/activity?limit=200').then(setItems).catch(() => setItems([])) }, [])
  return (
    <Modal title="All activity" description="The latest 200 events across every session and computer." onClose={onClose} width="max-w-xl">
      <div className="-mx-4 -mb-2 max-h-[65vh] overflow-y-auto">
        {items === null
          ? <div className="space-y-3 px-4">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton h-8" />)}</div>
          : <ActivityList items={items} onOpen={onOpen} />}
      </div>
    </Modal>
  )
}
