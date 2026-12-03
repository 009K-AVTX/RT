import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Logo } from '../components/AppShell'
import { IconArrowRight, IconExternal } from '../components/Icons'
import { PasswordInput } from '../components/PasswordInput'
import { type User, post, setAuth } from '../lib/api'

export default function Login() {
  const nav = useNavigate()
  const [params] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await post<{ token: string; user: User }>('/auth/login', { email, password })
      setAuth(res.token, res.user)
      const next = params.get('next')
      nav(next && next.startsWith('/') ? next : '/', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid min-h-full bg-bg lg:grid-cols-[1.1fr_1fr]">
      {/* product panel */}
      <ProductPanel />

      {/* form */}
      <div className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-[380px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden"><Logo /><span className="font-semibold">Remote Support</span></div>
          <h1 className="text-[26px] font-semibold tracking-tight text-fg">Welcome back</h1>
          <p className="mt-1.5 text-[14px] text-muted">Sign in to your technician console.</p>

          <form onSubmit={submit} className="mt-8 space-y-4">
            <div>
              <label className="label" htmlFor="email">Email</label>
              <input id="email" className="input h-10" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
            </div>
            <div>
              <label className="label" htmlFor="password">Password</label>
              <PasswordInput id="password" className="input h-10" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••••" />
            </div>
            {error && <p className="animate-enter rounded-lg border border-danger/20 bg-danger-soft px-3 py-2.5 text-[13px] text-danger">{error}</p>}
            <button className="btn-primary h-10 w-full text-[14px]" disabled={busy}>
              {busy ? <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" /> : <>Sign in<IconArrowRight /></>}
            </button>
          </form>

          <div className="mt-8 rounded-xl border border-line bg-surface p-4">
            <div className="text-[13px] font-medium text-fg">Need help from a technician?</div>
            <p className="mt-0.5 text-[12.5px] text-muted">If you were given a session code, join from here.</p>
            <Link to="/join" className="btn-secondary btn-sm mt-3"><IconExternal />Join a support session</Link>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ product panel ---- */
/* Decorative, pure CSS: a session window and the session queue, as the product looks. */

function ProductPanel() {
  return (
    <div className="relative hidden overflow-hidden border-r border-white/[0.06] bg-[#0b0d12] lg:flex lg:flex-col lg:gap-10 lg:p-12 xl:p-14 [@media(max-height:820px)]:gap-7 [@media(max-height:820px)]:py-10">
      {/* one soft light from the top right */}
      <div className="pointer-events-none absolute -top-48 right-[-10%] h-[520px] w-[720px] rounded-full bg-[#4f46e5]/20 blur-[140px]" />

      <header className="relative flex items-center gap-3 text-white">
        <Logo size={32} />
        <span className="text-[15px] font-semibold tracking-tight">Remote Support</span>
        <span className="ml-auto rounded-full border border-white/10 px-2.5 py-1 font-mono text-[10.5px] tracking-[0.12em] text-slate-400 uppercase">Technician console</span>
      </header>

      <div className="relative">
        <h2 className="text-[clamp(30px,3.1vw,56px)] leading-[1.06] font-semibold tracking-[-0.035em] text-white">
          Every computer gets<br />
          <span className="text-slate-500">its own window.</span>
        </h2>
        <p className="mt-5 max-w-[460px] text-[15px] min-[1800px]:text-[17px] leading-relaxed text-slate-400 [@media(max-height:820px)]:hidden">
          Work on several computers side by side. Chat, files and a terminal sit next to every screen, and team members can always see when they're being viewed.
        </p>
      </div>

      <Scene />

      <ol className="relative mt-auto grid grid-cols-3 gap-6 border-t border-white/[0.07] pt-6">
        {[
          ['Consent first', 'Nothing is shared until the team member clicks Allow.'],
          ['Always visible', 'A banner shows the team member who is connected.'],
          ['Fully audited', 'Every connection, file and command is logged.'],
        ].map(([title, text], i) => (
          <li key={title}>
            <div className="font-mono text-[11px] text-[#8b8bff]">0{i + 1}</div>
            <div className="mt-1.5 text-[13px] font-medium text-slate-200">{title}</div>
            <div className="mt-1 text-[12px] leading-snug text-slate-500">{text}</div>
          </li>
        ))}
      </ol>
    </div>
  )
}

function useClock(startSeconds: number) {
  const [t, setT] = useState(startSeconds)
  useEffect(() => {
    const id = window.setInterval(() => setT((v) => v + 1), 1000)
    return () => window.clearInterval(id)
  }, [])
  const m = Math.floor(t / 60), s = t % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function Scene() {
  return (
    <div className="relative pb-16 pl-12 [@media(max-height:820px)]:pb-0 [@media(max-height:820px)]:pl-0">
      <div className="relative ml-auto w-full max-w-[560px] min-[1800px]:max-w-[720px] [@media(max-height:820px)]:mx-0 [@media(max-height:820px)]:max-w-[480px]">
        <SessionWindowMock />
        <QueueMock />
      </div>
    </div>
  )
}

function SessionWindowMock() {
  const clock = useClock(23 * 60 + 8)
  return (
    <div className="relative w-full overflow-hidden rounded-xl border border-white/10 bg-[#12151d] shadow-[0_40px_80px_-24px_rgb(0_0_0/0.9),0_0_0_1px_rgb(0_0_0/0.4)]">
      {/* title bar */}
      <div className="flex h-9 items-center gap-2.5 border-b border-white/[0.06] px-3.5">
        <span className="flex gap-1.5">{[0, 1, 2].map((i) => <span key={i} className="size-2.5 rounded-full bg-white/[0.12]" />)}</span>
        <span className="ml-1.5 font-mono text-[11px] font-medium text-slate-200">ACCOUNTS-02</span>
        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-slate-400">Windows 11</span>
        <span className="ml-auto flex items-center gap-1.5 font-mono text-[10.5px] text-slate-400">
          <span className="size-1.5 rounded-full bg-emerald-400" />18 ms
        </span>
        <span className="font-mono text-[10.5px] text-slate-500">{clock}</span>
      </div>
      {/* toolbar */}
      <div className="flex h-8 items-center gap-1 border-b border-white/[0.06] px-2.5 text-[10.5px] text-slate-400">
        {['Display 1', 'Balanced', 'Ctrl+Alt+Del', 'Clipboard'].map((l) => <span key={l} className="rounded px-2 py-1 hover:bg-white/5">{l}</span>)}
        <span className="ml-auto flex gap-1">
          {['Chat', 'Files', 'Terminal'].map((l, i) => (
            <span key={l} className={`rounded px-2 py-1 ${i === 2 ? 'bg-[#7c7cff]/15 text-[#b4b4ff]' : ''}`}>{l}</span>
          ))}
        </span>
      </div>
      <div className="flex">
        {/* remote screen */}
        <div className="relative aspect-[16/10] flex-1 overflow-hidden bg-[radial-gradient(120%_90%_at_70%_110%,#1d6e8c_0%,#13355c_45%,#0d1a33_100%)]">
          {/* team member's banner: always shown while someone is connected */}
          <div className="absolute top-2 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-md bg-[#dc2626] py-1 pr-1 pl-2 text-[9.5px] font-medium whitespace-nowrap text-white shadow-lg">
            <span className="size-1.5 rounded-full bg-white motion-safe:animate-pulse" />
            Ama B. is connected
            <span className="rounded bg-white/20 px-1.5 py-0.5">Chat</span>
            <span className="rounded bg-white px-1.5 py-0.5 text-[#b91c1c]">End session</span>
          </div>
          {/* an app window on the remote desktop */}
          <div className="absolute top-[22%] left-[9%] w-[58%] overflow-hidden rounded-md bg-[#f4f6fa] shadow-2xl">
            <div className="flex h-4 items-center gap-1 bg-white px-1.5"><span className="h-1 w-10 rounded bg-slate-300" /><span className="ml-auto h-1 w-4 rounded bg-slate-200" /></div>
            <div className="grid grid-cols-4 gap-px bg-slate-200 p-px">
              {Array.from({ length: 24 }, (_, i) => (
                <span key={i} className={`h-[9px] ${i < 4 ? 'bg-slate-100' : i === 13 ? 'bg-[#c7d2fe]' : 'bg-white'}`}>
                  <span className={`m-[3px] block h-[3px] rounded-sm ${i < 4 ? 'w-2/3 bg-slate-400' : 'bg-slate-200'}`} style={i >= 4 ? { width: `${30 + ((i * 37) % 55)}%` } : undefined} />
                </span>
              ))}
            </div>
          </div>
          {/* error dialog the technician is fixing */}
          <div className="absolute top-[46%] left-[46%] w-[34%] rounded-md bg-white p-2 shadow-2xl">
            <div className="flex items-center gap-1.5"><span className="grid size-3 place-items-center rounded-full bg-amber-400 text-[7px] font-bold text-white">!</span><span className="h-1 w-14 rounded bg-slate-400" /></div>
            <span className="mt-1.5 block h-1 w-full rounded bg-slate-200" /><span className="mt-1 block h-1 w-3/4 rounded bg-slate-200" />
            <div className="mt-2 flex justify-end gap-1"><span className="h-2.5 w-7 rounded-sm bg-slate-200" /><span className="h-2.5 w-7 rounded-sm bg-[#2563eb]" /></div>
          </div>
          {/* taskbar */}
          <div className="absolute inset-x-0 bottom-0 flex h-5 items-center justify-center gap-1 bg-[#0b1220]/70 backdrop-blur">
            {[0, 1, 2, 3, 4].map((i) => <span key={i} className={`size-2.5 rounded-[3px] ${i === 2 ? 'bg-[#60a5fa]' : 'bg-white/25'}`} />)}
            <span className="absolute right-2 font-mono text-[8px] text-white/60">10:42</span>
          </div>
          {/* the technician's cursor */}
          <svg className="rt-cursor absolute drop-shadow-[0_2px_3px_rgb(0_0_0/0.5)]" width="14" height="14" viewBox="0 0 24 24">
            <path d="M4 2l16 10-7 1.5L9.5 21z" fill="white" stroke="#0b0d12" strokeWidth="1.4" strokeLinejoin="round" />
          </svg>
        </div>
        {/* terminal panel */}
        <div className="hidden w-[34%] shrink-0 border-l border-white/[0.06] bg-[#0d1016] p-2.5 font-mono text-[8.5px] leading-[1.55] text-slate-400 xl:block">
          <div className="mb-1.5 text-[9px] text-slate-500">PowerShell</div>
          <div><span className="text-[#8b8bff]">PS&gt;</span> Get-Service Spooler</div>
          <div className="text-slate-500">Status  Name</div>
          <div><span className="text-amber-400">Stopped</span> Spooler</div>
          <div className="mt-1"><span className="text-[#8b8bff]">PS&gt;</span> Restart-Service Spooler</div>
          <div className="mt-1"><span className="text-[#8b8bff]">PS&gt;</span> Get-Service Spooler</div>
          <div><span className="text-emerald-400">Running</span> Spooler</div>
          <div className="mt-1"><span className="text-[#8b8bff]">PS&gt;</span> <span className="inline-block h-2.5 w-1.5 translate-y-0.5 bg-slate-300 motion-safe:animate-pulse" /></div>
        </div>
      </div>
    </div>
  )
}

function QueueMock() {
  const a = useClock(12 * 60 + 44)
  const rows = [
    { host: 'RECEPTION-PC', os: 'Windows 11', state: a, tone: 'ok' as const },
    { host: 'ACCOUNTS-02', os: 'Windows 11', state: 'Window open', tone: 'active' as const },
    { host: 'STUDIO-MAC', os: 'macOS 15', state: 'Waiting for Allow', tone: 'wait' as const },
  ]
  return (
    <div className="absolute -bottom-16 -left-12 w-[250px] rounded-xl [@media(max-height:820px)]:hidden border border-white/10 bg-[#161a23]/95 p-1.5 shadow-[0_30px_60px_-20px_rgb(0_0_0/0.9)] backdrop-blur">
      <div className="flex items-center px-2 pt-1 pb-2">
        <span className="font-mono text-[10px] tracking-[0.12em] text-slate-500 uppercase">Sessions</span>
        <span className="ml-auto flex items-center gap-1.5 text-[10.5px] text-emerald-400">
          <span className="relative flex size-1.5"><span className="absolute inset-0 rounded-full bg-emerald-400 animate-ping-soft" /><span className="relative size-1.5 rounded-full bg-emerald-400" /></span>
          3 live
        </span>
      </div>
      {rows.map((r) => (
        <div key={r.host} className={`flex items-center gap-2.5 rounded-lg px-2 py-2 ${r.tone === 'active' ? 'bg-white/[0.06] ring-1 ring-[#7c7cff]/40' : ''}`}>
          <span className={`grid size-7 place-items-center rounded-md text-[10px] font-semibold ${r.tone === 'wait' ? 'bg-amber-400/10 text-amber-300' : 'bg-[#7c7cff]/12 text-[#b4b4ff]'}`}>{r.host.slice(0, 2)}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-mono text-[10.5px] text-slate-200">{r.host}</span>
            <span className="block text-[10px] text-slate-500">{r.os}</span>
          </span>
          <span className={`text-[10px] ${r.tone === 'ok' ? 'font-mono text-emerald-400' : r.tone === 'wait' ? 'text-amber-300' : 'text-[#b4b4ff]'}`}>{r.state}</span>
        </div>
      ))}
    </div>
  )
}
