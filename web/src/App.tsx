import { useCallback, useEffect, useRef, useState } from 'react'
import { control, date, get, type MetricInfo, type Row, show, type State, type WorldMap } from './api'
import { Chart } from './Chart'
import { Citizens } from './Citizens'
import { MapView } from './MapView'

const speeds: [string, number][] = [['1 month/s', 30], ['1 year/s', 360], ['10 years/s', 3600]]
const charts = ['population', 'real_gdp_per_capita', 'food_insecurity', 'unemployment', 'wealth_gini', 'consumption_gini',
  'happiness', 'homeless', 'investment', 'workplaces', 'condition', 'theft']

export function App() {
  const [state, setState] = useState<State | null>(null)
  const [metrics, setMetrics] = useState<MetricInfo[]>([])
  const [maps, setMaps] = useState<WorldMap[]>([])
  const [rows, setRows] = useState<Row[][]>([])
  const [error, setError] = useState('')
  const [seed, setSeed] = useState('1')
  const [people, setPeople] = useState('100')
  const [years, setYears] = useState('100')
  const run = useRef({ id: '', day: -1, rows: [] as Row[][], busy: false })

  const accept = useCallback(async (next: State) => {
    const id = `${next.seed}/${next.population}/${next.endDay}`, r = run.current
    setState(next)
    if (r.busy) return
    r.busy = true
    try {
      if (id !== r.id || next.day < r.day) {
        // A new run: load its map and start the history again.
        r.rows = next.worlds.map(() => [])
        setMaps(await Promise.all(next.worlds.map((_, w) => get<WorldMap>(`map?world=${w}`))))
        setSeed(String(next.seed)); setPeople(String(next.population)); setYears(String(Math.round(next.endDay / 360)))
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
  const reset = () => send({ action: 'reset', seed: Number(seed), population: Number(people), days: Number(years) * 360 })

  if (!state) return <p className="p-6">{error || 'Connecting to the simulation…'}</p>
  const names = state.worlds.map((w) => w.name)
  const over = state.day >= state.endDay
  const button = 'border border-line bg-panel px-3 py-1 enabled:hover:border-ink'
  const field = 'w-20 border border-line bg-panel px-2 py-1 font-mono'
  return (
    <main className="mx-auto flex max-w-[1500px] flex-col gap-4 p-4">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-ink pb-3">
        <h1 className="text-lg font-semibold">Clover</h1>
        <p className="font-mono">{date(state.day)} <span className="text-dim">of {Math.round(state.endDay / 360)} years</span></p>
        <div className="flex gap-1">
          <button className={`${button} w-20 font-semibold`} disabled={over} onClick={() => send({ action: state.playing ? 'pause' : 'play' })}>{state.playing ? 'Pause' : 'Play'}</button>
          <button className={button} disabled={over} onClick={() => send({ action: 'step', days: 1 })}>+1 day</button>
          <button className={button} disabled={over} onClick={() => send({ action: 'step', days: 360 })}>+1 year</button>
        </div>
        <div className="flex gap-1">
          {speeds.map(([label, value]) => (
            <button key={value} aria-pressed={state.speed === value} onClick={() => send({ action: 'speed', speed: value })}
              className={`border-b-2 px-2 py-1 ${state.speed === value ? 'border-ink' : 'border-transparent text-dim'}`}>{label}</button>
          ))}
        </div>
        <form className="ml-auto flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void reset() }}>
          <label>Seed <input className={field} type="number" min="0" value={seed} onChange={(e) => setSeed(e.target.value)} /></label>
          <label>People <input className={field} type="number" min="20" max="20000" value={people} onChange={(e) => setPeople(e.target.value)} /></label>
          <label>Years <input className={field} type="number" min="1" value={years} onChange={(e) => setYears(e.target.value)} /></label>
          <button className={button}>New run</button>
        </form>
      </header>
      {error && <p role="alert" className="border border-ink bg-panel p-2">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        {state.worlds.map((w, i) => (
          <section key={w.name} className="border border-line bg-panel p-3" style={{ borderTop: `3px solid var(--world-${i})` }}>
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-base font-semibold">{w.name}</h2>
              <p><span className="font-mono text-base">{w.population}</span> <span className="text-dim">people</span></p>
            </div>
            {maps[i] && <MapView map={maps[i]} world={w} color={`--world-${i}`} />}
            {w.audit && <p role="alert" className="font-semibold">Accounting error: {w.audit}</p>}
          </section>
        ))}
      </div>

      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <div className="col-span-full flex flex-wrap items-baseline gap-x-5">
          <h2 className="text-base font-semibold">This run</h2>
          {names.map((n, i) => <span key={n} className="flex items-center gap-2"><i className="h-0.5 w-5" style={{ background: `var(--world-${i})` }} />{n}</span>)}
          <span className="text-dim">One run with seed {state.seed}. Compare systems with a batch of many seeds, never with one run.</span>
        </div>
        {charts.map((key) => {
          const info = metrics.find((m) => m.key === key)
          return info && <Chart key={key} info={info} rows={rows} names={names} />
        })}
      </section>

      <Citizens names={names} day={state.day} seed={state.seed} />

      <section className="border border-line bg-panel">
        <h2 className="border-b border-line p-3 text-base font-semibold">All measures, last month</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left">
            <thead className="text-xs text-dim"><tr>
              <th className="px-3 py-1 font-normal">Measure</th>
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
      </section>
    </main>
  )
}
