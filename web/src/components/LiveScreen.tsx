import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FrameDecoder, SessionSocket } from '../lib/session'
import { IconCamera, IconEyeOff, IconKeyboard, IconMonitor } from './Icons'

type Monitor = { index: number; width: number; height: number; primary?: boolean }

/**
 * The computer's screen, live, inside the console: for working on a computer without
 * opening its own window. It is a technician connection like the session window (the
 * person at the computer sees the banner), with mouse and keyboard once clicked.
 * With controls, a small toolbar (Ctrl+Alt+Del, screenshot, display switch, view only,
 * blank screen) sits over the screen; chat, files and the rest stay in the session window.
 */
export default function LiveScreen({ sessionId, onState, controls }: { sessionId: number; onState?: (s: 'starting' | 'live' | 'lost') => void; controls?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const decoderRef = useRef<FrameDecoder | null>(null)
  const [hasFrame, setHasFrame] = useState(false)
  const [canControl, setCanControl] = useState(true)
  const [focused, setFocused] = useState(false)
  const [monitors, setMonitors] = useState<Monitor[]>([])
  const [monitorIndex, setMonitorIndex] = useState(0)
  const [privacy, setPrivacy] = useState(false)
  const [viewOnly, setViewOnly] = useState(false)
  const stateRef = useRef(onState)
  stateRef.current = onState

  const socket = useMemo(() => new SessionSocket(sessionId, {
    onState: (s) => { if (s !== 'open') { setHasFrame(false); decoderRef.current?.reset(); stateRef.current?.('lost') } },
    onFrame: (buf) => decoderRef.current?.push(buf, () => { setHasFrame(true); stateRef.current?.('live') }),
    onMessage: (m) => {
      if (m.type === 'monitors') {
        setCanControl(m.control !== false)
        if (Array.isArray(m.monitors)) setMonitors(m.monitors as Monitor[])
        if (typeof m.current === 'number') setMonitorIndex(m.current)
      }
      if (m.type === 'privacy') setPrivacy(Boolean(m.on))
      if (m.type === 'agent_status' && !m.connected) { setHasFrame(false); decoderRef.current?.reset() }
    },
  }), [sessionId])

  useEffect(() => {
    if (canvasRef.current) decoderRef.current = new FrameDecoder(canvasRef.current)
    stateRef.current?.('starting')
    socket.connect()
    return () => socket.close()
  }, [socket])

  const control = hasFrame && canControl && !viewOnly

  const sendSpecial = (name: string) => { socket.send({ type: 'special_key', name }); canvasRef.current?.focus() }
  const switchMonitor = () => { if (monitors.length > 1) socket.send({ type: 'set_monitor', index: (monitorIndex + 1) % monitors.length }) }
  const toggleBlank = () => socket.send({ type: 'privacy', on: !privacy })
  const screenshot = () => {
    canvasRef.current?.toBlob((b) => {
      if (!b) return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(b)
      a.download = `screen-${new Date().toISOString().replace(/[:.]/g, '-')}.png`
      a.click()
      URL.revokeObjectURL(a.href)
    })
  }

  // The picture is letterboxed inside the canvas box (object-fit: contain): map a pointer
  // position to 0..1 of the remote screen.
  const pos = (e: { clientX: number; clientY: number }) => {
    const c = canvasRef.current!
    const r = c.getBoundingClientRect()
    const k = Math.min(r.width / c.width, r.height / c.height)
    const w = c.width * k, h = c.height * k
    const left = r.left + (r.width - w) / 2, top = r.top + (r.height - h) / 2
    return { x: Math.min(1, Math.max(0, (e.clientX - left) / w)), y: Math.min(1, Math.max(0, (e.clientY - top) / h)) }
  }

  const pressed = useRef(new Set<string>())
  const releaseKeys = useCallback(() => {
    pressed.current.forEach((code) => socket.send({ type: 'key', action: 'up', code }))
    pressed.current.clear()
  }, [socket])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !control) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      socket.send({ type: 'mouse', action: 'wheel', ...pos(e), dx: e.deltaX, dy: e.deltaY })
    }
    const down = (e: KeyboardEvent) => {
      if (document.activeElement !== canvas) return
      e.preventDefault()
      pressed.current.add(e.code)
      socket.send({ type: 'key', action: 'down', code: e.code })
    }
    const up = (e: KeyboardEvent) => {
      if (document.activeElement !== canvas) return
      e.preventDefault()
      pressed.current.delete(e.code)
      socket.send({ type: 'key', action: 'up', code: e.code })
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', releaseKeys)
    return () => {
      canvas.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', releaseKeys)
      releaseKeys()
    }
  }, [control, socket, releaseKeys])

  const lastMove = useRef(0)
  function onMouseMove(e: React.MouseEvent) {
    if (!control) return
    const now = performance.now()
    if (now - lastMove.current < 30) return
    lastMove.current = now
    socket.send({ type: 'mouse', action: 'move', ...pos(e) })
  }
  function onMouseButton(e: React.MouseEvent, action: 'down' | 'up') {
    if (!control) return
    e.preventDefault()
    canvasRef.current?.focus()
    socket.send({ type: 'mouse', action, button: e.button, ...pos(e) })
  }

  return (
    <>
      <canvas ref={canvasRef} tabIndex={0} aria-label="Live screen of the computer. Click to control it."
        className={`absolute inset-0 size-full bg-black object-contain outline-none ${hasFrame ? '' : 'invisible'} ${control ? 'cursor-default' : 'cursor-not-allowed'}`}
        onMouseMove={onMouseMove} onMouseDown={(e) => onMouseButton(e, 'down')} onMouseUp={(e) => onMouseButton(e, 'up')}
        onContextMenu={(e) => e.preventDefault()} onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); releaseKeys() }} />
      {hasFrame && control && (
        <span className={`pointer-events-none absolute bottom-[12%] left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2.5 py-1 text-[10.5px] font-medium text-white backdrop-blur transition-opacity ${focused ? 'opacity-0' : 'opacity-100'}`}>
          Click to control · keyboard goes to the computer while it has focus
        </span>
      )}
      {controls && hasFrame && (
        <>
          <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
            <button onClick={() => canControl && setViewOnly((v) => !v)} disabled={!canControl}
              className="flex h-7 items-center gap-1.5 rounded-md bg-black/55 px-2 text-[11px] font-medium text-white backdrop-blur transition hover:bg-black/70 disabled:opacity-50"
              title="Watch without sending mouse or keyboard">
              <span className={`relative h-3.5 w-6 rounded-full transition ${viewOnly || !canControl ? 'bg-accent' : 'bg-white/30'}`}>
                <span className={`absolute top-0.5 size-2.5 rounded-full bg-white transition-all ${viewOnly || !canControl ? 'left-3' : 'left-0.5'}`} />
              </span>
              {viewOnly || !canControl ? 'View only' : 'Control'}
            </button>
            <button onClick={toggleBlank}
              className={`flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium backdrop-blur transition ${privacy ? 'bg-accent text-white' : 'bg-black/55 text-white hover:bg-black/70'}`}
              title={privacy ? 'Show the screen to the person at the computer again' : 'Hide the screen from the person at the computer (Windows)'}>
              <IconEyeOff className="size-3.5" />{privacy ? 'Screen hidden' : 'Blank screen'}
            </button>
          </div>
          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-lg bg-black/60 px-1.5 py-1 backdrop-blur">
            <button onClick={() => sendSpecial('ctrl_alt_del')} disabled={!control}
              className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium text-white transition hover:bg-white/15 disabled:opacity-40" title="Send Ctrl + Alt + Del">
              <IconKeyboard className="size-3.5" />Ctrl+Alt+Del
            </button>
            <button onClick={screenshot} className="grid size-7 place-items-center rounded-md text-white transition hover:bg-white/15" title="Save a screenshot" aria-label="Save a screenshot">
              <IconCamera className="size-4" />
            </button>
            {monitors.length > 1 && (
              <button onClick={switchMonitor} className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium text-white transition hover:bg-white/15" title="Switch monitor">
                <IconMonitor className="size-3.5" />Display {monitorIndex + 1}/{monitors.length}
              </button>
            )}
          </div>
        </>
      )}
    </>
  )
}
