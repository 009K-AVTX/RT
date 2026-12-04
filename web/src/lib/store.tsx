import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Tone } from '../components/ui'
import { type SupportSession, api } from './api'
import { type WindowMessage, channel } from './windows'

type Store = {
  sessions: SupportSession[]
  loaded: boolean
  error: string | null
  reload: () => Promise<void>
  openWindows: Set<number>
}

const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [sessions, setSessions] = useState<SupportSession[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [seen, setSeen] = useState<Map<number, number>>(new Map())

  const reload = useCallback(async () => {
    try {
      setSessions(await api<SupportSession[]>('/sessions?include_ended=true'))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load sessions')
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    reload()
    // Keep polling while the console is in the background: windows for team computers
    // that come online open from here (see autoOpen.ts).
    const t = window.setInterval(() => reload(), 4000)
    const onVis = () => !document.hidden && reload()
    document.addEventListener('visibilitychange', onVis)
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', onVis) }
  }, [reload])

  // Session windows announce themselves; drop any that stop announcing.
  useEffect(() => {
    const ch = channel()
    ch.onmessage = (ev: MessageEvent<WindowMessage>) => {
      const m = ev.data
      if (m.type === 'open') setSeen((s) => new Map(s).set(m.id, Date.now()))
      if (m.type === 'closed') setSeen((s) => { const n = new Map(s); n.delete(m.id); return n })
      if (m.type === 'changed') reload()
    }
    ch.postMessage({ type: 'ping' } satisfies WindowMessage)
    const t = window.setInterval(() => {
      // Windows in the background answer this even when the browser slows their own timers,
      // so an open window is not mistaken for a closed one (and loaded again by Join).
      ch.postMessage({ type: 'ping' } satisfies WindowMessage)
      setSeen((s) => {
        const n = new Map([...s].filter(([, at]) => Date.now() - at < 6000))
        return n.size === s.size ? s : n
      })
    }, 2000)
    return () => { ch.close(); window.clearInterval(t) }
  }, [reload])

  const openWindows = useMemo(() => new Set(seen.keys()), [seen])
  const value = useMemo(() => ({ sessions, loaded, error, reload, openWindows }), [sessions, loaded, error, reload, openWindows])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore(): Store {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore outside StoreProvider')
  return s
}

// ------------------------------------------------------------------ session helpers --

export function isExpired(s: SupportSession) {
  return s.mode === 'attended' && !s.ended_at && !!s.expires_at && new Date(s.expires_at).getTime() < Date.now() && !s.guest_connected
}

export function isActive(s: SupportSession) {
  return !s.ended_at && !isExpired(s)
}

/** Can a technician open the screen right now? */
export function isLive(s: SupportSession) {
  if (s.ended_at) return false
  return s.mode === 'unattended' ? s.device_online : s.guest_connected && s.consent
}

export function statusOf(s: SupportSession): { tone: Tone; label: string; pulse?: boolean } {
  if (s.mode === 'unattended') {
    if (s.ended_at) return { tone: 'idle', label: 'Removed' }
    if (s.device_online && s.operators > 0) return { tone: 'accent', label: 'In session', pulse: true }
    return s.device_online ? { tone: 'ok', label: 'Online' } : { tone: 'idle', label: 'Offline' }
  }
  if (s.ended_at) return { tone: 'idle', label: 'Ended' }
  // Code expired: the guest cannot rejoin with it — a new code has to be shared.
  if (isExpired(s)) return { tone: 'warn', label: 'Code expired' }
  if (s.guest_connected && s.consent && s.operators > 0) return { tone: 'accent', label: 'In session', pulse: true }
  if (s.guest_connected && s.consent) return { tone: 'ok', label: 'Connected', pulse: true }
  if (s.guest_connected) return { tone: 'warn', label: 'Asking team member', pulse: true }
  // Not connected but the code is still valid. If a computer used it before, it is simply
  // off and will reconnect with the same code; otherwise nobody has joined yet.
  if (computerName(s)) return { tone: 'idle', label: 'Offline' }
  return { tone: 'idle', label: 'Waiting' }
}

export function computerName(s: SupportSession) {
  return s.guest_info.hostname || s.device?.hostname || ''
}
