import { useEffect, useRef, useState } from 'react'
import { kinds } from './api'
import type { Start, ViewProps } from './MapView'
import { useDark } from './theme'

// The map from above, one square per cell.
export function FlatMap({ map, world, only, picked, onHover, onPick, onEnter }: ViewProps & { onEnter: (at: Start) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const wheel = useRef(false), enter = useRef(onEnter)  // the page keeps the scroll wheel until a click on the map
  enter.current = onEnter
  const [width, setWidth] = useState(0)
  const dark = useDark()

  // The place under the pointer, in cells.
  const place = (e: { clientX: number; clientY: number }) => {
    const box = canvas.current!.getBoundingClientRect()
    return { x: ((e.clientX - box.left) / box.width) * map.width, y: ((e.clientY - box.top) / box.height) * map.height }
  }

  useEffect(() => {
    const el = canvas.current!
    const watch = new ResizeObserver(() => setWidth(el.clientWidth))
    watch.observe(el)
    const scroll = (e: WheelEvent) => {
      if (!wheel.current || e.deltaY >= 0) return
      e.preventDefault()
      enter.current({ ...place(e), wheel: true })
    }
    el.addEventListener('wheel', scroll, { passive: false })
    return () => { watch.disconnect(); el.removeEventListener('wheel', scroll) }
  }, [map])

  useEffect(() => {
    const el = canvas.current
    if (!el || !width) return
    const css = getComputedStyle(el)
    const paint = (name: string) => css.getPropertyValue(name).trim()
    const ground = ['--water', '--plain', '--forest', '--hill'].map(paint)
    const ink = paint('--ink'), panel = paint('--panel')
    const size = width / map.width, ratio = window.devicePixelRatio || 1
    el.width = width * ratio
    el.height = size * map.height * ratio
    const g = el.getContext('2d')!
    g.scale(ratio, ratio)
    map.cells.forEach((cell, i) => {
      g.fillStyle = ground[cell % 4]!
      g.fillRect((i % map.width) * size, Math.floor(i / map.width) * size, size + 0.5, size + 0.5)
    })
    // Homes are gray, so that color always means a workplace. Stronger means more people.
    const most = Math.max(1, ...world.homes.map(([, n]) => n))
    g.fillStyle = ink
    for (const [cell, n] of world.homes) {
      g.globalAlpha = 0.2 + (0.45 * n) / most
      g.fillRect((cell % map.width) * size + 0.5, Math.floor(cell / map.width) * size + 0.5, size - 1, size - 1)
    }
    // Workplaces: full color when people work there, only an outline when not.
    const box = Math.max(12, size * 1.05)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `700 ${box * 0.78}px ${css.fontFamily}`
    for (const s of world.sites) {
      const kind = kinds.find((k) => k.key === s.output), color = kind ? paint(kind.color) : ink
      const x = ((s.cell % map.width) + 0.5) * size, y = (Math.floor(s.cell / map.width) + 0.5) * size
      const busy = s.workers > 0 && !s.building
      g.globalAlpha = only && s.output !== only ? 0.15 : 1
      const shape = (grow: number) => { g.beginPath(); g.roundRect(x - box / 2 - grow, y - box / 2 - grow, box + 2 * grow, box + 2 * grow, 3) }
      shape(1.5)
      g.fillStyle = s.id === picked ? ink : panel
      g.fill()
      shape(busy ? 0 : -1)
      g.fillStyle = busy ? color : panel
      g.fill()
      if (!busy) {
        g.strokeStyle = color
        g.lineWidth = 2
        g.setLineDash(s.building ? [3, 2] : [])
        g.stroke()
        g.setLineDash([])
      }
      g.fillStyle = busy ? kind!.text : ink
      g.fillText(kind?.letter ?? 'H', x, y + 0.5)
      if (s.id === picked) { shape(3); g.strokeStyle = ink; g.lineWidth = 2; g.stroke() }
    }
    g.globalAlpha = 1
  }, [map, world, width, only, picked, dark])

  // The nearest marker within one cell, so small markers are easy to hit.
  const under = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), size = box.width / map.width
    const cx = Math.floor((e.clientX - box.left) / size), cy = Math.floor((e.clientY - box.top) / size), cell = cy * map.width + cx
    const far = (at: number) => Math.max(Math.abs((at % map.width) - cx), Math.abs(Math.floor(at / map.width) - cy))
    const people = world.homes.some(([c]) => c === cell)
    const site = world.sites.filter((s) => (!only || s.output === only) && far(s.cell) <= (people ? 0 : 1)).sort((a, b) => far(a.cell) - far(b.cell))[0]
    const at = site?.cell ?? cell
    return { site: site?.id, cell: at, x: ((at % map.width) + 0.5) * size, y: Math.floor(at / map.width) * size }
  }
  return (
    <canvas ref={canvas} className="block w-full cursor-pointer" style={{ aspectRatio: `${map.width} / ${map.height}` }}
      role="img" aria-label={`Map of ${world.name}. The table lists the same workplaces.`}
      onPointerMove={(e) => onHover(under(e))} onPointerLeave={() => { wheel.current = false; onHover(null) }}
      onClick={(e) => { wheel.current = true; onPick(under(e).site ?? null) }} onDoubleClick={(e) => onEnter(place(e))} />
  )
}
