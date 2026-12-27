import { useEffect, useState } from 'react'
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

export function Citizens({ names, day, seed }: { names: string[]; day: number; seed: number }) {
  const [world, setWorld] = useState(0)
  const [query, setQuery] = useState('')
  const [list, setList] = useState<Brief[]>([])
  const [id, setId] = useState<number | null>(null)
  const [one, setOne] = useState<Citizen | null>(null)
  const tick = Math.floor(day / 30)

  useEffect(() => { setId(null); setOne(null) }, [world, seed])
  useEffect(() => {
    let live = true
    get<Brief[]>(`citizens?world=${world}&q=${encodeURIComponent(query)}`).then((l) => live && setList(l), () => {})
    return () => { live = false }
  }, [world, query, tick, seed])
  useEffect(() => {
    if (id === null) return
    let live = true
    get<Citizen>(`citizen?world=${world}&id=${id}`).then((c) => live && setOne(c), () => live && setOne(null))
    return () => { live = false }
  }, [world, id, tick, seed])

  const facts: [string, React.ReactNode][] = one ? [
    ['Age', `${one.age}${one.alive ? '' : `, died: ${one.cause}`}`],
    ['Work', one.occupation ? `${one.occupation}, site ${one.site}` : 'none'],
    ['Goal', one.goal],
    ['Money', `${show(one.money)} cash, ${show(one.savings)} saved`],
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
    ...Object.entries(one.traits),
  ] : []

  return (
    <section className="border border-line bg-panel">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
        <h2 className="mr-auto text-base font-semibold">Citizens</h2>
        {names.map((n, i) => (
          <button key={n} onClick={() => setWorld(i)} aria-pressed={world === i}
            className={`border-b-2 px-1 py-1 ${world === i ? 'border-ink' : 'border-transparent text-dim'}`}>{n}</button>
        ))}
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or number" aria-label="Search citizens"
          className="w-44 border border-line bg-page px-2 py-1" />
      </div>
      <div className="grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="h-96 overflow-auto border-line max-md:border-b md:border-r">
          <table className="w-full text-left">
            <thead className="sticky top-0 bg-panel text-xs text-dim">
              <tr><th className="px-3 py-1 font-normal">Name</th><th className="font-normal">Age</th><th className="font-normal">Work</th><th className="pr-3 text-right font-normal">Happiness</th></tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} className={c.id === id ? 'bg-page' : 'hover:bg-page'}>
                  <td className="px-3 py-0.5"><button className="text-left" onClick={() => setId(c.id)}>{c.name}</button></td>
                  <td className="font-mono">{c.age}</td>
                  <td>{c.alive ? (c.occupation ?? '–') : 'dead'}</td>
                  <td className="pr-3 text-right font-mono">{c.happiness.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!list.length && <p className="p-3 text-dim">Nobody matches.</p>}
        </div>
        <div className="h-96 overflow-auto p-3">
          {!one ? <p className="text-dim">Select a citizen to see their life.</p> : (
            <>
              <h3 className="text-base font-semibold">{one.name} <span className="font-mono text-xs font-normal text-dim">#{one.id}, {one.sex}</span></h3>
              <dl className="mt-2 grid grid-cols-[6rem_1fr] gap-y-1">
                {facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-dim">{k}</dt><dd>{v}</dd></div>)}
              </dl>
              <dl className="mt-3 grid grid-cols-2 gap-x-6 sm:grid-cols-3">
                {levels.map(([k, v]) => <div key={k} className="flex justify-between border-b border-line py-0.5"><dt className="text-dim">{k}</dt><dd className="font-mono">{v.toFixed(2)}</dd></div>)}
              </dl>
              <h4 className="mt-3 font-semibold">History</h4>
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
