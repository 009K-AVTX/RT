// The sign-in token is kept in localStorage (not sessionStorage) so session
// windows opened with window.open share the console's sign-in.
const TOKEN_KEY = 'rt_token'
const USER_KEY = 'rt_user'

export type User = { id: number; email: string; name: string; role: 'admin' | 'technician' }

export type GuestInfo = {
  hostname?: string
  os?: string
  os_version?: string
  arch?: string
  cpu?: string
  cpu_count?: number
  ram_total?: number
  user?: string
  boot_time?: number
  local_ips?: string[]
  disks?: { mount: string; total: number; used: number }[]
  agent_version?: string
}

export type SupportSession = {
  id: number
  name: string
  mode: 'attended' | 'unattended'
  code: string | null
  created_at: string
  expires_at: string | null
  ended_at: string | null
  created_by: string
  notes: string
  guest_ip: string
  guest_info: GuestInfo
  guest_connected: boolean
  consent: boolean
  operators: number
  device: null | { id: number; name: string; hostname: string; os: string; agent_version: string; last_seen: string | null }
  device_online: boolean
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function getUser(): User | null {
  const raw = localStorage.getItem(USER_KEY)
  return raw ? (JSON.parse(raw) as User) : null
}

export function setAuth(token: string | null, user?: User) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token)
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user))
  } else {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
  }
}

// Backend address. Empty means the same domain as the console (nginx on the VPS, or the
// Vite dev proxy). Two ways to point the console somewhere else:
//  - /rt-config.json on the site, {"api": "https://..."}, read at startup. Used when the
//    backend runs on a PC behind a tunnel whose address changes: only that file changes.
//  - VITE_API_URL at build time (fixed address).
let API_BASE = ((import.meta.env.VITE_API_URL as string | undefined) ?? '').replace(/\/+$/, '')
let fromSiteConfig = false

/** Reads /rt-config.json if the site has one. Call once before rendering. */
export async function loadRuntimeConfig(): Promise<void> {
  try {
    const r = await fetch('/rt-config.json', { cache: 'no-store', signal: AbortSignal.timeout(4000) })
    // A missing file comes back as the app's index.html, so check it really is JSON.
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return
    const api = String((await r.json())?.api ?? '').trim().replace(/\/+$/, '')
    if (/^https?:\/\//.test(api)) {
      API_BASE = api
      fromSiteConfig = true
    }
  } catch {
    /* no config: same domain */
  }
}

let lastRefresh = 0

/** When the backend stops answering: read rt-config.json again (at most every 5 s), in case
 *  the tunnel moved. Returns true if the address changed. Only for sites that use the file. */
export async function refreshRuntimeConfig(): Promise<boolean> {
  if (!fromSiteConfig || Date.now() - lastRefresh < 5000) return false
  lastRefresh = Date.now()
  const before = API_BASE
  await loadRuntimeConfig()
  return API_BASE !== before
}

/** Address of the backend server, for WebSockets. */
export const serverOrigin = () => API_BASE || location.origin

/** Address to give the connector. With rt-config.json it is the site itself: the connector
 *  looks the backend up there before every connection, so a new tunnel address needs no reinstall. */
export const connectorServer = () => (fromSiteConfig ? location.origin : serverOrigin())

/** Full URL for a backend path that starts with /api. */
export const apiUrl = (path: string) => `${API_BASE}${path}`

export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body) headers.set('Content-Type', 'application/json')
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  let res: Response
  try {
    res = await fetch(apiUrl(`/api${path}`), { ...init, headers })
  } catch (err) {
    // Unreachable: the tunnel may have a new address. Look it up and try once more.
    if (!(await refreshRuntimeConfig())) throw err
    res = await fetch(apiUrl(`/api${path}`), { ...init, headers })
  }
  if (!res.ok) {
    let message = res.statusText
    try {
      const body = await res.json()
      if (body?.detail) message = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail)
    } catch {
      /* not JSON */
    }
    if (res.status === 401) {
      setAuth(null)
      if (!location.pathname.startsWith('/login') && !location.pathname.startsWith('/join')) {
        location.href = `/login?next=${encodeURIComponent(location.pathname)}`
      }
    }
    throw new ApiError(res.status, message)
  }
  return (await res.json()) as T
}

export const post = <T,>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body: JSON.stringify(body) })
export const patch = <T,>(path: string, body: unknown) => api<T>(path, { method: 'PATCH', body: JSON.stringify(body) })

export function joinUrl(code: string) {
  return `${location.origin}/join?code=${code}`
}

export function operatorSocketUrl(sessionId: number) {
  const base = new URL(serverOrigin())
  return `${base.protocol === 'https:' ? 'wss' : 'ws'}://${base.host}/api/ws/operator/${sessionId}`
}
