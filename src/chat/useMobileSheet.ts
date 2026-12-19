import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { animate } from 'motion/react'

type Drag = {
  pointer: number
  start: number
  last: number
  time: number
  velocity: number
}
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function useMobileSheet(dialog: RefObject<HTMLDialogElement | null>, busy: boolean) {
  const [screen] = useState(() => matchMedia('(max-width: 550px)'))
  const [mobile, setMobile] = useState(screen.matches)
  const header = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const offset = useRef(0)
  const motion = useRef<{stop: () => void} | null>(null)

  function reset() {
    motion.current?.stop()
    motion.current = null
    drag.current = null
    offset.current = 0
    dialog.current?.style.removeProperty('transform')
    dialog.current?.removeAttribute('data-moving')
  }

  useEffect(() => {
    const resize = () => { reset(); setMobile(screen.matches) }
    screen.addEventListener('change', resize)
    return () => {
      screen.removeEventListener('change', resize)
      reset()
    }
  }, [screen])

  useEffect(() => {
    const el = header.current
    if (!mobile || !el) return
    // A native fling can swallow the first tap behind the dismissed sheet.
    // Only cancel scrolling on the handle while we're actually dragging.
    const preventFling = (event: TouchEvent) => {
      if (drag.current && event.cancelable) event.preventDefault()
    }
    el.addEventListener('touchmove', preventFling, {passive:false})
    return () => el.removeEventListener('touchmove', preventFling)
  }, [mobile])

  function move(y: number) {
    offset.current = y
    const panel = dialog.current
    if (!panel || reduced()) return
    // Resist upward pulls without lifting the bottom edge away from the viewport.
    panel.style.transform = y < 0 ? 'scaleY(' + (1 + .025 * -y / (80 - y)) + ')' : 'translateY(' + y + 'px)'
  }

  function settle(close: boolean) {
    const panel = dialog.current
    if (!panel?.open) return
    motion.current?.stop()
    drag.current = null
    const finish = () => {
      if (close) panel.close()
      reset()
    }
    if (!mobile || reduced() || (!close && offset.current === 0)) return finish()
    panel.setAttribute('data-moving','')
    const transition = close
      ? {duration:.22, ease:[.32,.72,0,1] as const}
      : {type:'spring' as const, duration:.5, bounce:.2}
    motion.current = animate(offset.current, close ? panel.offsetHeight : 0, {
      ...transition, onUpdate:move, onComplete:finish,
    })
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    const panel = dialog.current
    if (!panel || busy || !event.isPrimary || event.button !== 0 || drag.current ||
      (event.target as Element).closest('button')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    motion.current?.stop()
    panel.setAttribute('data-moving','')
    drag.current = {pointer:event.pointerId, start:event.clientY - offset.current,
      last:event.clientY, time:event.timeStamp, velocity:0}
  }

  function track(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current
    if (!state || state.pointer !== event.pointerId) return
    const elapsed = event.timeStamp - state.time
    if (elapsed >= 12) {
      state.velocity = (event.clientY - state.last) / elapsed
      state.last = event.clientY
      state.time = event.timeStamp
    }
    move(event.clientY - state.start)
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current
    if (!state || state.pointer !== event.pointerId) return
    const distance = event.clientY - state.start
    const threshold = Math.min(120, (dialog.current?.offsetHeight ?? 400) * .3)
    const flick = distance > 32 && event.timeStamp - state.time < 90 && state.velocity > .65
    settle(!busy && event.type === 'pointerup' && (distance > threshold || flick))
  }

  return {
    mobile, reset,
    dismiss: (detail: number) => mobile && detail ? settle(true) : dialog.current?.close(),
    handle: mobile ? {ref:header, onPointerDown:start, onPointerMove:track, onPointerUp:end,
      onPointerCancel:end, onLostPointerCapture:end} : {},
  }
}
