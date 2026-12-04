// Every remote session opens in its own browser window.
//
// - The window name is fixed per session ("rt-session-<id>"), so clicking Connect
//   again focuses the existing window instead of opening a duplicate.
// - Session windows announce themselves on a BroadcastChannel so the console can
//   show which sessions are open, and the console can tell a window to close.

const CHANNEL = 'rt-session-windows'

export type SessionPanel = 'chat' | 'files' | 'terminal' | 'info'

export type WindowMessage =
  | { type: 'open'; id: number }
  | { type: 'closed'; id: number }
  | { type: 'close'; id: number }
  | { type: 'panel'; id: number; panel: SessionPanel }
  | { type: 'ping' }
  | { type: 'changed' }

export function channel(): BroadcastChannel {
  return new BroadcastChannel(CHANNEL)
}

let opened = 0

/**
 * Opens the window of a session, or brings it to the front.
 * - `panel` shows that side panel (chat, files, terminal, info).
 * - `full` sizes a new window to the whole screen.
 * - `isOpen` says the window is already open: it is brought forward (and told which panel
 *   to show) without being loaded again, which would drop its connection for a moment.
 */
export function openSessionWindow(id: number, opts: { panel?: SessionPanel; full?: boolean; isOpen?: boolean } = {}): Window | null {
  const name = `rt-session-${id}`
  const url = `/session/${id}${opts.panel ? `?panel=${opts.panel}` : ''}`
  const w = opts.full ? screen.availWidth : Math.min(1440, screen.availWidth - 40)
  const h = opts.full ? screen.availHeight : Math.min(900, screen.availHeight - 60)
  // Cascade new windows so they don't stack exactly on top of each other.
  const offset = opts.full || opts.isOpen ? 0 : (opened++ % 6) * 32
  const left = opts.full ? 0 : Math.max(0, (screen.availWidth - w) / 2 - 96 + offset)
  const top = opts.full ? 0 : Math.max(0, (screen.availHeight - h) / 2 - 48 + offset)
  const features = `popup=yes,width=${w},height=${h},left=${left},top=${top}`

  if (opts.isOpen) {
    if (opts.panel) {
      const ch = channel()
      ch.postMessage({ type: 'panel', id, panel: opts.panel } satisfies WindowMessage)
      ch.close()
    }
    // An empty URL finds the window by its name without loading anything into it.
    const existing = window.open('', name, features)
    if (existing) {
      // It had just been closed, so the browser made an empty window: load the session in it.
      try { if (existing.location.href === 'about:blank') existing.location.replace(url) } catch { /* not ours to read */ }
      existing.focus()
    }
    return existing
  }
  const win = window.open(url, name, features)
  win?.focus()
  return win
}

/**
 * Opens the windows of several sessions from one click. While the site is not allowed to
 * show pop-ups, a browser lets one click open only one new window: the sessions whose
 * window could not be opened are returned, to be opened with further clicks.
 */
export function openSessionWindows(ids: number[], openWindows: Set<number>): number[] {
  const left: number[] = []
  for (const id of ids) {
    const w = openSessionWindow(id, { isOpen: openWindows.has(id) })
    if (!w || w.closed) left.push(id)
  }
  return left
}

export function closeSessionWindow(id: number) {
  const ch = channel()
  ch.postMessage({ type: 'close', id } satisfies WindowMessage)
  ch.close()
}

export function notifyChanged() {
  const ch = channel()
  ch.postMessage({ type: 'changed' } satisfies WindowMessage)
  ch.close()
}
