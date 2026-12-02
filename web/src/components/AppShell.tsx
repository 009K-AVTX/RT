import { useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { getUser, setAuth } from '../lib/api'
import { useAutoOpen } from '../lib/autoOpen'
import { computerName, isActive, isLive, statusOf, useStore } from '../lib/store'
import { type ThemePref, useTheme } from '../lib/theme'
import { openSessionWindow } from '../lib/windows'
import { AddComputerDialog, NewSessionDialog } from './Dialogs'
import {
  IconArrowRight, IconChevronDown, IconHeadset, IconHistory, IconHome, IconLaptop, IconLogout, IconMoon, IconPlus,
  IconSearch, IconServer, IconSun, IconUsers,
} from './Icons'
import { Avatar, Dropdown, MenuItem, OsIcon, StatusDot } from './ui'

export type Dialog = 'session' | 'computer' | null

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <span className="relative grid shrink-0 place-items-center rounded-[9px] bg-gradient-to-br from-[#7c7cff] to-[#4f46e5] text-white shadow-[0_4px_14px_-4px_rgb(99_102_241/0.7)]"
      style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 24" width={size * 0.56} height={size * 0.56} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M9 20h6M12 16v4" />
        <path d="m10 8.5 2 1.5-2 1.5" strokeWidth={2} />
      </svg>
    </span>
  )
}

