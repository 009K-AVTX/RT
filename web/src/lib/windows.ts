// Every remote session opens in its own browser window.
//
// - The window name is fixed per session ("rt-session-<id>"), so clicking Connect
//   again focuses the existing window instead of opening a duplicate.
// - Session windows announce themselves on a BroadcastChannel so the console can
//   show which sessions are open, and the console can tell a window to close.

const CHANNEL = 'rt-session-windows'

export type WindowMessage =
  | { type: 'open'; id: number }
  | { type: 'closed'; id: number }
  | { type: 'close'; id: number }
  | { type: 'ping' }
  | { type: 'changed' }

export function channel(): BroadcastChannel {
  return new BroadcastChannel(CHANNEL)
}

let opened = 0

export function openSessionWindow(id: number): Window | null {
  const w = Math.min(1440, screen.availWidth - 40)
  const h = Math.min(900, screen.availHeight - 60)
  // Cascade new windows so they don't stack exactly on top of each other.
  const offset = (opened++ % 6) * 32
  const left = Math.max(0, (screen.availWidth - w) / 2 - 96 + offset)
  const top = Math.max(0, (screen.availHeight - h) / 2 - 48 + offset)
  const features = `popup=yes,width=${w},height=${h},left=${left},top=${top}`
  const win = window.open(`/session/${id}`, `rt-session-${id}`, features)
  win?.focus()
  return win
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
