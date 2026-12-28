import { useEffect, useRef, useState } from 'react'
import { type Brief, type Citizen, date, get, type Person, show } from './api'

function Link({ person, open }: { person: Person; open: (id: number) => void }) {
  return (
    <button className="underline decoration-line underline-offset-2 hover:decoration-ink" onClick={() => open(person.id)}>
      {person.name}{person.alive ? '' : ' (dead)'}
    </button>
  )
}
function People({ people, open }: { people: (Person | null)[]; open: (id: number) => void }) {
  const known = people.filter((p) => p !== null)
  if (!known.length) return <span className="text-dim">none</span>
  return <span className="flex flex-wrap gap-x-3">{known.map((p) => <Link key={p.id} person={p} open={open} />)}</span>
}

const moved = (by: number) => Math.abs(by) >= 0.005
type Order = 'name' | 'age' | 'occupation' | 'money' | 'happiness'
const columns: [Order, string][] = [['name', 'Name'], ['age', 'Age'], ['occupation', 'Work'], ['money', 'Cash'], ['happiness', 'Happiness']]

function Bars({ title, values }: { title: string; values: [string, number][] }) {
  return (
    <div>
      <h4 className="mb-1 font-semibold">{title}</h4>
      <dl className="grid grid-cols-[7rem_1fr_2.5rem] items-center gap-x-2 gap-y-0.5">
        {values.map(([k, v]) => (
          <div key={k} className="contents"><dt className="text-dim">{k}</dt>
            <dd aria-hidden className="h-1.5 bg-line"><div className="h-full bg-ink" style={{ width: `${Math.min(1, Math.max(0, v)) * 100}%` }} /></dd>
            <dd className="text-right font-mono text-xs">{(v * 100).toFixed(0)}</dd></div>
        ))}
      </dl>
    </div>
  )
}

