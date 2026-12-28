// Roads for the 3D view. The simulation has no roads: people pay for distance only.
// They run on the borders between cells, so they never cross a building.
export interface Roads {
  mask: Uint8Array                                   // per corner: 1 east, 2 north, 4 west, 8 south
  route(from: number, to: number): number[] | null   // corners between two cells
}

class Heap {
  private items: [number, number][] = []
  get size() { return this.items.length }
  push(cost: number, node: number) {
    const a = this.items
    let i = a.push([cost, node]) - 1
    while (i > 0) {
      const up = (i - 1) >> 1
      if (a[up]![0] <= a[i]![0]) break
      ;[a[up], a[i]] = [a[i]!, a[up]!]
      i = up
    }
  }
  pop(): [number, number] {
    const a = this.items, top = a[0]!, last = a.pop()!
    if (a.length) {
      a[0] = last
      for (let i = 0; ;) {
        let low = i
        for (const k of [2 * i + 1, 2 * i + 2]) if (k < a.length && a[k]![0] < a[low]![0]) low = k
        if (low === i) break
        ;[a[low], a[i]] = [a[i]!, a[low]!]
        i = low
      }
    }
    return top
  }
}

// Connects each place to the nearest road that is already there, in the given order.
export function buildRoads(width: number, height: number, cells: number[], places: number[]): Roads {
  const across = width + 1, count = across * (height + 1), mask = new Uint8Array(count)
  const steps = [1, -across, -1, across]
  const corners = (cell: number) => {
    const c = Math.floor(cell / width) * across + (cell % width)
    return [c, c + 1, c + across, c + across + 1]
  }
  const wet = (x: number, y: number) => x < 0 || y < 0 || x >= width || y >= height || cells[y * width + x]! % 4 === 0
  // A border with water on both sides needs a bridge.
  const cost = (corner: number, d: number) => {
    const x = corner % across, y = Math.floor(corner / across)
    const [ax, ay, bx, by] = d === 0 ? [x, y - 1, x, y] : d === 2 ? [x - 1, y - 1, x - 1, y] : d === 1 ? [x - 1, y - 1, x, y - 1] : [x - 1, y, x, y]
    return wet(ax, ay) && wet(bx, by) ? 5 : 1
  }
  const search = (starts: number[], done: (corner: number) => boolean, onRoads: boolean): number[] | null => {
    const best = new Map<number, number>(), from = new Map<number, number>(), heap = new Heap()
    for (const s of starts) { best.set(s, 0); heap.push(0, s) }
    while (heap.size) {
      const [far, at] = heap.pop()
      if (far > best.get(at)!) continue
      if (done(at)) {
        const path = [at]
        for (let p = from.get(at); p !== undefined; p = from.get(p)) path.push(p)
        return path.reverse()
      }
      const x = at % across
      steps.forEach((step, d) => {
        const to = at + step
        if (to < 0 || to >= count || (d === 0 && x === width) || (d === 2 && x === 0)) return
        if (onRoads && !(mask[at]! & (1 << d))) return
        const total = far + cost(at, d)
        if (total < (best.get(to) ?? Infinity)) { best.set(to, total); from.set(to, at); heap.push(total, to) }
      })
    }
    return null
  }
  const joined = new Set<number>()
  for (const place of places) {
    const own = corners(place)
    if (own.some((c) => joined.has(c))) continue
    const path = joined.size ? search(own, (c) => joined.has(c), false) : [own[2]!, own[3]!]
    path?.forEach((c, i) => {
      joined.add(c)
      if (!i) return
      const back = path[i - 1]!, d = steps.indexOf(c - back)
      mask[back]! |= 1 << d
      mask[c]! |= 1 << ((d + 2) % 4)
    })
  }
  const routes = new Map<string, number[] | null>()
  return {
    mask,
    route(from, to) {
      const key = `${from}/${to}`
      if (!routes.has(key)) {
        const ends = new Set(corners(to))
        routes.set(key, search(corners(from).filter((c) => mask[c]), (c) => ends.has(c) && mask[c]! > 0, true))
      }
      return routes.get(key)!
    },
  }
}
