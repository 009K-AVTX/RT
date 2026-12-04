import type { SupportSession } from './api'
import { computerName } from './store'

/** Does the session match what was typed in a search box? */
export function matches(s: SupportSession, q: string) {
  const t = q.trim().toLowerCase()
  if (!t) return true
  return [s.name, s.code, computerName(s), s.guest_ip, s.created_by, s.guest_info.user, s.guest_info.os]
    .some((v) => v?.toLowerCase().includes(t))
}
