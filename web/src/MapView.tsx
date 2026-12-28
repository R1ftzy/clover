import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { type Kind, kinds, type Site, type WorldMap, type WorldState } from './api'
import { FlatMap } from './FlatMap'

const kindOf = (output: string) => kinds.find((k) => k.key === output)
const percent = (v: number) => `${(v * 100).toFixed(0)} %`
const title = (s: Site) => `${kindOf(s.output)?.one ?? 'Home'} ${s.building ? '(being built)' : `#${s.id}`}`
const status = (s: Site) => s.building ? `${percent(s.progress)} built, ${s.workers} builders`
  : s.workers ? `${s.workers} of ${s.capacity} jobs filled` : 'nobody works here'

function Marker({ kind }: { kind: Kind }) {
  return <i aria-hidden className="inline-grid size-5 shrink-0 place-items-center rounded-[3px] text-xs font-bold not-italic" style={{ background: `var(${kind.color})`, color: kind.text }}>{kind.letter}</i>
}

export interface Hover { cell: number; site?: number; x: number; y: number }
export interface ViewProps {
  map: WorldMap; world: WorldState; only: string | null; picked: number | null
  onHover: (at: Hover | null) => void; onPick: (site: number | null) => void
}

// Where the 3D view opens, in cells. `wheel`: the scroll wheel opened it and goes on to zoom.
export interface Start { x: number; y: number; wheel?: boolean }

// three.js and the models are large, so they load only when somebody zooms in.
const CityView = lazy(() => import('./CityView'))

export function MapView({ map, world, playing, openCitizen }: {
  map: WorldMap; world: WorldState; playing: boolean; openCitizen: (id: number) => void
}) {
  const [hover, setHover] = useState<Hover | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const [only, setOnly] = useState<string | null>(null)
  const [near, setNear] = useState(false), [start, setStart] = useState<Start | null>(null)
  const [large, setLarge] = useState(false)
  const [failed, setFailed] = useState('')
  const [effects, setEffects] = useState(() => localStorage.getItem('clover-effects') !== 'off')
  const frame = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!large) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setLarge(false) }
    window.addEventListener('keydown', key)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = '' }
  }, [large])

  const site = world.sites.find((s) => s.id === picked)
  const over = world.sites.find((s) => s.id === hover?.site)
  const people = world.homes.find(([cell]) => cell === hover?.cell)?.[1] ?? 0
  const houses = world.houses.filter(([, cell]) => cell === hover?.cell), outside = world.camps.find(([cell]) => cell === hover?.cell)?.[1] ?? 0
  const tip = over ? `${title(over)}: ${status(over)}`
    : houses.length || people ? `${houses.length} ${houses.length === 1 ? 'home' : 'homes'}, ${people} people${outside ? `, ${outside} without a home` : ''}` : ''
  const view = { map, world, only, picked, onHover: setHover, onPick: setPicked }
  const showFlat = !near || !!failed
  const enter = (at: Start | null) => { setFailed(''); setHover(null); setStart(at); setNear(true) }
  const leave = () => { setHover(null); setNear(false) }
  const pickedAt = () => site ? { x: (site.cell % map.width) + 0.5, y: Math.floor(site.cell / map.width) + 0.5 } : null
  const choice = (on: boolean) => `min-h-8 border px-2 ${on ? 'border-ink font-semibold' : 'border-line text-dim hover:text-ink'}`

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
    <div className={large ? 'fixed inset-x-0 bottom-0 top-0 z-[15] flex flex-col gap-3 overflow-y-auto bg-panel p-3 sm:top-[var(--header)] lg:flex-row lg:overflow-hidden' : ''}>
      <div className={large ? 'flex min-h-[60vh] flex-1 flex-col lg:min-h-0' : ''}>
        <div className="mb-2 flex flex-wrap items-center gap-1">
          {large && <b className="mr-2">{world.name}</b>}
          {showFlat ? <button className={choice(false)} title={site ? 'Opens the 3D city at the selected place' : 'Opens the 3D city at the largest town'} onClick={() => enter(pickedAt())}>+ Zoom in to 3D</button>
            : <button className={choice(false)} onClick={leave}>− Whole map</button>}
          {!showFlat && <button className={`${choice(effects)} ml-auto`} aria-pressed={effects} title="Mist, glow, blur and richer colors. Turn them off on a slow computer."
            onClick={() => { setEffects(!effects); localStorage.setItem('clover-effects', effects ? 'off' : 'on') }}>Light effects</button>}
          <button className={`${choice(false)} ${showFlat ? 'ml-auto' : ''}`} onClick={() => setLarge(!large)}>{large ? 'Close full view (Esc)' : 'Full view'}</button>
        </div>
        {failed && near && <p role="status" className="mb-2 text-dim">This browser cannot show the 3D city, so you see the flat map. ({failed})</p>}
        <div ref={frame} className={`relative ${large && !showFlat ? 'min-h-0 flex-1' : ''}`}>
          {showFlat ? <FlatMap {...view} onEnter={enter} /> : (
            <Suspense fallback={<p className="grid aspect-[3/2] place-items-center text-dim">Loading the 3D view…</p>}>
              <CityView {...view} playing={playing} large={large} effects={effects} start={start} onLeave={leave} onFail={setFailed} />
            </Suspense>
          )}
          {tip && hover && (() => {
            const left = hover.x / (frame.current?.clientWidth || 1), low = hover.y < 40
            return (
              <p className="pointer-events-none absolute z-10 w-max max-w-56 border border-line bg-panel px-2 py-1 text-xs"
                style={{ left: hover.x, top: hover.y, transform: `translate(${left > 0.7 ? '-100%' : left < 0.3 ? '0' : '-50%'}, ${low ? '1.75rem' : 'calc(-100% - 6px)'})` }}>{tip}</p>
            )
          })()}
        </div>
        <p className="mt-2 text-xs text-dim">{showFlat
          ? 'Color: people work there. Outline: empty. Dashes: being built. Gray squares: homes. Click a marker for details. Double-click the map, or click it and scroll in, to see that place in 3D.'
          : 'Drag to move, right-drag to turn, click the city and then scroll to zoom. Zoom all the way out to see the whole map. On a phone, use two fingers. Click a letter for details.'}</p>
      </div>
      <div className={large ? 'lg:w-96 lg:shrink-0 lg:overflow-y-auto' : ''}>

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
        {only ? <button className="underline underline-offset-2" onClick={() => setOnly(null)}>Show all workplaces</button>
          : homesBuilding ? `${homesBuilding} ${homesBuilding === 1 ? 'home is' : 'homes are'} being built.` : 'Click a row to show only that kind.'}
      </p>
      {!showFlat && (
        <details className="mt-1 text-xs text-dim">
          <summary className="cursor-pointer hover:text-ink">What the 3D city shows</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            <li>Each house is one home. Gray houses are empty. Each tent is one person without a home. A cell shows at most 25 of them.</li>
            <li>A colored letter and base: people work there. Gray base: nobody works there. Brown walls: bad condition.</li>
            <li>A farm grows crops on as many fields as it has workers for. Smoke: a power plant or a factory has workers.</li>
            <li>Construction sites grow in three steps, from the real progress.</li>
            <li>The people on the roads take the trips to work that people really make, at most 160 at a time. Their looks and their pace are decoration.</li>
            <li>The kind of land in each cell is real: water, plain, forest or hill. Roads, bridges, lamps, plants, heights, weather, floating lights, house models and all land outside the map are decoration.</li>
          </ul>
        </details>
      )}
      </div>
    </div>
  )
}
