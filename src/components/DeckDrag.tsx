import { Layers } from 'lucide-react'
import { useEffect, useRef, useState, type HTMLAttributes, type PointerEvent as ReactPointerEvent } from 'react'
import type { Deck } from '../lib/types'

/** Drop zone key for "no folder". Folder zones use the folder id. */
export const NO_FOLDER = ''
const HOLD_MS = 350
const SLOP = 8

interface Live {
  deck: Deck
  pointer: number
  sx: number
  sy: number
  active: boolean
  timer?: number
}

/**
 * Drag decks onto folders: mouse drags after a small move, touch after a long press (so normal
 * scrolling still works). Rows spread `rowProps(deck)`, drop zones spread `zoneProps(key)`.
 */
export function useDeckDrag(onDrop: (deck: Deck, folderId: string | null) => void) {
  const [drag, setDrag] = useState<{ deck: Deck; x: number; y: number; over?: string } | null>(null)
  const live = useRef<Live | null>(null)
  const justDropped = useRef(false)
  const dropRef = useRef(onDrop)
  dropRef.current = onDrop

  // Once a touch drag is live, stop the page from scrolling under the finger.
  useEffect(() => {
    const block = (e: TouchEvent) => live.current?.active && e.preventDefault()
    document.addEventListener('touchmove', block, { passive: false })
    return () => document.removeEventListener('touchmove', block)
  }, [])

  const zoneAt = (x: number, y: number) => (document.elementFromPoint(x, y)?.closest('[data-drop]') as HTMLElement | null)?.dataset.drop

  const activate = (x: number, y: number) => {
    const l = live.current
    if (!l) return
    l.active = true
    navigator.vibrate?.(10)
    setDrag({ deck: l.deck, x, y, over: zoneAt(x, y) })
  }

  const end = (drop: boolean, e?: PointerEvent) => {
    const l = live.current
    if (!l) return
    clearTimeout(l.timer)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    live.current = null
    setDrag(null)
    if (!l.active) return
    justDropped.current = true
    setTimeout(() => (justDropped.current = false), 50)
    const over = drop && e ? zoneAt(e.clientX, e.clientY) : undefined
    if (over === undefined) return
    const folderId = over === NO_FOLDER ? null : over
    if ((l.deck.folder_id ?? null) !== folderId) dropRef.current(l.deck, folderId)
  }

  function move(e: PointerEvent) {
    const l = live.current
    if (!l || e.pointerId !== l.pointer) return
    const far = Math.hypot(e.clientX - l.sx, e.clientY - l.sy) > SLOP
    if (!l.active) {
      if (!far) return
      if (e.pointerType === 'mouse') activate(e.clientX, e.clientY)
      else end(false) // moved before the long press: it's a scroll
      return
    }
    // Scroll the page when dragging near the top or bottom edge.
    const edge = 60
    if (e.clientY < edge) window.scrollBy(0, -12)
    else if (e.clientY > window.innerHeight - edge) window.scrollBy(0, 12)
    setDrag({ deck: l.deck, x: e.clientX, y: e.clientY, over: zoneAt(e.clientX, e.clientY) })
  }
  function up(e: PointerEvent) {
    end(true, e)
  }
  function cancel() {
    end(false)
  }

  const rowProps = (deck: Deck): HTMLAttributes<HTMLDivElement> => ({
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.button !== 0 || live.current || (e.target as HTMLElement).closest('button')) return
      live.current = { deck, pointer: e.pointerId, sx: e.clientX, sy: e.clientY, active: false }
      if (e.pointerType !== 'mouse') live.current.timer = window.setTimeout(() => activate(e.clientX, e.clientY), HOLD_MS)
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', cancel)
    },
    // Links are natively draggable; that would cancel our pointer stream.
    onDragStart: (e) => e.preventDefault(),
    onContextMenu: (e) => live.current && e.preventDefault(),
    onClickCapture: (e) => {
      if (justDropped.current) (e.preventDefault(), e.stopPropagation())
    },
  })

  const zoneProps = (key: string) => ({
    'data-drop': key,
    className: drag ? (drag.over === key ? 'drop-zone over' : 'drop-zone') : undefined,
  })

  const ghost = drag && (
    <div className="drag-ghost" style={{ left: drag.x, top: drag.y }}>
      <Layers size={16} /> <span className="truncate">{drag.deck.title || 'Untitled deck'}</span>
    </div>
  )

  return { rowProps, zoneProps, dragging: !!drag, ghost }
}
