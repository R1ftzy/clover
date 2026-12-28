import { useCallback, useEffect, useRef, useState } from 'react'
import { change, control, date, get, type MetricInfo, type Row, show, type State, type WorldMap } from './api'
import { Chart } from './Chart'
import { Citizens, type Pick } from './Citizens'
import { MapView } from './MapView'

// Simulated days that pass in one real second.
const speeds: [string, number][] = [['1 week', 7], ['1 month', 30], ['1 year', 360], ['10 years', 3600]]
const steps: [string, number][] = [['+1 day', 1], ['+1 month', 30], ['+1 year', 360]]
const glance = ['population', 'happiness', 'food_insecurity', 'real_gdp_per_capita', 'consumption_gini', 'unemployment']
const topics: [string, string[]][] = [
  ['Overview', glance],
  ['Daily life', ['happiness', 'health', 'food_insecurity', 'food_stock_days', 'homeless', 'places_per_person']],
  ['People', ['population', 'births', 'deaths', 'hunger_deaths', 'infant_deaths', 'age_at_death']],
  ['Work and output', ['real_gdp_per_capita', 'real_gdp', 'productivity', 'unemployment', 'motivation', 'open_sites', 'workplaces', 'investment', 'condition']],
  ['Inequality', ['consumption_gini', 'wealth_gini', 'median_wealth']],
  ['Money', ['food_price', 'mean_wage', 'rent', 'interest_rate', 'debt', 'bank_failures']],
  ['Black market', ['informal_trade', 'theft']],
]
const ranges: [string, number][] = [['Whole run', 0], ['Last 20 years', 20], ['Last 5 years', 5]]

const wait = (seconds: number) => seconds < 90 ? `${Math.max(1, Math.round(seconds))} seconds` : seconds < 5400 ? `${Math.round(seconds / 60)} minutes` : `${(seconds / 3600).toFixed(1)} hours`

