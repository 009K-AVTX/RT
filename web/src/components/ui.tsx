import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconCheck, IconCopy, IconX } from './Icons'

// ------------------------------------------------------------------ status -----------

export type Tone = 'ok' | 'warn' | 'danger' | 'idle' | 'accent'

const DOT: Record<Tone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  danger: 'bg-danger',
  idle: 'bg-muted/50',
  accent: 'bg-accent',
}

export function StatusDot({ tone, pulse }: { tone: Tone; pulse?: boolean }) {
  return (
    <span className="relative inline-flex size-2 shrink-0">
      {pulse && <span className={`animate-ping-soft absolute inset-0 rounded-full ${DOT[tone]}`} />}
      <span className={`relative inline-flex size-2 rounded-full ${DOT[tone]}`} />
    </span>
  )
}

const BADGE: Record<Tone, string> = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger',
  idle: 'bg-surface-2 text-muted',
  accent: 'bg-accent-soft text-accent',
}

export function Badge({ tone = 'idle', children, dot, pulse }: { tone?: Tone; children: React.ReactNode; dot?: boolean; pulse?: boolean }) {
  return (
    <span className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium whitespace-nowrap ${BADGE[tone]}`}>
      {dot && <StatusDot tone={tone} pulse={pulse} />}
      {children}
    </span>
  )
}

// ------------------------------------------------------------------ avatar -----------

const AVATAR_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#14b8a6', '#f97316']

export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?'
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return (
    <span className="inline-grid shrink-0 place-items-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.38, background: AVATAR_COLORS[h % AVATAR_COLORS.length] }}
      title={name}>
      {initials}
    </span>
  )
}

// ------------------------------------------------------------------ OS icons ---------

export function OsIcon({ os, className = 'size-4' }: { os?: string; className?: string }) {
  const o = (os ?? '').toLowerCase()
  if (o.includes('windows')) {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-label="Windows">
        <path d="M3 5.5 10.5 4.5v7H3zM11.5 4.4 21 3v8.5h-9.5zM3 12.5h7.5v7L3 18.5zM11.5 12.5H21V21l-9.5-1.4z" />
      </svg>
    )
  }
  if (o.includes('darwin') || o.includes('mac')) {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-label="macOS">
        <path d="M16.4 12.6c0-2.5 2-3.6 2.1-3.7-1.2-1.7-3-1.9-3.6-2-1.5-.2-3 .9-3.8.9-.8 0-2-.9-3.3-.9-1.7 0-3.3 1-4.2 2.5-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.5 0 2 .8 3.3.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9-.1 0-2.8-1-2.8-4.2zM14 5.1c.7-.8 1.2-2 1-3.1-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.6 2.9-1.4z" />
      </svg>
    )
  }
  if (o.includes('linux')) {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.8} aria-label="Linux">
        <ellipse cx="12" cy="9" rx="4.5" ry="6" />
        <path d="M7.5 13.5c-2 2-3 4.5-2 6 1 1.5 3.5.5 4.5 0M16.5 13.5c2 2 3 4.5 2 6-1 1.5-3.5.5-4.5 0" />
        <circle cx="10.5" cy="7.5" r=".7" fill="currentColor" /><circle cx="13.5" cy="7.5" r=".7" fill="currentColor" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.8}>
      <rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" />
    </svg>
  )
}

// ------------------------------------------------------------------ toasts -----------

type Toast = { id: number; text: string; tone: 'ok' | 'danger' | 'info' }
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => undefined)

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const next = useRef(1)
  const push = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = next.current++
    setToasts((t) => [...t.slice(-3), { id, text, tone }])
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed right-5 bottom-5 z-[100] flex flex-col items-end gap-2">
          {toasts.map((t) => (
            <div key={t.id} className="animate-enter pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-xl border border-line bg-surface px-4 py-3 text-[13px] shadow-pop">
              <span className={`grid size-5 shrink-0 place-items-center rounded-full ${t.tone === 'danger' ? 'bg-danger-soft text-danger' : t.tone === 'ok' ? 'bg-ok-soft text-ok' : 'bg-accent-soft text-accent'}`}>
                {t.tone === 'danger' ? <IconX width={12} height={12} /> : <IconCheck width={12} height={12} />}
              </span>
              <span className="text-fg">{t.text}</span>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastCtx.Provider>
  )
}

export const useToast = () => useContext(ToastCtx)

// ------------------------------------------------------------------ modal ------------

export function Modal({ title, description, onClose, children, width = 'max-w-lg' }: {
  title: string; description?: string; onClose: () => void; children: React.ReactNode; width?: string
}) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [onClose])
  return createPortal(
    <div className="animate-fade fixed inset-0 z-50 grid place-items-center bg-black/50 p-4 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div className={`animate-enter w-full ${width} rounded-2xl border border-line bg-surface shadow-pop`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-1">
          <div>
            <h2 className="text-[15px] font-semibold text-fg">{title}</h2>
            {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
          </div>
          <button className="btn-ghost btn-icon -mr-2 h-8 w-8" onClick={onClose} aria-label="Close"><IconX /></button>
        </div>
        <div className="px-6 pt-4 pb-6">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

// ------------------------------------------------------------------ dropdown ---------

export function Dropdown({ trigger, children, align = 'right', width = 'w-56' }: {
  trigger: (open: boolean, toggle: () => void) => React.ReactNode; children: (close: () => void) => React.ReactNode; align?: 'left' | 'right'; width?: string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const on = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('mousedown', on)
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('mousedown', on); window.removeEventListener('keydown', key) }
  }, [open])
  return (
    <div className="relative" ref={ref}>
      {trigger(open, () => setOpen((o) => !o))}
      {open && (
        <div className={`animate-enter absolute top-full z-40 mt-1.5 ${width} ${align === 'right' ? 'right-0' : 'left-0'} rounded-xl border border-line bg-surface p-1 shadow-pop`}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

export function MenuItem({ onClick, children, danger, disabled, hint }: { onClick: () => void; children: React.ReactNode; danger?: boolean; disabled?: boolean; hint?: React.ReactNode }) {
  return (
    <button disabled={disabled} onClick={onClick}
      className={`flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] disabled:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0 ${danger ? 'text-danger hover:bg-danger-soft' : 'text-fg-2 hover:bg-surface-2 hover:text-fg'}`}>
      {children}
      {hint && <span className="ml-auto text-[11px] text-muted">{hint}</span>}
    </button>
  )
}

// ------------------------------------------------------------------ misc -------------

export function Empty({ icon, title, children, action }: { icon: React.ReactNode; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <div className="mb-4 grid size-12 place-items-center rounded-2xl border border-line bg-surface-2 text-muted [&_svg]:size-5">{icon}</div>
      <div className="text-[15px] font-semibold text-fg">{title}</div>
      {children && <div className="mt-1 max-w-sm text-[13px] text-muted">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function CopyButton({ value, label = 'Copy', className = 'btn-secondary btn-sm' }: { value: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button className={className} onClick={async (e) => {
      e.stopPropagation()
      await navigator.clipboard.writeText(value)
      setDone(true)
      window.setTimeout(() => setDone(false), 1400)
    }}>
      {done ? <IconCheck /> : <IconCopy />}{done ? 'Copied' : label}
    </button>
  )
}

export function CopyField({ value, label, hint }: { value: string; label?: string; hint?: string }) {
  return (
    <div>
      {label && <div className="label">{label}</div>}
      <div className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 py-1 pr-1 pl-3">
        <code className="min-w-0 flex-1 overflow-x-auto font-mono text-[12px] whitespace-nowrap text-fg-2">{value}</code>
        <CopyButton value={value} />
      </div>
      {hint && <p className="mt-1.5 text-xs text-muted">{hint}</p>}
    </div>
  )
}
