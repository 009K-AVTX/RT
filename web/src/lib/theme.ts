import { useEffect, useState } from 'react'

export type ThemePref = 'light' | 'dark' | 'system'
const KEY = 'rt_theme'

function systemDark() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function applyTheme(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'system' && systemDark())
  document.documentElement.classList.toggle('dark', dark)
}

export function getThemePref(): ThemePref {
  return (localStorage.getItem(KEY) as ThemePref) || 'light'
}

/** Theme preference shared by every window (console and session windows) via localStorage. */
export function useTheme(): [ThemePref, (t: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>(getThemePref)
  useEffect(() => {
    applyTheme(pref)
    if (pref !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = () => applyTheme('system')
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [pref])
  useEffect(() => {
    const on = (e: StorageEvent) => e.key === KEY && setPref(getThemePref())
    window.addEventListener('storage', on)
    return () => window.removeEventListener('storage', on)
  }, [])
  return [pref, (t) => { localStorage.setItem(KEY, t); setPref(t) }]
}