export function App() {
  const [state, setState] = useState<State | null>(null)
  const [metrics, setMetrics] = useState<MetricInfo[]>([])
  const [maps, setMaps] = useState<WorldMap[]>([])
  const [rows, setRows] = useState<Row[][]>([])
  const [error, setError] = useState('')
  const [seed, setSeed] = useState('1')
  const [people, setPeople] = useState('100')
  const [years, setYears] = useState('100')
  const [resets, setResets] = useState(0)  // the same settings can start again
  const [setup, setSetup] = useState(false)
  const [flat, setFlat] = useState(() => localStorage.getItem('clover-view') === 'flat')
  const [rate, setRate] = useState(0)  // measured days per second
  const pace = useRef<{ at: number; day: number; speed: number }[]>([])
  const header = useRef<HTMLElement>(null)
  const [topic, setTopic] = useState(0)
  const [range, setRange] = useState(0)
  const [pick, setPick] = useState<Pick>({ world: 0, id: null })
  const run = useRef({ id: '', day: -1, rows: [] as Row[][], busy: false })

  const accept = useCallback(async (next: State) => {
    const id = `${next.seedText}/${next.population}/${next.endDay}`, r = run.current
    setState(next)
    // The computer can be slower than the chosen speed, so the time left comes from the last seconds.
    const last = pace.current.at(-1)
    if (!next.playing || !last || last.speed !== next.speed || next.day < last.day) pace.current = []
    pace.current = [...pace.current.slice(-8), { at: performance.now(), day: next.day, speed: next.speed }]
    const start = pace.current[0]!, end = pace.current.at(-1)!
    setRate(end.at - start.at > 1500 ? (1000 * (end.day - start.day)) / (end.at - start.at) : 0)
    if (r.busy) return
    r.busy = true
    try {
      if (id !== r.id || next.day < r.day) {
        // A new run: load its map and start the history again.
        r.rows = next.worlds.map(() => [])
        setPick((p) => ({ world: p.world, id: null }))
        setResets((n) => n + 1)
        setMaps(await Promise.all(next.worlds.map((_, w) => get<WorldMap>(`map?world=${w}`))))
        setSeed(next.seedText); setPeople(String(next.population)); setYears(String(Math.round(next.endDay / 360)))
        r.id = id
      }
      r.day = next.day
      const fresh = await Promise.all(r.rows.map((have, w) => get<Row[]>(`history?world=${w}&since=${have.at(-1)?.day ?? -1}`)))
      if (fresh.some((f) => f.length) || !next.day) {
        r.rows = r.rows.map((have, w) => [...have, ...fresh[w]!])
        setRows(r.rows)
      }
    } finally { r.busy = false }
  }, [])

  const poll = useCallback(() => get<State>('state').then(accept).then(() => setError(''), (e: Error) => setError(`No answer from the simulation: ${e.message}`)), [accept])
  useEffect(() => {
    let live = true, timer = 0
    get<MetricInfo[]>('metrics').then(setMetrics, () => {})
    const loop = async () => { await poll(); if (live) timer = window.setTimeout(loop, 500) }
    void loop()
    return () => { live = false; clearTimeout(timer) }
  }, [poll])

  const send = (command: object) => control(command).then(accept).then(() => setError(''), (e: Error) => setError(e.message))
  const reset = () => { setSetup(false); return send({ action: 'reset', seed, population: Number(people), days: Number(years) * 360 }) }

  // The full view of a city starts below the header.
  useEffect(() => {
    if (!header.current) return
    const watch = new ResizeObserver(([e]) => document.documentElement.style.setProperty('--header', `${e!.target.getBoundingClientRect().height}px`))
    watch.observe(header.current)
    return () => watch.disconnect()
  }, [!state])
  const chooseView = (next: boolean) => { setFlat(next); localStorage.setItem('clover-view', next ? 'flat' : '3d') }

  // Space plays and pauses, unless the key belongs to a control.
  const playing = state?.playing
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || (e.target as HTMLElement).closest('button, input, summary, a')) return
      e.preventDefault()
      void send({ action: playing ? 'pause' : 'play' })
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  if (!state) return <p className="p-6">{error || 'Connecting to the simulation…'}</p>
  const names = state.worlds.map((w) => w.name)
  const runKey = `${state.seedText}/${state.population}/${state.endDay}/${resets}`
  const over = state.day >= state.endDay
  const button = 'min-h-9 border border-line bg-panel px-3 enabled:hover:border-ink'
  const field = 'mt-1 block w-28 border border-line bg-page px-2 py-1 font-mono'
  const hint = 'mt-1 block w-56 text-xs text-dim'
  const tab = (on: boolean) => `min-h-9 border-b-2 px-2 ${on ? 'border-ink font-semibold' : 'border-transparent text-dim hover:text-ink'}`
  const now = state.day / 360
  const speed = speeds.find(([, v]) => v === state.speed)?.[0] ?? `${state.speed} days`
  const slow = rate > 0 && rate < state.speed * 0.8
  const left = (state.endDay - state.day) / (rate || state.speed)
  const key = (w: number) => <i className="h-0.5 w-4 shrink-0" style={{ background: `var(--world-${w})` }} />
  const openCitizen = (world: number, id: number) => {
    setPick({ world, id })
    document.getElementById('citizens')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  return (
    <main className="mx-auto flex max-w-[1500px] flex-col gap-5 p-4 pt-0">
      <header ref={header} className="z-20 -mx-4 border-b border-ink bg-page px-4 pt-3 sm:sticky sm:top-0">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pb-3">
          <h1 className="text-lg font-semibold">Clover</h1>
          <div className="flex flex-wrap gap-1">
            <button className="min-h-9 w-24 border border-ink bg-ink font-semibold text-page disabled:opacity-45" disabled={over} title="Space key"
              onClick={() => send({ action: state.playing ? 'pause' : 'play' })}>{over ? 'Finished' : state.playing ? 'Pause' : 'Play'}</button>
          </div>
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Speed" title="How much simulated time passes in one real second">
            <span className="mr-1 text-dim">Each second plays</span>
            {speeds.map(([label, value]) => (
              <button key={value} aria-pressed={state.speed === value} className={tab(state.speed === value)}
                onClick={() => send({ action: 'speed', speed: value })}>{label}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Skip ahead" title="Calculates this much time at once, then pauses">
            <span className="mr-1 text-dim">Skip ahead</span>
            {steps.map(([label, days]) => <button key={days} className={button} disabled={over} onClick={() => send({ action: 'step', days })}>{label}</button>)}
          </div>
          <p className="ml-auto font-mono">{date(state.day)} <span className="text-dim">of {Math.round(state.endDay / 360)} years</span></p>
          <button className={button} aria-expanded={setup} onClick={() => setSetup(!setup)}>New run…</button>
        </div>
        <p className="pb-2 text-xs text-dim">{over ? 'The run is finished. Start a new run to continue.'
          : state.playing ? `Playing: ${speed} of simulated time passes each second. ${slow ? `This computer reaches ${rate >= 360 ? `${(rate / 360).toFixed(1)} years` : `${rate.toFixed(0)} days`} per second. ` : ''}About ${wait(left)} to the end of the run.`
          : `Paused. Play runs ${speed} of simulated time each second, about ${wait((state.endDay - state.day) / state.speed)} to the end. Speed changes only how fast you watch, never the result.`}</p>
        {setup && (
          <form className="flex flex-wrap items-start gap-x-6 gap-y-3 border-t border-line py-3" onSubmit={(e) => { e.preventDefault(); void reset() }}>
            <label>People at the start<input className={field} type="number" required min="20" max="20000" value={people} onChange={(e) => setPeople(e.target.value)} /><span className={hint}>20 to 20,000, in each world. The land and the number of workplaces grow with it. More people run slower.</span></label>
            <label>Years to run<input className={field} type="number" required min="1" value={years} onChange={(e) => setYears(e.target.value)} /><span className={hint}>Simulated years. The run stops there. A year has 360 days.</span></label>
            <label>Seed<input className={field} inputMode="numeric" pattern="[0-9]+" required value={seed} onChange={(e) => setSeed(e.target.value)} /><span className={hint}>The number that decides all chance. The same seed gives the same land, people and luck. Another seed gives another history.</span></label>
            <div className="flex flex-col items-start gap-2">
            <button type="button" className={button} onClick={() => setSeed(String(Math.floor(Math.random() * 1e6)))}>Random seed</button>
            <button className="min-h-9 border border-ink bg-ink px-3 font-semibold text-page">Start new run</button>
            <p className="max-w-60 text-xs text-dim">A new run replaces the current one.</p>
            </div>
          </form>
        )}
        <div className="-mx-4 h-1 bg-line" role="progressbar" aria-label="Progress of the run" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((100 * state.day) / state.endDay)}>
          <div className="h-full bg-ink" style={{ width: `${(100 * state.day) / state.endDay}%` }} />
        </div>
      </header>
      {error && <p role="alert" className="border border-ink bg-panel p-2">{error}</p>}
      {state.day === 0 && <p>Two worlds start with the same land and people. Only the economic rules differ. Press <b>Play</b> to see what happens.</p>}

      {state.worlds.some((w) => w.latest) && <section>
        <div className="mb-2 flex flex-wrap items-baseline gap-x-3">
          <h2 className="text-base font-semibold">Now</h2>
          {names.map((n, i) => <span key={n} className="flex items-center gap-2 self-center">{key(i)}{n}</span>)}
          <span className="text-dim">Last month, and the change in one year. This is one run: other seeds can end differently.</span>
        </div>
        <div className="grid grid-cols-2 gap-px border border-line bg-line md:grid-cols-3 xl:grid-cols-6">
          {glance.map((k) => {
            const info = metrics.find((m) => m.key === k)
            return info && (
              <div key={k} className="bg-panel p-3" title={info.definition}>
                <h3 className="mb-1">{info.label}{info.unit !== 'share' && info.unit !== 'people' && <span className="text-xs text-dim"> {info.unit}</span>}</h3>
                {state.worlds.map((w, i) => (
                  <p key={w.name} className="flex flex-wrap items-center gap-x-2">{key(i)}
                    <b className="font-mono text-base">{show(w.latest?.[k], info.unit)}</b>
                    <span className="sr-only">{w.name}</span>
                    <span className="ml-auto text-xs text-dim">{change(rows[i]?.at(-1)?.[k], rows[i]?.at(-13)?.[k], info.unit)}</span></p>
                ))}
              </div>
            )
          })}
        </div>
      </section>}

      <div className="grid gap-4 lg:grid-cols-2">
        {state.worlds.map((w, i) => (
          <section key={w.name} className="border border-line bg-panel p-3" style={{ borderTop: `3px solid var(--world-${i})` }}>
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4">
              <h2 className="text-base font-semibold">{w.name}</h2>
              <p className="text-dim">{w.market ? 'Private owners, prices and wages' : 'Common ownership, a plan and rations'}</p>
            </div>
            {maps[i] && <MapView key={runKey} map={maps[i]} world={w} playing={state.playing} flat={flat} setFlat={chooseView} openCitizen={(id) => openCitizen(i, id)} />}
            {w.audit && <p role="alert" className="font-semibold">Accounting error: {w.audit}</p>}
          </section>
        ))}
      </div>

      <section>
        <h2 className="text-base font-semibold">Over time</h2>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 border-b border-line">
          <div className="flex flex-wrap" role="group" aria-label="Topic">
            {topics.map(([label], i) => <button key={label} aria-pressed={topic === i} className={tab(topic === i)} onClick={() => setTopic(i)}>{label}</button>)}
          </div>
          <div className="flex flex-wrap" role="group" aria-label="Time range">
            {ranges.map(([label, value]) => <button key={value} aria-pressed={range === value} className={tab(range === value)} onClick={() => setRange(value)}>{label}</button>)}
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {topics[topic]![1].map((k) => {
            const info = metrics.find((m) => m.key === k)
            return info && <Chart key={k} info={info} rows={rows} names={names} from={range ? Math.max(0, now - range) : 0} />
          })}
        </div>
      </section>

      <Citizens names={names} markets={state.worlds.map((w) => w.market)} day={state.day} run={runKey} pick={pick} setPick={setPick} />

      <details className="border border-line bg-panel">
        <summary className="cursor-pointer p-3 text-base font-semibold">All measures and what they mean</summary>
        <div className="overflow-x-auto border-t border-line">
          <table className="w-full min-w-[760px] text-left">
            <thead className="text-xs text-dim"><tr>
              <th className="px-3 py-1 font-normal">Measure, last month</th>
              {names.map((n) => <th key={n} className="px-3 text-right font-normal">{n}</th>)}
              <th className="px-3 font-normal">Unit</th><th className="px-3 font-normal">Definition</th>
            </tr></thead>
            <tbody>{metrics.map((m) => (
              <tr key={m.key} className="border-t border-line align-top">
                <td className="whitespace-nowrap px-3 py-1">{m.label}</td>
                {state.worlds.map((w) => <td key={w.name} className="whitespace-nowrap px-3 py-1 text-right font-mono">{show(w.latest?.[m.key], m.unit)}</td>)}
                <td className="whitespace-nowrap px-3 py-1 text-dim">{m.unit}</td>
                <td className="px-3 py-1 text-dim">{m.definition}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </main>
  )
}
