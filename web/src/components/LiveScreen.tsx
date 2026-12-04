import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FrameDecoder, SessionSocket } from '../lib/session'

/**
 * The computer's screen, live, inside the console: for working on a computer without
 * opening its own window. It is a technician connection like the session window (the
 * person at the computer sees the banner), with mouse and keyboard once clicked.
 * Toolbar, chat, files and the rest stay in the session window.
 */
export default function LiveScreen({ sessionId, onState }: { sessionId: number; onState?: (s: 'starting' | 'live' | 'lost') => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const decoderRef = useRef<FrameDecoder | null>(null)
  const [hasFrame, setHasFrame] = useState(false)
  const [canControl, setCanControl] = useState(true)
  const [focused, setFocused] = useState(false)
  const stateRef = useRef(onState)
  stateRef.current = onState

  const socket = useMemo(() => new SessionSocket(sessionId, {
    onState: (s) => { if (s !== 'open') { setHasFrame(false); decoderRef.current?.reset(); stateRef.current?.('lost') } },
    onFrame: (buf) => decoderRef.current?.push(buf, () => { setHasFrame(true); stateRef.current?.('live') }),
    onMessage: (m) => {
      if (m.type === 'monitors') setCanControl(m.control !== false)
      if (m.type === 'agent_status' && !m.connected) { setHasFrame(false); decoderRef.current?.reset() }
    },
  }), [sessionId])

  useEffect(() => {
    if (canvasRef.current) decoderRef.current = new FrameDecoder(canvasRef.current)
    stateRef.current?.('starting')
    socket.connect()
    return () => socket.close()
  }, [socket])

  const control = hasFrame && canControl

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
    </>
  )
}
