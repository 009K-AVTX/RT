import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Logo } from '../components/AppShell'
import { IconArrowRight, IconCheck, IconDownload, IconShield } from '../components/Icons'
import { Avatar, OsIcon } from '../components/ui'
import { apiUrl, connectorServer } from '../lib/api'
import { bytes } from '../lib/format'

/** Download link; tells the server which site this is, so it writes the right address onto the connector. */
const downloadUrl = (path: string) => `${apiUrl(path)}?site=${encodeURIComponent(connectorServer())}`

type Lookup = { code: string; technician: string; org: string; connected: boolean }
type Build = { os: 'windows' | 'mac' | 'linux'; filename: string; size: number; url: string }

function detectOs(): Build['os'] {
  const ua = navigator.userAgent.toLowerCase()
  if (ua.includes('win')) return 'windows'
  if (ua.includes('mac')) return 'mac'
  return 'linux'
}

const OS_LABEL = { windows: 'Windows', mac: 'macOS', linux: 'Linux' }
const CODE_LEN = 6

export default function Join() {
  const [params] = useSearchParams()
  const [chars, setChars] = useState<string[]>(() => {
    const c = (params.get('code') ?? '').toUpperCase().slice(0, CODE_LEN).split('')
    return Array.from({ length: CODE_LEN }, (_, i) => c[i] ?? '')
  })
  const [session, setSession] = useState<Lookup | null>(null)
  const [builds, setBuilds] = useState<Build[]>([])
  const [org, setOrg] = useState('Remote Support')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const inputs = useRef<(HTMLInputElement | null)[]>([])
  const os = detectOs()
  const code = chars.join('')

  useEffect(() => {
    fetch(apiUrl('/api/connector')).then((r) => r.json()).then((b) => { setBuilds(b.builds ?? []); if (b.org) setOrg(b.org) }).catch(() => setBuilds([]))
  }, [])

  const lookup = useCallback(async (c: string) => {
    const clean = c.toUpperCase().trim()
    if (clean.length < CODE_LEN) return
    setBusy(true)
    setError(null)
    try {
      const r = await fetch(apiUrl(`/api/connector/session/${encodeURIComponent(clean)}`))
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail ?? 'That session code is not valid')
      setSession(await r.json())
    } catch (err) {
      setSession(null)
      setError(err instanceof Error ? err.message : 'That session code is not valid')
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => { const c = params.get('code'); if (c) lookup(c) }, [params, lookup])

  useEffect(() => {
    if (!session || session.connected) return
    const t = window.setInterval(() => {
      if (document.hidden) return
      fetch(apiUrl(`/api/connector/session/${encodeURIComponent(session.code)}`)).then((r) => (r.ok ? r.json() : null)).then((s) => s && setSession(s)).catch(() => undefined)
    }, 4000)
    return () => window.clearInterval(t)
  }, [session])

  function setChar(i: number, v: string) {
    const clean = v.toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (clean.length > 1) {
      // Pasted a whole code
      const next = Array.from({ length: CODE_LEN }, (_, j) => clean[j] ?? '')
      setChars(next)
      inputs.current[Math.min(clean.length, CODE_LEN) - 1]?.focus()
      if (clean.length >= CODE_LEN) lookup(next.join(''))
      return
    }
    const next = [...chars]
    next[i] = clean
    setChars(next)
    setError(null)
    if (clean && i < CODE_LEN - 1) inputs.current[i + 1]?.focus()
    if (clean && next.every(Boolean)) lookup(next.join(''))
  }

  const sorted = [...builds].sort((a, b) => (a.os === os ? -1 : b.os === os ? 1 : 0))
  const primary = sorted.find((b) => b.os === os)
  const step = !session ? 0 : session.connected ? 3 : downloaded ? 2 : 1

  return (
    <div className="min-h-full bg-bg">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_at_top,rgb(124_124_255/0.14),transparent_65%)]" />
      <header className="relative mx-auto flex max-w-3xl items-center gap-2.5 px-6 py-6">
        <Logo />
        <span className="text-[15px] font-semibold tracking-tight text-fg">{org}</span>
        <span className="ml-auto flex items-center gap-1.5 text-xs text-muted"><IconShield className="size-3.5 text-ok" />Secure connection</span>
      </header>

      <main className="relative mx-auto max-w-3xl px-6 pt-6 pb-16">
        {!session ? (
          <div className="card mx-auto max-w-lg p-8 text-center sm:p-10">
            <h1 className="text-[24px] font-semibold tracking-tight text-fg">Join a support session</h1>
            <p className="mt-2 text-[14px] text-muted">Enter the 6-character code your technician gave you.</p>
            <div className="mt-8 flex justify-center gap-2" onPaste={(e) => { e.preventDefault(); setChar(0, e.clipboardData.getData('text')) }}>
              {chars.map((c, i) => (
                <input key={i} ref={(el) => { inputs.current[i] = el }} value={c} maxLength={CODE_LEN} autoFocus={i === 0 && !c} inputMode="text" autoCapitalize="characters"
                  onChange={(e) => setChar(i, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Backspace' && !chars[i] && i > 0) inputs.current[i - 1]?.focus()
                    if (e.key === 'Enter') lookup(code)
                  }}
                  className={`h-16 w-12 rounded-xl border bg-surface text-center font-mono text-[26px] font-semibold text-fg uppercase shadow-card transition outline-none focus:border-accent focus:ring-4 focus:ring-(--ring) ${error ? 'border-danger' : 'border-line-strong'}`} />
              ))}
            </div>
            {error && <p className="animate-enter mt-4 text-[13px] text-danger">{error}</p>}
            <button className="btn-primary mt-8 h-11 w-full text-[14px]" disabled={busy || code.length < CODE_LEN} onClick={() => lookup(code)}>
              {busy ? <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" /> : <>Continue<IconArrowRight /></>}
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            <div className={`card flex items-center gap-4 p-5 ${session.connected ? 'border-ok/30' : ''}`}>
              <Avatar name={session.technician} size={44} />
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-semibold text-fg">{session.connected ? 'You are connected' : `${session.technician} is ready to help`}</div>
                <div className="text-[13px] text-muted">{session.org} · Session <span className="font-mono">{session.code}</span></div>
              </div>
              {session.connected && <span className="grid size-10 place-items-center rounded-full bg-ok-soft text-ok"><IconCheck className="size-5" /></span>}
            </div>

            {session.connected ? (
              <div className="card p-8 text-center">
                <h2 className="text-[18px] font-semibold text-fg">All set. You can close this page.</h2>
                <p className="mx-auto mt-2 max-w-md text-[14px] text-muted">
                  While {session.technician} is connected, a red banner stays at the top of your screen. Click <b className="text-fg">End session</b> on it at any time to disconnect.
                </p>
              </div>
            ) : (
              <ol className="card divide-y divide-line">
                <Step n={1} state={step > 1 ? 'done' : 'current'} title="Download the connector">
                  {sorted.length === 0 ? (
                    <p className="text-[13px] text-muted">No downloads are available yet. Ask your technician for the connector.</p>
                  ) : (
                    <div className="space-y-2">
                      {primary && (
                        <a href={downloadUrl(primary.url)} onClick={() => setDownloaded(true)} className="btn-primary h-11 w-full text-[14px]">
                          <IconDownload />Download for {OS_LABEL[primary.os]}<span className="ml-1 font-normal opacity-75">· {bytes(primary.size)}</span>
                        </a>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {sorted.filter((b) => b !== primary).map((b) => (
                          <a key={b.filename} href={downloadUrl(b.url)} onClick={() => setDownloaded(true)} className="btn-ghost btn-sm">
                            <OsIcon os={b.os === 'mac' ? 'darwin' : b.os} className="size-3.5" />{OS_LABEL[b.os]}
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </Step>
                <Step n={2} state={step === 2 ? 'current' : step > 2 ? 'done' : 'todo'} title="Run it and enter your code">
                  <p className="text-[13px] text-muted">Open the downloaded file. When it asks, type this code:</p>
                  <div className="mt-3 flex gap-1">
                    {session.code.split('').map((c, i) => <span key={i} className="grid h-10 w-8 place-items-center rounded-md border border-line bg-surface-2 font-mono text-[18px] font-semibold text-fg">{c}</span>)}
                  </div>
                  {os === 'mac' && (
                    <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
                      On a Mac: open the downloaded zip, then open <b className="text-fg-2">Remote Support</b>. If macOS says it can't check the app, right-click it and choose <b className="text-fg-2">Open</b>.
                      When asked, allow <b className="text-fg-2">Screen Recording</b> and <b className="text-fg-2">Accessibility</b> in System Settings.
                    </p>
                  )}
                  {os === 'windows' && (
                    <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
                      If Windows shows "Windows protected your PC", click <b className="text-fg-2">More info</b> and then <b className="text-fg-2">Run anyway</b>.
                    </p>
                  )}
                </Step>
                <Step n={3} state="todo" title="Click Allow">
                  <p className="text-[13px] text-muted">
                    Nothing is shared until you click <b className="text-fg">Allow</b>. This page updates automatically once you're connected.
                  </p>
                </Step>
              </ol>
            )}
          </div>
        )}

        <div className="mx-auto mt-10 flex max-w-lg items-start gap-3 rounded-xl border border-line bg-surface/60 p-4 text-[12.5px] text-muted">
          <IconShield className="mt-0.5 size-4 shrink-0 text-warn" />
          <span>Only continue if you contacted {org} yourself or are expecting this session. Never let someone you don't know control your computer.</span>
        </div>
      </main>
    </div>
  )
}

function Step({ n, state, title, children }: { n: number; state: 'done' | 'current' | 'todo'; title: string; children: React.ReactNode }) {
  return (
    <li className={`flex gap-4 p-6 ${state === 'todo' ? 'opacity-60' : ''}`}>
      <span className={`grid size-8 shrink-0 place-items-center rounded-full text-[13px] font-semibold ${state === 'done' ? 'bg-ok text-white' : state === 'current' ? 'bg-accent text-white' : 'bg-surface-2 text-muted'}`}>
        {state === 'done' ? <IconCheck className="size-4" /> : n}
      </span>
      <div className="min-w-0 flex-1 pt-1">
        <div className="mb-3 text-[15px] font-semibold text-fg">{title}</div>
        {children}
      </div>
    </li>
  )
}
