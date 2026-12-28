import { useEffect, useRef, useState } from 'react'
import { kinds } from './api'
import { City } from './city'
import type { ViewProps } from './MapView'
import { loadArt } from './models'
import { useDark } from './theme'

export default function CityView({ map, world, only, picked, playing, large, effects, onHover, onPick, onFail }: ViewProps & { playing: boolean; large: boolean; effects: boolean; onFail: (reason: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [city, setCity] = useState<City | null>(null)
  const press = useRef({ x: 0, y: 0, moved: false, down: false })
  const dark = useDark()

  useEffect(() => {
    let made: City | undefined, live = true
    const el = canvas.current!
    const watch = new ResizeObserver(() => made?.resize(el.clientWidth, el.clientHeight))
    loadArt().then((art) => {
      if (!live) return
      made = new City(el, map, art)
      made.resize(el.clientWidth, el.clientHeight)
      watch.observe(el)
      setCity(made)
      Object.assign(el, { city: made })  // the automatic checks read it
    }).catch((e: Error) => { if (live) onFail(e.message) })
    return () => { live = false; watch.disconnect(); made?.dispose(); setCity(null) }
  }, [map])

  useEffect(() => {
    if (!city) return
    const css = getComputedStyle(canvas.current!), paint = (name: string) => css.getPropertyValue(name).trim()
    city.update({ world, only, picked, dark, moving: playing, ink: paint('--ink'), panel: paint('--panel'), colors: Object.fromEntries(kinds.map((k) => [k.color, paint(k.color)])) })
  }, [city, world, only, picked, dark, playing])
  useEffect(() => { city?.setLarge(large) }, [city, large])
  useEffect(() => { city?.setEffects(effects) }, [city, effects])

  const under = (e: React.MouseEvent) => {
    const box = canvas.current!.getBoundingClientRect()
    return city?.hit(e.clientX - box.left, e.clientY - box.top) ?? {}
  }
  const tool = 'grid size-9 place-items-center border border-line bg-panel text-base hover:border-ink'
  return (
    <div className={`relative overflow-hidden ${large ? 'h-full min-h-80' : 'aspect-[3/2]'}`}>
      <canvas ref={canvas} className="absolute inset-0 block size-full cursor-grab active:cursor-grabbing" role="img" aria-label={`3D city of ${world.name}. The table lists the same workplaces.`}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDownCapture={(e) => { press.current = { x: e.clientX, y: e.clientY, moved: false, down: true }; city?.takeWheel(true); onHover(null) }}
        onPointerUp={() => { press.current.down = false }}
        onPointerMove={(e) => {
          const p = press.current
          if (p.down) { p.moved ||= Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5; return }
          const at = under(e)
          onHover(at.cell === undefined ? null : { site: at.site, ...city!.project(at.cell, at.site === undefined ? 0.4 : 1) })
        }}
        onPointerLeave={() => { press.current.down = false; city?.takeWheel(large); onHover(null) }}
        onClick={(e) => { if (!press.current.moved) onPick(under(e).site ?? null) }} />
      {!city && <p className="absolute inset-0 grid place-items-center text-dim">Loading the 3D models…</p>}
      <div className="absolute bottom-2 right-2 flex gap-1">
        <button className={tool} aria-label="Turn left" title="Turn left" onClick={() => city?.turn(-Math.PI / 8)}>↺</button>
        <button className={tool} aria-label="Turn right" title="Turn right" onClick={() => city?.turn(Math.PI / 8)}>↻</button>
        <button className={tool} aria-label="Zoom out" title="Zoom out" onClick={() => city?.zoom(1.3)}>−</button>
        <button className={tool} aria-label="Zoom in" title="Zoom in" onClick={() => city?.zoom(1 / 1.3)}>+</button>
        <button className={`${tool} !w-auto px-2 !text-sm`} title="Show every place that is in use" onClick={() => city?.reset()}>Show all</button>
      </div>
    </div>
  )
}
