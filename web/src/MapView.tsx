import { useEffect, useRef, useState } from 'react'
import type { WorldMap, WorldState } from './api'

const letters: Record<string, string> = { food: 'F', water: 'W', energy: 'E', materials: 'M', goods: 'G', housing: 'H' }

export function MapView({ map, world, color }: { map: WorldMap; world: WorldState; color: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const el = canvas.current!
    const watch = new ResizeObserver(() => setWidth(el.clientWidth))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  useEffect(() => {
    const el = canvas.current
    if (!el || !width) return
    const css = getComputedStyle(el)
    const paint = (name: string) => css.getPropertyValue(name).trim()
    const ground = ['--water', '--plain', '--forest', '--hill'].map(paint)
    const hue = paint(color), ink = paint('--ink'), panel = paint('--panel')
    const size = width / map.width, ratio = window.devicePixelRatio || 1
    el.width = width * ratio
    el.height = size * map.height * ratio
    const g = el.getContext('2d')!
    g.scale(ratio, ratio)
    map.cells.forEach((cell, i) => {
      g.fillStyle = ground[cell % 4]!
      g.fillRect((i % map.width) * size, Math.floor(i / map.width) * size, size + 0.5, size + 0.5)
    })
    // Homes: darker means more people.
    const most = Math.max(1, ...world.homes.map(([, n]) => n))
    g.fillStyle = hue
    for (const [cell, n] of world.homes) {
      g.globalAlpha = 0.25 + (0.75 * n) / most
      g.fillRect((cell % map.width) * size + 0.5, Math.floor(cell / map.width) * size + 0.5, size - 1, size - 1)
    }
    g.globalAlpha = 1
    // Sites: a letter for the product; solid means people work there, dashed means under construction.
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `600 ${Math.max(8, size * 0.95)}px ${css.fontFamily}`
    for (const place of world.sites) {
      const x = (place.cell % map.width) * size, y = Math.floor(place.cell / map.width) * size
      const busy = place.workers > 0 && !place.building
      g.fillStyle = busy ? ink : panel
      g.fillRect(x - 1, y - 1, size + 2, size + 2)
      g.strokeStyle = ink
      g.lineWidth = 1
      g.setLineDash(place.building ? [2, 2] : [])
      g.strokeRect(x - 0.5, y - 0.5, size + 1, size + 1)
      g.fillStyle = busy ? panel : ink
      g.fillText(letters[place.output]!, x + size / 2, y + size / 2 + 0.5)
    }
  }, [map, world, width, color])

  const find = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), size = box.width / map.width
    const x = Math.floor((e.clientX - box.left) / size), y = Math.floor((e.clientY - box.top) / size)
    setHover(y * map.width + x)
  }
  const site = hover === null ? undefined : world.sites.find((s) => s.cell === hover)
  const people = hover === null ? 0 : (world.homes.find(([cell]) => cell === hover)?.[1] ?? 0)
  const text = site?.building
    ? `Building ${site.output}: ${(site.progress * 100).toFixed(0)} % done, ${site.workers} builders`
    : site
    ? `Site ${site.id}, ${site.output}: ${site.workers} of ${site.capacity} workers, stock ${site.stock.toFixed(0)}, condition ${(site.condition * 100).toFixed(0)} %` +
      (world.market ? `, price ${site.price.toFixed(2)}, wage ${site.wage.toFixed(2)}, ${site.open ? 'open' : 'closed'}` : '')
    : people ? `${people} people live here`
    : 'F farm, W water, E energy, M mine, G factory, H home. Outlined: nobody works there. Dashed: under construction.'
  return (
    <div>
      <canvas ref={canvas} className="block w-full" style={{ aspectRatio: `${map.width} / ${map.height}` }}
        role="img" aria-label={`Map of ${world.name}`} onPointerMove={find} onPointerLeave={() => setHover(null)} />
      <p className="mt-1 min-h-9 text-xs text-dim">{text}</p>
    </div>
  )
}