export default function AppShell({ children, dialog, setDialog }: { children: React.ReactNode; dialog: Dialog; setDialog: (d: Dialog) => void }) {
  const user = getUser()
  const nav = useNavigate()
  const { sessions, reload, error, openWindows } = useStore()
  const [theme, setTheme] = useTheme()
  const [palette, setPalette] = useState(false)
  const autoOpen = useAutoOpen(sessions, openWindows)
  const blockedNames = autoOpen.blocked.map((id) => { const s = sessions.find((x) => x.id === id); return s ? computerName(s) || s.name : '' }).filter(Boolean)

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((p) => !p)
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  const counts = useMemo(() => ({
    sessions: sessions.filter((s) => s.mode === 'attended' && isActive(s)).length,
    waiting: sessions.filter((s) => s.mode === 'attended' && s.guest_connected && !s.ended_at).length,
    online: sessions.filter((s) => s.mode === 'unattended' && !s.ended_at && s.device_online).length,
    computers: sessions.filter((s) => s.mode === 'unattended' && !s.ended_at).length,
  }), [sessions])

  const items = [
    { to: '/', label: 'Overview', icon: IconHome, end: true },
    { to: '/sessions', label: 'Support sessions', icon: IconHeadset, count: counts.sessions || undefined, live: counts.waiting > 0 },
    { to: '/computers', label: 'Computers', icon: IconServer, count: counts.computers ? `${counts.online}/${counts.computers}` : undefined },
    { to: '/history', label: 'History', icon: IconHistory },
    ...(user?.role === 'admin' ? [{ to: '/team', label: 'Team', icon: IconUsers }] : []),
  ]

  return (
    <div className="flex h-full">
      <aside className="flex w-[248px] shrink-0 flex-col border-r border-line bg-surface">
        <div className="flex h-14 items-center gap-2.5 px-4">
          <Logo />
          <div className="min-w-0 leading-tight">
            <div className="text-[14px] font-semibold tracking-tight text-fg">Remote Support</div>
            <div className="text-[11px] text-muted">Technician console</div>
          </div>
        </div>

        <div className="px-3 pt-2 pb-3">
          <button className="btn-primary w-full" onClick={() => setDialog('session')}><IconPlus />New session</button>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-auto px-3">
          {items.map((it) => (
            <NavLink key={it.to} to={it.to} end={it.end}
              className={({ isActive }) => `group flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors ${isActive ? 'bg-accent-soft text-accent' : 'text-fg-2 hover:bg-surface-2 hover:text-fg'}`}>
              <it.icon className="size-[17px] shrink-0" />
              <span className="flex-1 truncate">{it.label}</span>
              {'live' in it && it.live && <StatusDot tone="warn" pulse />}
              {'count' in it && it.count !== undefined && <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] font-semibold text-muted tabular-nums group-[.active]:bg-accent/15">{it.count}</span>}
            </NavLink>
          ))}
        </nav>

        <div className="space-y-3 border-t border-line p-3">
          <ThemeSwitch value={theme} onChange={setTheme} />
          <Dropdown align="left" width="w-[224px]" trigger={(open, toggle) => (
            <button onClick={toggle} className={`flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-surface-2 ${open ? 'bg-surface-2' : ''}`}>
              <Avatar name={user?.name ?? '?'} size={30} />
              <div className="min-w-0 flex-1 leading-tight">
                <div className="truncate text-[13px] font-medium text-fg">{user?.name}</div>
                <div className="truncate text-[11px] text-muted capitalize">{user?.role}</div>
              </div>
              <IconChevronDown className="size-4 text-muted" />
            </button>
          )}>
            {(close) => (
              <>
                <div className="truncate px-2.5 py-2 text-xs text-muted">{user?.email}</div>
                <MenuItem onClick={() => { close(); setAuth(null); nav('/login') }}><IconLogout />Sign out</MenuItem>
              </>
            )}
          </Dropdown>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface/70 px-6 backdrop-blur">
          <button onClick={() => setPalette(true)}
            className="flex h-9 w-full max-w-md items-center gap-2.5 rounded-lg border border-line bg-surface-2/60 px-3 text-[13px] text-muted transition hover:border-line-strong">
            <IconSearch className="size-4" />
            <span className="flex-1 text-left">Search sessions, computers, actions…</span>
            <span className="kbd">Ctrl</span><span className="kbd -ml-1.5">K</span>
          </button>
          <div className="ml-auto flex items-center gap-2">
            <button onClick={() => autoOpen.setEnabled(!autoOpen.enabled)} role="switch" aria-checked={autoOpen.enabled}
              title="Open a window by itself for every team computer that comes online"
              className="flex items-center gap-2 rounded-full border border-line px-3 py-1 text-xs text-fg-2 transition hover:border-line-strong">
              <span className={`relative h-3.5 w-6 rounded-full transition ${autoOpen.enabled ? 'bg-accent' : 'bg-surface-3'}`}>
                <span className={`absolute top-0.5 size-2.5 rounded-full bg-white transition-all ${autoOpen.enabled ? 'left-3' : 'left-0.5'}`} />
              </span>
              Auto-open windows
            </button>
            <span className={`flex items-center gap-2 rounded-full border border-line px-3 py-1 text-xs ${error ? 'text-danger' : 'text-muted'}`}>
              <StatusDot tone={error ? 'danger' : 'ok'} pulse={!error} />{error ? 'Server unreachable' : 'Live'}
            </span>
          </div>
        </header>
        {autoOpen.blocked.length > 0 && (
          <div className="flex shrink-0 items-center gap-3 border-b border-warn/25 bg-warn-soft px-6 py-2.5 text-[13px] text-fg">
            <IconServer className="size-4 shrink-0 text-warn" />
            <span className="min-w-0 flex-1">
              <b className="font-semibold">{blockedNames.join(', ') || 'A computer'}</b> {autoOpen.blocked.length === 1 ? 'is' : 'are'} online, but the browser blocked {autoOpen.blocked.length === 1 ? 'its window' : 'their windows'}.
              {' '}<span className="text-fg-2">Allow pop-ups for this site (icon at the right of the address bar) so windows open by themselves.</span>
            </span>
            <button className="btn-primary btn-sm shrink-0" onClick={autoOpen.openBlocked}>Open now</button>
          </div>
        )}
        <main className="min-h-0 flex-1 overflow-auto">{children}</main>
      </div>

      {palette && <CommandPalette onClose={() => setPalette(false)} setDialog={setDialog} setTheme={setTheme} />}
      {dialog === 'session' && <NewSessionDialog onClose={() => setDialog(null)} onCreated={() => { reload(); nav('/sessions') }} />}
      {dialog === 'computer' && <AddComputerDialog onClose={() => setDialog(null)} />}
    </div>
  )
}