export interface Pick { world: number; id: number | null }
export function Citizens({ names, markets, day, run, pick, setPick }: { names: string[]; markets: boolean[]; day: number; run: string; pick: Pick; setPick: (p: Pick) => void }) {
  const { world, id } = pick
  const setId = (next: number) => setPick({ world, id: next })
  const box = useRef<HTMLDivElement>(null)
  const [sort, setSort] = useState<{ by: Order; down: boolean }>({ by: 'name', down: false })
  const [query, setQuery] = useState('')
  const [list, setList] = useState<Brief[]>([])
  const [one, setOne] = useState<Citizen | null>(null)
  const tick = Math.floor(day / 30), market = markets[world] ?? true
  const shown = columns.filter(([key]) => market || key !== 'money'), numeric = (key: Order) => key !== 'name' && key !== 'occupation'

  useEffect(() => { setOne(null) }, [world, run, id])
  useEffect(() => { box.current?.scrollTo(0, 0) }, [world, id])
  useEffect(() => {
    let live = true
    get<Brief[]>(`citizens?world=${world}&q=${encodeURIComponent(query)}&limit=500`).then((l) => live && setList(l), () => {})
    return () => { live = false }
  }, [world, query, tick, run])
  useEffect(() => {
    if (id === null) return
    let live = true
    get<Citizen>(`citizen?world=${world}&id=${id}`).then((c) => live && setOne(c), () => live && setOne(null))
    return () => { live = false }
  }, [world, id, tick, run])

  const facts: [string, React.ReactNode][] = one ? [
    ['Age', `${one.age}${one.alive ? '' : `, died: ${one.cause}`}`],
    ['Work', one.occupation ? `${one.occupation}, site ${one.site}` : 'none'],
    ['Goal', `${one.goal}${one.decisions[0] ? ` (${one.decisions[0].why})` : ''}`],
    ['Money', market ? `${show(one.money)} coins in cash, ${show(one.savings)} in the bank` : 'not used in this world'],
    ['Home', one.dwelling === null ? 'homeless' : `home ${one.dwelling}`],
    ['Owns homes', one.ownedHomes.map((h) => `home ${h.id}${h.debt ? ` (debt ${show(h.debt)})` : ''}`).join(', ') || 'none'],
    ['Pantry', Object.entries(one.stock).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')],
    ['Businesses', one.businesses.map((b) => `${b.output} (site ${b.id}${b.open ? '' : ', closed'})`).join(', ') || 'none'],
    ['Partner', <People people={[one.spouse]} open={setId} />],
    ['Parents', <People people={[one.mother, one.father]} open={setId} />],
    ['Children', <People people={one.children} open={setId} />],
    ['Friends', <People people={one.friends} open={setId} />],
  ] : []
  const levels: [string, number][] = one ? [
    ['health', one.health], ['nutrition', one.nutrition], ['hydration', one.hydration], ['comfort', one.comfort], ['living space', one.space],
    ['happiness', one.happiness], ['stress', one.stress], ['motivation', one.motivation], ['education', one.education],
  ] : []
  const sorted = [...list].sort((a, b) => {
    const x = a[sort.by] ?? '', y = b[sort.by] ?? ''
    return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * (sort.down ? -1 : 1)
  })

  return (
    <section id="citizens" className="scroll-mt-28 border border-line bg-panel">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
        <h2 className="mr-auto text-base font-semibold">Citizens</h2>
        {names.map((n, i) => (
          <button key={n} onClick={() => setPick({ world: i, id: null })} aria-pressed={world === i}
            className={`border-b-2 px-1 py-1 ${world === i ? 'border-ink' : 'border-transparent text-dim'}`}>{n}</button>
        ))}
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or number" aria-label="Search citizens"
          className="w-44 border border-line bg-page px-2 py-1" />
      </div>
      <div className="grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="h-[30rem] overflow-auto border-line max-md:h-72 max-md:border-b md:border-r">
          <table className="w-full text-left">
            <thead className="sticky top-0 bg-panel text-xs text-dim">
              <tr>{shown.map(([key, label]) => (
                <th key={key} aria-sort={sort.by === key ? (sort.down ? 'descending' : 'ascending') : 'none'} className={`px-2 py-1 font-normal ${numeric(key) ? 'text-right' : ''}`}>
                  <button className="hover:text-ink" onClick={() => setSort({ by: key, down: sort.by === key ? !sort.down : numeric(key) })}>{label}{sort.by === key ? (sort.down ? ' ▼' : ' ▲') : ''}</button>
                </th>
              ))}</tr>
            </thead>
            <tbody>
              {sorted.map((c) => (
                <tr key={c.id} onClick={() => setId(c.id)} className={`cursor-pointer ${c.id === id ? 'bg-page font-semibold' : 'hover:bg-page'}`}>
                  <td className="px-2 py-1"><button className="text-left">{c.name}</button></td>
                  <td className="px-2 text-right font-mono">{c.age}</td>
                  <td className="px-2">{c.alive ? (c.occupation ?? <span className="text-dim">none</span>) : 'dead'}</td>
                  {market && <td className="px-2 text-right font-mono">{show(c.money)}</td>}
                  <td className="px-2 text-right font-mono">{(c.happiness * 100).toFixed(0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!list.length && <p className="p-3 text-dim">Nobody matches.</p>}
          {list.length >= 500 && <p className="p-3 text-dim">Only the first 500 people. Search to find others.</p>}
        </div>
        <div ref={box} className="h-[30rem] overflow-auto p-3">
          {!one ? <p className="text-dim">Select a person to see their family, work and history.</p> : (
            <>
              <h3 className="text-base font-semibold">{one.name} <span className="font-mono text-xs font-normal text-dim">#{one.id}, {one.sex}</span></h3>
              <dl className="mt-2 grid grid-cols-[6rem_1fr] gap-y-1">
                {facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-dim">{k}</dt><dd>{v}</dd></div>)}
              </dl>
              <div className="mt-4 grid gap-x-8 gap-y-4 lg:grid-cols-2">
                <Bars title="Life now, 0 to 100" values={levels} />
                <Bars title="Character now, 0 to 100 (from birth)" values={Object.entries(one.mind).map(([k, v]) => [moved(v - one.traits[k]!) ? `${k} (${(one.traits[k]! * 100).toFixed(0)})` : k, v])} />
                {one.memories.length > 0 && <Bars title="Memories, 0 to 100, they fade" values={one.memories.map((m) => [m.kind, m.strength])} />}
                {one.decisions.length > 0 && (
                  <div>
                    <h4 className="mb-1 font-semibold">Why this goal, newest first</h4>
                    <ol className="space-y-1">
                      {one.decisions.slice(0, 5).map((d) => (
                        <li key={d.day}><span className="font-mono text-xs text-dim">{date(d.day)}</span><br />{d.goal} <span className="font-mono text-xs">{d.score.toFixed(2)}</span>: {d.why}.
                          <span className="text-dim"> Second choice: {d.other} <span className="font-mono text-xs">{d.otherScore.toFixed(2)}</span></span></li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
              <h4 className="mt-4 mb-1 font-semibold">History, newest first</h4>
              <ol>
                {one.events.map((e, i) => <li key={i} className="flex gap-3"><span className="w-32 shrink-0 font-mono text-xs leading-5 text-dim">{date(e.day)}</span>{e.text}</li>)}
              </ol>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
