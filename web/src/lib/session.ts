import { getToken, operatorSocketUrl, refreshRuntimeConfig } from './api'

// Binary frame format from the agent (little-endian). See agent/rt_agent/capture.py.
//   keyframe: u8 1 | u16 w | u16 h | jpeg
//   delta:    u8 2 | u16 w | u16 h | u16 count | count x (u16 x | u16 y | u16 w | u16 h | u32 len | jpeg)
const FRAME_KEY = 1
const FRAME_DELTA = 2

export class FrameDecoder {
  canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private primed = false
  // Frames are decoded in order: a delta must never be drawn before the keyframe it follows.
  private chain: Promise<void> = Promise.resolve()

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d', { alpha: false })!
  }

  reset() {
    this.primed = false
  }

  push(buf: ArrayBuffer, onDrawn: (size: { width: number; height: number }, keyframe: boolean) => void) {
    this.chain = this.chain.then(() => this.decode(buf, onDrawn)).catch(() => undefined)
  }

  private async decode(buf: ArrayBuffer, onDrawn: (size: { width: number; height: number }, keyframe: boolean) => void) {
    const v = new DataView(buf)
    const type = v.getUint8(0)
    const width = v.getUint16(1, true)
    const height = v.getUint16(3, true)
    if (!width || !height) return
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
    }
    if (type === FRAME_KEY) {
      const bmp = await createImageBitmap(new Blob([buf.slice(5)], { type: 'image/jpeg' }))
      this.ctx.drawImage(bmp, 0, 0)
      bmp.close()
      this.primed = true
      onDrawn({ width, height }, true)
      return
    }
    if (type !== FRAME_DELTA || !this.primed) return
    const count = v.getUint16(5, true)
    let p = 7
    const tiles: Promise<{ x: number; y: number; bmp: ImageBitmap }>[] = []
    for (let i = 0; i < count && p + 12 <= buf.byteLength; i++) {
      const x = v.getUint16(p, true)
      const y = v.getUint16(p + 2, true)
      const len = v.getUint32(p + 8, true)
      p += 12
      if (p + len > buf.byteLength) break
      const data = buf.slice(p, p + len)
      p += len
      tiles.push(createImageBitmap(new Blob([data], { type: 'image/jpeg' })).then((bmp) => ({ x, y, bmp })))
    }
    for (const t of await Promise.all(tiles)) {
      this.ctx.drawImage(t.bmp, t.x, t.y)
      t.bmp.close()
    }
    onDrawn({ width, height }, false)
  }
}

export type AgentMessage = { type: string; [key: string]: unknown }

type Handlers = {
  onState: (s: ConnState) => void
  onMessage: (m: AgentMessage) => void
  onFrame: (buf: ArrayBuffer) => void
}

export type ConnState = 'connecting' | 'open' | 'closed' | 'ended' | 'unauthorized'

/** One WebSocket per session window, reconnecting with backoff until the session ends. */
export class SessionSocket {
  private ws: WebSocket | null = null
  private closed = false
  private retry = 1000
  private timer: number | null = null
  private pingTimer: number | null = null
  latency = 0
  bytesIn = 0
  private sessionId: number
  private h: Handlers

  constructor(sessionId: number, handlers: Handlers) {
    this.sessionId = sessionId
    this.h = handlers
  }

  connect() {
    this.closed = false
    this.h.onState('connecting')
    const ws = new WebSocket(operatorSocketUrl(this.sessionId))
    ws.binaryType = 'arraybuffer'
    this.ws = ws
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: 'auth', token: getToken() ?? '' }))
      this.retry = 1000
      this.h.onState('open')
      this.pingTimer = window.setInterval(() => this.send({ type: 'ping', t: performance.now() }), 3000)
    }
    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') {
        this.bytesIn += (ev.data as ArrayBuffer).byteLength
        this.h.onFrame(ev.data as ArrayBuffer)
        return
      }
      const msg = JSON.parse(ev.data) as AgentMessage
      if (msg.type === 'pong') {
        this.latency = Math.round(performance.now() - (msg.t as number))
        return
      }
      if (msg.type === 'session_ended' || msg.type === 'guest_ended') this.closed = true
      this.h.onMessage(msg)
    }
    ws.onclose = (ev) => {
      if (this.pingTimer) window.clearInterval(this.pingTimer)
      this.ws = null
      if (ev.code === 4401) {
        this.h.onState('unauthorized')
        return
      }
      if (ev.code === 4404 || this.closed) {
        this.h.onState('ended')
        return
      }
      this.h.onState('closed')
      // The backend may have moved (new tunnel address): check before reconnecting.
      void refreshRuntimeConfig()
      this.timer = window.setTimeout(() => this.connect(), this.retry)
      this.retry = Math.min(this.retry * 2, 15000)
    }
  }

  send(msg: Record<string, unknown>) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg))
  }

  /** Bytes waiting to go out; used to pace file uploads. */
  get buffered() {
    return this.ws?.bufferedAmount ?? 0
  }

  close() {
    this.closed = true
    if (this.timer) window.clearTimeout(this.timer)
    if (this.pingTimer) window.clearInterval(this.pingTimer)
    this.ws?.close()
  }
}
