import { useEffect, useRef, useState } from 'react'
import { type Kind, kinds, type Site, type WorldMap, type WorldState } from './api'

const kindOf = (output: string) => kinds.find((k) => k.key === output)
const percent = (v: number) => `${(v * 100).toFixed(0)} %`
const title = (s: Site) => `${kindOf(s.output)?.one ?? 'Home'} ${s.building ? '(being built)' : `#${s.id}`}`
const status = (s: Site) => s.building ? `${percent(s.progress)} built, ${s.workers} builders`
  : s.workers ? `${s.workers} of ${s.capacity} jobs filled` : 'nobody works here'

function Marker({ kind }: { kind: Kind }) {
  return <i aria-hidden className="inline-grid size-5 shrink-0 place-items-center rounded-[3px] text-xs font-bold not-italic" style={{ background: `var(${kind.color})`, color: kind.text }}>{kind.letter}</i>
}

export function MapView({ map, world, openCitizen }: { map: WorldMap; world: WorldState; openCitizen: (id: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const [only, setOnly] = useState<string | null>(null)
  const [width, setWidth] = useState(0)
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)

  useEffect(() => {
    const el = canvas.current!, scheme = matchMedia('(prefers-color-scheme: dark)')
    const watch = new ResizeObserver(() => setWidth(el.clientWidth))
    const repaint = () => setDark(scheme.matches)
    watch.observe(el)
    scheme.addEventListener('change', repaint)
    return () => { watch.disconnect(); scheme.removeEventListener('change', repaint) }
  }, [])

  const site = world.sites.find((s) => s.id === picked)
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
      const kind = kindOf(s.output), color = kind ? paint(kind.color) : ink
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

  const cellAt = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), size = box.width / map.width
    return Math.floor((e.clientY - box.top) / size) * map.width + Math.floor((e.clientX - box.left) / size)
  }
  // The nearest marker within one cell, so small markers are easy to hit.
  const near = (cell: number | null) => {
    if (cell === null) return undefined
    const far = (s: Site) => Math.max(Math.abs((s.cell % map.width) - (cell % map.width)), Math.abs(Math.floor(s.cell / map.width) - Math.floor(cell / map.width)))
    const people = world.homes.some(([c]) => c === cell)
    return world.sites.filter((s) => (!only || s.output === only) && far(s) <= (people ? 0 : 1)).sort((a, b) => far(a) - far(b))[0]
  }
  const over = near(hover)
  const people = hover === null ? 0 : (world.homes.find(([cell]) => cell === hover)?.[1] ?? 0)
  const tip = over ? `${title(over)}: ${status(over)}` : people ? `Homes: ${people} people live here` : ''
  const at = over?.cell ?? hover ?? 0
  const left = ((at % map.width) + 0.5) / map.width, top = Math.floor(at / map.width) / map.height

  const facts: [string, React.ReactNode][] = !site ? [] : [
    ['Status', status(site)],
    ...(site.building ? [] : [
      ['Condition', percent(site.condition)],
      ['In stock', `${site.stock.toFixed(0)} ${site.output}`],
    ] as [string, React.ReactNode][]),
    ['Owner', site.owner >= 0
      ? <button className="underline underline-offset-2" onClick={() => openCitizen(site.owner)}>Citizen #{site.owner}</button>
      : world.market ? 'nobody' : 'everybody (common)'],
    ...(world.market && !site.building ? [['Price', `${site.price.toFixed(2)} coins`], ['Wage', `${site.wage.toFixed(2)} coins a day`]] as [string, React.ReactNode][] : []),
    ...(site.debt > 0 ? [['Debt', `${site.debt.toFixed(0)} coins`]] as [string, React.ReactNode][] : []),
  ]
  const homesBuilding = world.sites.filter((s) => s.output === 'housing').length
  return (
    <div>
      <div className="relative">
        <canvas ref={canvas} className="block w-full cursor-pointer" style={{ aspectRatio: `${map.width} / ${map.height}` }}
          role="img" aria-label={`Map of ${world.name}. The table below lists the same workplaces.`}
          onPointerMove={(e) => setHover(cellAt(e))} onPointerLeave={() => setHover(null)}
          onClick={(e) => setPicked(near(cellAt(e))?.id ?? null)} />
        {tip && (
          <p className="pointer-events-none absolute z-10 w-max max-w-56 border border-line bg-panel px-2 py-1 text-xs"
            style={{ left: `${left * 100}%`, top: `${top * 100}%`, transform: `translate(${left > 0.7 ? '-100%' : left < 0.3 ? '0' : '-50%'}, ${top < 0.2 ? '1.75rem' : 'calc(-100% - 6px)'})` }}>{tip}</p>
        )}
      </div>
      <p className="mt-2 text-xs text-dim">Color: people work there. Outline: empty. Dashes: being built. Gray squares: homes. Click a marker for details.</p>

      {site && (
        <div className="mt-2 border border-ink p-3">
          <div className="mb-1 flex items-center gap-2">
            {kindOf(site.output) && <Marker kind={kindOf(site.output)!} />}
            <h3 className="mr-auto font-semibold">{title(site)}</h3>
            <button className="px-2 text-dim hover:text-ink" onClick={() => setPicked(null)}>Close</button>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3">
            {facts.map(([k, v]) => <div key={k}><dt className="text-xs text-dim">{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </div>
      )}

      <table className="mt-2 w-full text-left">
        <thead className="text-xs text-dim"><tr>
          <th className="py-1 font-normal">Workplace</th>
          <th className="pl-3 text-right font-normal">Working</th>
          <th className="pl-3 text-right font-normal">Jobs filled</th>
          <th className="pl-3 text-right font-normal">{world.market ? 'Price' : 'In store'}</th>
        </tr></thead>
        <tbody>{kinds.map((k) => {
          const all = world.sites.filter((s) => s.output === k.key), done = all.filter((s) => !s.building), open = done.filter((s) => s.open && s.stock > 0)
          const sum = (f: (s: Site) => number, of = done) => of.reduce((n, s) => n + f(s), 0)
          const sellers = open.length ? open : done
          return (
            <tr key={k.key} className={`border-t border-line ${only && only !== k.key ? 'text-dim' : ''}`}>
              <td className="py-0.5">
                <button className={`flex items-center gap-2 text-left hover:underline ${only === k.key ? 'font-semibold' : ''}`} aria-pressed={only === k.key} title="Show only these on the map"
                  onClick={() => setOnly(only === k.key ? null : k.key)}><Marker kind={k} />{k.many}{all.length > done.length && <span className="text-xs text-dim">+{all.length - done.length} being built</span>}</button>
              </td>
              <td className="whitespace-nowrap pl-3 text-right font-mono">{done.filter((s) => s.workers).length}/{done.length}</td>
              <td className="whitespace-nowrap pl-3 text-right font-mono">{sum((s) => s.workers)}/{sum((s) => s.capacity)}</td>
              <td className="whitespace-nowrap pl-3 text-right font-mono">{world.market ? (sellers.length ? (sum((s) => s.price, sellers) / sellers.length).toFixed(2) : 'n/a') : (world.store[k.key] ?? 0).toFixed(0)}</td>
            </tr>
          )
        })}</tbody>
      </table>
      <p className="mt-1 min-h-5 text-xs text-dim">
        {only ? <button className="underline underline-offset-2" onClick={() => setOnly(null)}>Show all workplaces on the map</button>
          : homesBuilding ? `${homesBuilding} ${homesBuilding === 1 ? 'home is' : 'homes are'} being built.` : 'Click a row to show only that kind on the map.'}
      </p>
    </div>
  )
}
