export type Row = { day: number } & Record<string, number | null>
export interface MetricInfo { key: string; label: string; unit: string; definition: string }
export interface Site {
  id: number; cell: number; building: boolean; progress: number; condition: number; debt: number
  output: string; workers: number; capacity: number; owner: number; open: boolean
  stock: number; price: number; wage: number; deposit: number | null
}
export interface WorldState {
  name: string; market: boolean; population: number; latest: Row | null
  store: Record<string, number>; sites: Site[]; audit: string
  homes: [cell: number, people: number][]
  houses: [id: number, cell: number, residents: number][]
  camps: [cell: number, people: number][]          // people without a home
  commutes: [homeCell: number, site: number, workers: number][]
}
export interface State {
  day: number; endDay: number; playing: boolean; speed: number; seedText: string; population: number; worlds: WorldState[]
}
export interface WorldMap { width: number; height: number; cells: number[] }
export interface Brief {
  id: number; name: string; alive: boolean; age: number; sex: string; occupation: string | null
  money: number; happiness: number; health: number; goal: string
}
export interface Person { id: number; name: string; alive: boolean }
export interface Citizen extends Brief {
  cause: string | null; education: number; stock: Record<string, number>; nutrition: number; hydration: number
  comfort: number; motivation: number; stress: number; mother: Person | null; father: Person | null; spouse: Person | null
  children: Person[]; friends: Person[]; site: number | null; savings: number; space: number; dwelling: number | null; ownedHomes: { id: number; rent: number; debt: number }[]
  businesses: { id: number; output: string; open: boolean }[]
  events: { day: number; text: string }[]; traits: Record<string, number>; mind: Record<string, number>
  memories: { kind: string; strength: number; lastDay: number }[]
  decisions: { day: number; goal: string; why: string; score: number; other: string; otherScore: number }[]
}

async function read<T>(response: Response): Promise<T> {
  const body = await response.json()
  if (!response.ok) throw new Error(body.error ?? response.statusText)
  return body as T
}
export const get = <T,>(path: string) => fetch(`/api/${path}`).then((r) => read<T>(r))
export const control = (command: object) =>
  fetch('/api/control', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command) })
    .then((r) => read<State>(r))

export const yearOf = (day: number) => Math.floor(day / 360) + 1
export const date = (day: number) => `year ${yearOf(day)}, day ${(day % 360) + 1}`
export function show(value: number | null | undefined, unit = ''): string {
  if (value === null || value === undefined) return 'n/a'
  if (unit === 'share') return `${(value * 100).toFixed(1)} %`
  if (unit === 'people' && value >= 1000) return value.toLocaleString('en', { maximumFractionDigits: 0 })
  if (unit === 'people' || unit === 'sites' || unit === 'per month') return value.toFixed(0)
  return Math.abs(value) >= 100 ? value.toFixed(0) : value.toFixed(2)
}

// The change over a year, in the unit of the measure.
export function change(now: number | null | undefined, before: number | null | undefined, unit: string): string {
  if (now == null || before == null) return ''
  const d = now - before
  const text = unit === 'share' ? `${Math.abs(d * 100).toFixed(1)} pts` : show(Math.abs(d), unit)
  if (Number.parseFloat(text) === 0) return 'no change'
  return `${d > 0 ? '▲' : '▼'} ${text}`
}

export interface Kind { key: string; letter: string; one: string; many: string; color: string; text: string }
// Letters and colors of the places on the map.
export const kinds: Kind[] = [
  { key: 'food', letter: 'F', one: 'Farm', many: 'Farms', color: '--food', text: '#ffffff' },
  { key: 'water', letter: 'W', one: 'Well', many: 'Wells', color: '--water-site', text: '#111111' },
  { key: 'energy', letter: 'E', one: 'Power plant', many: 'Power plants', color: '--energy', text: '#111111' },
  { key: 'materials', letter: 'M', one: 'Mine', many: 'Mines', color: '--materials', text: '#ffffff' },
  { key: 'goods', letter: 'G', one: 'Factory', many: 'Factories', color: '--goods', text: '#ffffff' },
]
