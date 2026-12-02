import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Logo } from '../components/AppShell'
import { IconArrowRight, IconExternal, IconShield, IconTerminal } from '../components/Icons'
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
      <div className="relative hidden overflow-hidden bg-[#07090f] lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="pointer-events-none absolute -top-40 -left-40 size-[620px] rounded-full bg-[#5b5bf6]/25 blur-[120px]" />
        <div className="pointer-events-none absolute -right-32 bottom-[-180px] size-[520px] rounded-full bg-[#10b981]/15 blur-[120px]" />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgb(255_255_255/0.035)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.035)_1px,transparent_1px)] bg-[size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]" />

        <div className="relative flex items-center gap-3 text-white">
          <Logo size={34} />
          <span className="text-[15px] font-semibold tracking-tight">Remote Support</span>
        </div>

        <div className="relative">
          <h2 className="max-w-md text-[34px] leading-[1.15] font-semibold tracking-tight text-white">
            Fix any computer,<br /><span className="bg-gradient-to-r from-[#a5a5ff] to-[#6ee7b7] bg-clip-text text-transparent">from anywhere.</span>
          </h2>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-slate-400">
            Every session opens in its own window. Work on several computers side by side, with chat, files and a terminal one click away.
          </p>
          <MockWindows />
        </div>

        <div className="relative flex gap-6 text-[13px] text-slate-400">
          <span className="flex items-center gap-2"><IconShield className="size-4 text-emerald-400" />Customer consent on every session</span>
          <span className="flex items-center gap-2"><IconTerminal className="size-4 text-[#a5a5ff]" />Full audit trail</span>
        </div>
      </div>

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
              <input id="password" className="input h-10" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••••" />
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

/** Decorative preview of two session windows side by side. Pure CSS, no screenshots. */
function MockWindows() {
  return (
    <div className="relative mt-10 h-[260px] max-w-[520px]">
      {[
        { cls: 'left-0 top-6 rotate-[-2deg]', name: 'RECEPTION-PC', color: 'from-[#1e3a8a] to-[#312e81]', dot: 'bg-emerald-400' },
        { cls: 'left-[38%] top-0 rotate-[1.5deg]', name: 'ACCOUNTS-02', color: 'from-[#064e3b] to-[#134e4a]', dot: 'bg-[#a5a5ff]' },
      ].map((w, i) => (
        <div key={i} className={`absolute w-[62%] overflow-hidden rounded-xl border border-white/10 bg-[#0f131c] shadow-[0_30px_60px_-20px_rgb(0_0_0/0.8)] ${w.cls}`}>
          <div className="flex items-center gap-2 border-b border-white/5 px-3 py-2">
            <span className="flex gap-1"><span className="size-2 rounded-full bg-white/15" /><span className="size-2 rounded-full bg-white/15" /><span className="size-2 rounded-full bg-white/15" /></span>
            <span className={`ml-2 size-1.5 rounded-full ${w.dot}`} />
            <span className="font-mono text-[10px] text-slate-400">{w.name}</span>
            <span className="ml-auto rounded bg-white/5 px-1.5 py-0.5 text-[9px] text-slate-500">12 ms</span>
          </div>
          <div className={`relative h-[170px] bg-gradient-to-br ${w.color}`}>
            <div className="absolute top-4 left-4 h-16 w-28 rounded-md bg-white/10 backdrop-blur" />
            <div className="absolute top-4 left-36 h-24 w-20 rounded-md bg-white/[0.07]" />
            <div className="absolute right-0 bottom-0 left-0 flex h-6 items-center gap-1.5 bg-black/30 px-2">
              {[0, 1, 2, 3].map((j) => <span key={j} className="size-3 rounded-sm bg-white/20" />)}
            </div>
            {i === 1 && (
              <svg className="absolute top-[72px] left-[132px] drop-shadow" width="16" height="16" viewBox="0 0 24 24"><path d="M4 2l16 10-7 1.5L9.5 21z" fill="white" stroke="#000" strokeWidth="1.2" /></svg>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