function ThemeSwitch({ value, onChange }: { value: ThemePref; onChange: (t: ThemePref) => void }) {
  const opts: [ThemePref, typeof IconSun, string][] = [['light', IconSun, 'Light'], ['dark', IconMoon, 'Dark'], ['system', IconLaptop, 'System']]
  return (
    <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-surface-2 p-0.5">
      {opts.map(([v, Icon, label]) => (
        <button key={v} title={label} onClick={() => onChange(v)}
          className={`flex h-7 items-center justify-center gap-1.5 rounded-md text-[11px] font-medium transition ${value === v ? 'bg-surface text-fg shadow-card' : 'text-muted hover:text-fg'}`}>
          <Icon className="size-3.5" />{label}
        </button>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ command palette --

type Cmd = { id: string; group: string; label: string; hint?: string; icon: React.ReactNode; run: () => void; keywords?: string }

function CommandPalette({ onClose, setDialog, setTheme }: { onClose: () => void; setDialog: (d: Dialog) => void; setTheme: (t: ThemePref) => void }) {
  const nav = useNavigate()
  const { sessions } = useStore()
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  const cmds: Cmd[] = useMemo(() => {
    const go = (to: string) => () => { nav(to); onClose() }
    const list: Cmd[] = []
    for (const s of sessions.filter((x) => !x.ended_at)) {
      const st = statusOf(s)
      list.push({
        id: `s${s.id}`, group: s.mode === 'unattended' ? 'Computers' : 'Support sessions',
        label: s.name, hint: isLive(s) ? 'Connect' : st.label,
        icon: <span className="relative"><OsIcon os={s.guest_info.os} className="size-4 text-muted" /></span>,
        keywords: `${s.code ?? ''} ${computerName(s)} ${s.guest_ip} ${s.guest_info.user ?? ''}`,
        run: () => { if (isLive(s)) openSessionWindow(s.id); else nav(s.mode === 'unattended' ? '/computers' : '/sessions'); onClose() },
      })
    }
    list.push(
      { id: 'new', group: 'Actions', label: 'New support session', icon: <IconPlus className="size-4" />, run: () => { onClose(); setDialog('session') } },
      { id: 'add', group: 'Actions', label: 'Add a computer', icon: <IconServer className="size-4" />, run: () => { onClose(); setDialog('computer') } },
      { id: 'light', group: 'Actions', label: 'Switch to light theme', icon: <IconSun className="size-4" />, run: () => { setTheme('light'); onClose() } },
      { id: 'dark', group: 'Actions', label: 'Switch to dark theme', icon: <IconMoon className="size-4" />, run: () => { setTheme('dark'); onClose() } },
      { id: 'g-o', group: 'Go to', label: 'Overview', icon: <IconHome className="size-4" />, run: go('/') },
      { id: 'g-s', group: 'Go to', label: 'Support sessions', icon: <IconHeadset className="size-4" />, run: go('/sessions') },
      { id: 'g-c', group: 'Go to', label: 'Computers', icon: <IconServer className="size-4" />, run: go('/computers') },
      { id: 'g-h', group: 'Go to', label: 'History', icon: <IconHistory className="size-4" />, run: go('/history') },
    )
    return list
  }, [sessions, nav, onClose, setDialog, setTheme])

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!t) return cmds
    return cmds.filter((c) => `${c.label} ${c.keywords ?? ''} ${c.group}`.toLowerCase().includes(t))
  }, [cmds, q])

  useEffect(() => setIdx(0), [q])
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${idx}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [idx])

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(filtered.length - 1, i + 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)) }
    if (e.key === 'Enter') { e.preventDefault(); filtered[idx]?.run() }
    if (e.key === 'Escape') onClose()
  }

  let lastGroup = ''
  return (
    <div className="animate-fade fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div className="animate-enter mx-auto mt-[12vh] w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-pop" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-line px-4">
          <IconSearch className="size-[18px] text-muted" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
            placeholder="Type a name, code, computer or command…" className="h-13 flex-1 bg-transparent text-[14px] text-fg outline-none placeholder:text-muted" />
          <span className="kbd">Esc</span>
        </div>
        <div ref={listRef} className="max-h-[50vh] overflow-auto p-1.5">
          {filtered.length === 0 && <div className="px-3 py-10 text-center text-[13px] text-muted">No results for “{q}”</div>}
          {filtered.map((c, i) => {
            const header = c.group !== lastGroup ? c.group : null
            lastGroup = c.group
            return (
              <div key={c.id}>
                {header && <div className="eyebrow px-2.5 pt-2.5 pb-1.5">{header}</div>}
                <button data-idx={i} onMouseMove={() => setIdx(i)} onClick={c.run}
                  className={`flex h-10 w-full items-center gap-3 rounded-lg px-2.5 text-left text-[13px] ${i === idx ? 'bg-surface-2 text-fg' : 'text-fg-2'}`}>
                  <span className="text-muted">{c.icon}</span>
                  <span className="flex-1 truncate">{c.label}</span>
                  {c.hint && <span className="text-[11px] text-muted">{c.hint}</span>}
                  {i === idx && <IconArrowRight className="size-3.5 text-muted" />}
                </button>
              </div>
            )
          })}
        </div>
        <div className="flex items-center gap-4 border-t border-line bg-surface-2/50 px-4 py-2 text-[11px] text-muted">
          <span className="flex items-center gap-1"><span className="kbd">↑</span><span className="kbd">↓</span> navigate</span>
          <span className="flex items-center gap-1"><span className="kbd">Enter</span> open</span>
        </div>
      </div>
    </div>
  )
}
