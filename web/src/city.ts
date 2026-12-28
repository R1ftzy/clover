// The 3D view of one world. It only draws the state that the server sends:
// it has no effect on the simulation. What each part means: docs/architecture.md.
import {
  BoxGeometry, CanvasTexture, Color, DirectionalLight, DynamicDrawUsage, Group, HemisphereLight, InstancedMesh, MathUtils, Matrix4, MeshLambertMaterial,
  MOUSE, PerspectiveCamera, Plane, Quaternion, Raycaster, Scene, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, TOUCH, Vector2, Vector3, WebGLRenderer,
} from 'three'
import { MapControls } from 'three/examples/jsm/controls/MapControls.js'
import { kinds, type Site, type WorldMap, type WorldState } from './api'
import { type Model, type Models } from './models'
import { buildRoads, type Roads } from './roads'

export interface Look { world: WorldState; only: string | null; picked: number | null; moving: boolean; dark: boolean; ink: string; panel: string; colors: Record<string, string> }
export interface Spot { cell: number; x: number; y: number }

const maxCars = 80, homesPerCell = 25, labelSize = 18
const houseNames = 'abcdefghikmoqs'.split('').map((c) => `building-type-${c}`)
const factories = ['building-a', 'building-b', 'building-e', 'building-f', 'building-t', 'building-o']
const carNames = ['sedan', 'van', 'suv', 'taxi', 'hatchback-sports', 'truck', 'delivery']
const crops = ['crops_wheatStageB', 'crops_cornStageD', 'crops_wheatStageA']
const trees = ['tree_default', 'tree_oak', 'tree_detailed', 'tree_fat', 'tree_pineRoundC', 'tree_pineDefaultA']
const ground = ['#6fb1d6', '#b5cc82', '#93b873', '#b9b089'].map((c) => new Color(c))
const white = new Color('#ffffff'), empty = new Color('#77777c'), worn = new Color('#8a6f55'), faded = new Color('#b9b9b9')
const leaves = new Color('#ffc46b')  // makes the blue-green of the kit a natural green

// The same number for the same place every time, so that nothing jumps around.
const pick = (seed: number, salt: number) => {
  let h = Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}
const one = <T,>(list: T[], seed: number, salt = 0) => list[Math.floor(pick(seed, salt) * list.length)]!

// Collects copies of models, then draws all copies of a model at once.
class Layer {
  readonly group = new Group()
  private lists = new Map<string, { matrix: Matrix4; color: Color }[]>()
  constructor(private models: Models, private shadows = true) {}
  add(name: string, x: number, z: number, width: number, turn = 0, color = white, y = 0, stretch?: Vector3) {
    const model = this.models[name]!, scale = width / Math.max(model.size.x, model.size.z)
    const matrix = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(up, turn), stretch ?? new Vector3(scale, scale, scale))
    if (!this.lists.has(name)) this.lists.set(name, [])
    this.lists.get(name)!.push({ matrix, color })
  }
  build() {
    this.clear()
    for (const [name, list] of this.lists) {
      const mesh = instances(this.models[name]!, list.length)
      list.forEach((item, i) => { mesh.setMatrixAt(i, item.matrix); mesh.setColorAt(i, item.color) })
      mesh.castShadow = mesh.receiveShadow = this.shadows
      this.group.add(mesh)
    }
    this.lists.clear()
  }
  clear() {
    for (const mesh of this.group.children) (mesh as InstancedMesh).dispose()
    this.group.clear()
  }
}
const up = new Vector3(0, 1, 0)
function instances(model: Pick<Model, 'geometry' | 'material'>, count: number) {
  const mesh = new InstancedMesh(model.geometry, model.material, count)
  mesh.frustumCulled = false
  return mesh
}

interface Car { mesh: InstancedMesh; index: number; path: Vector3[]; length: number; start: number }

export class City {
  private renderer: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera(32, 1, 0.1, 2000)
  private controls: MapControls
  private sky = new HemisphereLight('#ffffff', '#a89f86', 1.9)
  private sun = new DirectionalLight('#fff4e0', 2.4)
  private nature: Layer; private roadLayer: Layer; private town: Layer
  private labels = new Group()
  private labelArt = new Map<string, SpriteMaterial>()
  private cars: Car[] = []; private carGroup = new Group()
  private smoke: InstancedMesh | undefined; private chimneys: Vector3[] = []
  private puff = { geometry: new SphereGeometry(1, 8, 6), material: new MeshLambertMaterial({ color: '#d8d8d8', transparent: true, opacity: 0.6, depthWrite: false }) }
  private land = { geometry: new BoxGeometry(1, 0.5, 1), material: new MeshLambertMaterial() }
  private plates = { geometry: new BoxGeometry(0.8, 0.02, 0.8), material: new MeshLambertMaterial() }
  private plateMesh: InstancedMesh | undefined; private landMesh: InstancedMesh
  private roads: Roads | undefined
  private keys = { places: '', town: '', labels: '', cars: '' }
  private look: Look | undefined
  private seen = false; private frame = 0; private last = 0; private clock = 0
  private bounds = { left: 0, right: 0, top: 0, bottom: 0 }
  private width = 1; private height = 1
  private watch: IntersectionObserver
  private still = matchMedia('(prefers-reduced-motion: reduce)')

  constructor(private canvas: HTMLCanvasElement, private map: WorldMap, private models: Models) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.autoUpdate = false
    this.nature = new Layer(models); this.roadLayer = new Layer(models, false); this.town = new Layer(models)
    this.landMesh = instances(this.land, map.cells.length)
    this.landMesh.receiveShadow = true
    const at = new Matrix4(), color = new Color()
    map.cells.forEach((cell, i) => {
      const p = this.spot(i), kind = cell % 4
      this.landMesh.setMatrixAt(i, at.makeTranslation(p.x, kind ? -0.25 : -0.35, p.z))
      this.landMesh.setColorAt(i, color.copy(ground[kind]!).multiplyScalar(kind ? 0.95 + 0.1 * pick(i, 1) : 1))
    })
    const reach = Math.max(map.width, map.height) * 0.6
    this.sun.position.set(-0.6 * reach, 1.3 * reach, 0.7 * reach)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(4096, 4096)
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1, far: 4 * reach })
    this.sun.shadow.normalBias = 0.02
    this.scene.add(this.sky, this.sun, this.landMesh, this.nature.group, this.roadLayer.group, this.town.group, this.carGroup, this.labels)

    const c = this.controls = new MapControls(this.camera, canvas)
    c.enableDamping = false
    c.maxPolarAngle = 1.35
    c.minDistance = 3
    c.maxDistance = Math.max(map.width, map.height) * 4
    c.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE }
    c.addEventListener('change', () => {
      // The camera cannot lose the land.
      const t = c.target, x = MathUtils.clamp(t.x, -map.width / 2, map.width / 2), z = MathUtils.clamp(t.z, -map.height / 2, map.height / 2)
      this.camera.position.add(new Vector3(x - t.x, -t.y, z - t.z))
      t.set(x, 0, z)
      this.draw()
    })
    this.setLarge(false)
    this.watch = new IntersectionObserver((e) => { this.seen = e.at(-1)!.isIntersecting; this.draw() })
    this.watch.observe(canvas)
  }

  // Small view: the page keeps the scroll wheel and one finger. Large view: the city gets them.
  setLarge(large: boolean) {
    this.takeWheel(large)
    this.controls.touches = { ONE: large ? TOUCH.PAN : null, TWO: TOUCH.DOLLY_ROTATE }
    this.canvas.style.touchAction = large ? 'none' : 'pan-y'
  }
  takeWheel(on: boolean) { this.controls.enableZoom = on }

  private spot(cell: number) {
    return new Vector3((cell % this.map.width) + 0.5 - this.map.width / 2, 0, Math.floor(cell / this.map.width) + 0.5 - this.map.height / 2)
  }
  private corner(c: number) {
    const across = this.map.width + 1
    return new Vector3((c % across) - this.map.width / 2, 0, Math.floor(c / across) - this.map.height / 2)
  }

  update(look: Look) {
    const first = !this.look
    this.look = look
    const { world } = look
    const homes = [...new Set([...world.houses.map((h) => h[1]), ...world.camps.map((c) => c[0])])]
    const places = [...new Set([...homes, ...world.sites.map((s) => s.cell)])]
    const changed = (key: keyof City['keys'], value: unknown) => {
      const text = JSON.stringify(value)
      if (this.keys[key] === text) return false
      this.keys[key] = text
      return true
    }
    const newPlaces = changed('places', places)
    if (newPlaces) {
      this.roads = buildRoads(this.map.width, this.map.height, this.map.cells, places)
      this.drawRoads()
      this.drawNature(new Set(places))
      this.bounds = this.around(places)
    }
    const newTown = changed('town', [world.houses, world.camps, look.only, world.sites.map((s) => [s.id, s.cell, s.output, s.building, s.workers, s.capacity, stage(s), Math.round(s.condition * 10)])])
    if (newTown) this.drawTown()
    if (changed('labels', [world.sites.map((s) => [s.id, s.cell, s.output, s.building, s.workers > 0]), look.only, look.picked, look.dark])) this.drawLabels()
    if (newPlaces || changed('cars', world.commutes)) this.drawCars()
    this.sky.intensity = look.dark ? 1.1 : 1.9
    this.sun.intensity = look.dark ? 1.5 : 2.4
    if (newPlaces || newTown) this.renderer.shadowMap.needsUpdate = true
    // Starts at the largest group of homes that touch, with the places around it.
    if (first) this.reset(this.around(this.largestTown(homes), 2.5))
    this.draw()
  }

  private around(cells: number[], room = 1) {
    const spots = (cells.length ? cells : [0]).map((c) => this.spot(c)), xs = spots.map((p) => p.x), zs = spots.map((p) => p.z)
    return { left: Math.min(...xs) - room, right: Math.max(...xs) + room, top: Math.min(...zs) - room, bottom: Math.max(...zs) + room }
  }
  private largestTown(homes: number[]) {
    const left = new Set(homes), w = this.map.width
    let best: number[] = []
    for (const home of homes) {
      if (!left.delete(home)) continue
      const town = [home]
      for (const at of town) for (const other of left)
        if (Math.max(Math.abs((other % w) - (at % w)), Math.abs(Math.floor(other / w) - Math.floor(at / w))) <= 2) { left.delete(other); town.push(other) }
      if (town.length > best.length) best = town
    }
    return best
  }

  private drawNature(taken: Set<number>) {
    const many = this.map.cells.length > 6000
    this.map.cells.forEach((cell, i) => {
      if (taken.has(i) || cell % 4 === 0) return
      const p = this.spot(i), r = pick(i, 2)
      if (cell % 4 === 2) {
        for (let k = 0; k < (many ? 1 : 3); k++)
          this.nature.add(one(trees, i, 10 + k), p.x + (pick(i, 20 + k) - 0.5) * 0.6, p.z + ((k - 1) * 0.26) + (pick(i, 30 + k) - 0.5) * 0.12, 0.2 + 0.12 * pick(i, 40 + k), pick(i, 50 + k) * 6, leaves)
      } else if (cell % 4 === 3) {
        if (r < 0.22) this.nature.add(one(['mountain_A_grass', 'mountain_B_grass', 'mountain_C_grass'], i, 3), p.x, p.z, 0.85, pick(i, 4) * 6)
        else if (r < 0.55) this.nature.add(one(['hills_A', 'hills_B', 'hills_C'], i, 3), p.x, p.z, 0.85, pick(i, 4) * 6)
        else if (r < 0.8) this.nature.add(one(['rock_largeA', 'rock_largeC', 'rock_smallA'], i, 3), p.x + (r - 0.67) * 2, p.z, 0.25, pick(i, 4) * 6, leaves)
      } else if (r < 0.12) this.nature.add(r < 0.05 ? 'tree_oak' : 'plant_bush', p.x + (pick(i, 5) - 0.5) * 0.5, p.z + (pick(i, 6) - 0.5) * 0.5, r < 0.05 ? 0.28 : 0.14, r * 50, leaves)
    })
    this.nature.build()
  }

  private drawRoads() {
    // Which sides are open when the tile is not turned: 1 east, 2 north, 4 west, 8 south.
    const tiles: [string, number][] = [['road-end', 1], ['road-straight', 5], ['road-bend', 12], ['road-intersection', 13], ['road-crossroad', 15]]
    const size = 0.17, turned = (m: number, n: number) => ((m << n) | (m >> (4 - n))) & 15
    this.roads!.mask.forEach((mask, c) => {
      if (!mask) return
      const p = this.corner(c)
      for (const [name, open] of tiles) {
        const turn = [0, 1, 2, 3].find((n) => turned(open, n) === mask)
        if (turn === undefined) continue
        this.roadLayer.add(name, p.x, p.z, size, (turn * Math.PI) / 2, white, 0.003, new Vector3(size, 0.6, size))
        break
      }
      const long = new Vector3(1 - size, 0.6, size)
      if (mask & 1) this.roadLayer.add('road-straight', p.x + 0.5, p.z, 1, 0, white, 0.003, long)
      if (mask & 8) this.roadLayer.add('road-straight', p.x, p.z + 0.5, 1, Math.PI / 2, white, 0.003, long)
    })
    this.roadLayer.build()
  }

  private drawTown() {
    const { world, only } = this.look!, town = this.town
    // Homes, tents and new homes share the space of a cell.
    const cells = new Map<number, ((x: number, z: number, room: number) => void)[]>()
    const put = (cell: number, draw: (x: number, z: number, room: number) => void) => {
      if (!cells.has(cell)) cells.set(cell, [])
      cells.get(cell)!.push(draw)
    }
    for (const [id, cell, residents] of world.houses)
      put(cell, (x, z, room) => town.add(one(houseNames, id), x, z, Math.min(0.36, room * 0.92), 0, only ? faded : residents ? white : empty))
    for (const [cell, people] of world.camps)
      for (let k = 0; k < people; k++) put(cell, (x, z, room) => town.add('tent', x, z, Math.min(0.2, room * 0.7), pick(cell, k) * 6, only ? faded : white))
    for (const s of world.sites) if (s.output === 'housing')
      put(s.cell, (x, z, room) => town.add(`building_stage_${'ABC'[stage(s)]}`, x, z, Math.min(0.32, room * 0.85), 0, only ? faded : white))
    for (const [cell, draws] of cells) {
      const n = Math.min(draws.length, homesPerCell), side = Math.max(1, Math.ceil(Math.sqrt(n))), room = 0.8 / side, p = this.spot(cell)
      draws.slice(0, n).forEach((draw, i) => {
        const row = Math.floor(i / side), inRow = Math.min(side, n - row * side)
        draw(p.x + ((i % side) - (inRow - 1) / 2) * room, p.z + (row - (Math.ceil(n / side) - 1) / 2) * room, room)
      })
    }

    // Workplaces.
    const works = world.sites.filter((s) => s.output !== 'housing')
    this.chimneys = []
    if (this.plateMesh) { this.scene.remove(this.plateMesh); this.plateMesh.dispose() }
    this.plateMesh = instances(this.plates, Math.max(1, works.length))
    this.plateMesh.count = works.length
    this.plateMesh.receiveShadow = true
    const at = new Matrix4()
    works.forEach((s, i) => {
      const p = this.spot(s.cell), busy = s.workers > 0, away = only !== null && only !== s.output
      const kind = kinds.find((k) => k.key === s.output)!
      this.plateMesh!.setMatrixAt(i, at.makeTranslation(p.x, 0.005, p.z))
      this.plateMesh!.setColorAt(i, away ? faded : busy && !s.building ? new Color(this.look!.colors[kind.color]).lerp(white, 0.45) : new Color('#a7a49c'))
      const tone = away ? faded : busy ? white.clone().lerp(worn, (1 - s.condition) * 0.7) : empty
      const add = (name: string, x: number, z: number, size: number, turn = 0) => town.add(name, p.x + x, p.z + z, size, turn, /^(crops|rock)/.test(name) ? tone.clone().multiply(leaves) : tone, 0.015)
      if (s.building) {
        add(`building_stage_${'ABC'[stage(s)]}`, -0.05, 0, 0.5)
        if (busy) add('building_scaffolding', 0.24, -0.12, 0.26)
        add('construction-barrier', -0.12, 0.32, 0.14)
        add('construction-cone', 0.2, 0.3, 0.06)
      } else if (s.output === 'food') {
        add('building-i', -0.2, -0.2, 0.34)
        // One field per share of the jobs that is filled. The other fields are bare soil.
        const fields = [[0.13, -0.27], [0.13, -0.09], [0.13, 0.09], [0.13, 0.27], [-0.22, 0.09], [-0.22, 0.27]], used = Math.ceil((fields.length * s.workers) / Math.max(1, s.capacity))
        fields.forEach(([x, z], k) => {
          const long = k < 4 ? 3 : 2
          for (let j = 0; j < long; j++) {
            const fx = x! + (j - (long - 1) / 2) * 0.15
            add('crops_dirtRow', fx, z!, 0.15)
            if (k < used) { add(one(crops, s.id), fx - 0.035, z!, 0.07); add(one(crops, s.id), fx + 0.035, z!, 0.07) }
          }
        })
      } else if (s.output === 'water') {
        add('water-tower', -0.12, -0.08, 0.36)
        add('detail-tank-large', 0.2, 0.16, 0.26)
      } else if (s.output === 'energy') {
        add('building-l', 0.1, 0.1, 0.5)
        add('chimney-large', -0.24, -0.2, 0.26)
        add('chimney-large', 0.08, -0.24, 0.22)
        if (busy && !away) this.chimneys.push(this.top('chimney-large', p.x - 0.24, p.z - 0.2, 0.26), this.top('chimney-large', p.x + 0.08, p.z - 0.24, 0.22))
      } else if (s.output === 'materials') {
        add('building_mine_blue', 0, -0.06, 0.62)
        add('rock_largeA', -0.28, 0.26, 0.17, 1); add('rock_largeC', 0.28, 0.28, 0.15, 2)
      } else {
        add(one(factories, s.id), -0.03, -0.08, 0.56)
        add('chimney-medium', 0.3, -0.25, 0.14)
        add(one(['shipping-container-a', 'shipping-container-b', 'shipping-container-c'], s.id, 1), -0.16, 0.3, 0.2, Math.PI / 2)
        if (busy && !away) this.chimneys.push(this.top('chimney-medium', p.x + 0.3, p.z - 0.25, 0.14))
      }
    })
    this.scene.add(this.plateMesh)
    town.build()
    if (this.smoke) { this.scene.remove(this.smoke); this.smoke.dispose(); this.smoke = undefined }
    if (this.chimneys.length) {
      this.smoke = instances(this.puff, this.chimneys.length * 5)
      this.smoke.instanceMatrix.setUsage(DynamicDrawUsage)
      this.scene.add(this.smoke)
    }
  }
  private top(name: string, x: number, z: number, width: number) {
    const size = this.models[name]!.size
    return new Vector3(x, (size.y * width) / Math.max(size.x, size.z), z)
  }

  // The same letters and colors as on the flat map.
  private art(kind: (typeof kinds)[number] | undefined, form: 'busy' | 'idle' | 'plan', picked: boolean) {
    const look = this.look!, key = `${kind?.key}/${form}/${picked}/${look.dark}`
    let art = this.labelArt.get(key)
    if (!art) {
      const el = document.createElement('canvas'), g = el.getContext('2d')!
      el.width = el.height = 64
      const box = (inset: number) => { g.beginPath(); g.roundRect(inset, inset, 64 - 2 * inset, 64 - 2 * inset, 10) }
      box(1); g.fillStyle = picked ? look.ink : look.panel; g.fill()
      const color = kind ? look.colors[kind.color]! : look.ink
      box(picked ? 9 : 5); g.fillStyle = form === 'busy' ? color : look.panel; g.fill()
      if (form !== 'busy') { box(9); g.strokeStyle = color; g.lineWidth = 6; if (form === 'plan') g.setLineDash([10, 7]); g.stroke() }
      g.fillStyle = form === 'busy' ? kind!.text : look.ink
      g.font = `700 38px ${getComputedStyle(this.canvas).fontFamily}`
      g.textAlign = 'center'; g.textBaseline = 'middle'
      g.fillText(kind?.letter ?? 'H', 32, 34)
      const map = new CanvasTexture(el)
      map.colorSpace = SRGBColorSpace
      art = new SpriteMaterial({ map, sizeAttenuation: false, depthTest: false })
      this.labelArt.set(key, art)
    }
    return art
  }
  private drawLabels() {
    const { world, only, picked } = this.look!
    this.labels.clear()
    for (const s of world.sites) {
      if (only && s.output !== only && s.id !== picked) continue
      const kind = kinds.find((k) => k.key === s.output)
      const label = new Sprite(this.art(kind, s.building ? 'plan' : s.workers ? 'busy' : 'idle', s.id === picked))
      label.position.copy(this.spot(s.cell)).setY(0.75)
      label.renderOrder = s.id === picked ? 3 : 2
      label.userData = { big: s.id === picked }
      this.labels.add(label)
    }
    this.sizeLabels()
  }
  private sizeLabels() {
    const scale = (2 * Math.tan(MathUtils.degToRad(this.camera.fov / 2))) / this.height
    for (const l of this.labels.children) l.scale.setScalar(scale * labelSize * (l.userData.big ? 1.5 : 1))
  }

  // Cars take the trips to work that people really make, home to workplace and back.
  private drawCars() {
    const { commutes, sites } = this.look!.world
    for (const m of this.carGroup.children) (m as InstancedMesh).dispose()
    this.carGroup.clear()
    this.cars = []
    const cellOf = new Map(sites.map((s) => [s.id, s.cell])), all = commutes.reduce((n, c) => n + c[2], 0)
    const step = Math.max(1, all / maxCars), trips: { name: string; path: Vector3[]; seed: number }[] = []
    let passed = 0, next = step / 2
    for (const [home, site, workers] of commutes) {
      passed += workers
      while (next <= passed) {
        next += step
        const to = cellOf.get(site), path = to === undefined ? null : this.roads!.route(home, to), seed = home * 7919 + site * 31 + trips.length
        if (path && path.length > 1) trips.push({ name: one(carNames, seed), path: path.map((c) => this.corner(c)), seed })
      }
    }
    for (const name of carNames) {
      const mine = trips.filter((t) => t.name === name)
      if (!mine.length) continue
      const mesh = instances(this.models[name]!, mine.length)
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      this.carGroup.add(mesh)
      mine.forEach((t, index) => this.cars.push({ mesh, index, path: t.path, length: t.path.length - 1, start: pick(t.seed, 9) }))
    }
    this.moveCars()
  }
  private moveCars() {
    const at = new Matrix4(), turn = new Quaternion(), place = new Vector3(), scale = new Vector3(), way = new Vector3()
    for (const car of this.cars) {
      // Drives there, waits, drives back, waits.
      const wait = 2, round = 2 * (car.length + wait)
      const t = (this.clock * 0.9 + car.start * round) % round, back = t > round / 2, s = Math.min(back ? t - round / 2 : t, car.length)
      const far = back ? car.length - s : s, k = Math.min(Math.floor(far), car.length - 1)
      way.subVectors(car.path[k + 1]!, car.path[k]!).multiplyScalar(back ? -1 : 1)
      place.lerpVectors(car.path[k]!, car.path[k + 1]!, far - k)
      place.x -= way.z * 0.035; place.z += way.x * 0.035; place.y = 0.014  // drives on the right
      const size = 0.12 / this.models.sedan!.size.z
      car.mesh.setMatrixAt(car.index, at.compose(place, turn.setFromAxisAngle(up, Math.atan2(way.x, way.z)), scale.setScalar(size)))
      car.mesh.instanceMatrix.needsUpdate = true
    }
  }
  private moveSmoke() {
    if (!this.smoke) return
    const at = new Matrix4()
    this.chimneys.forEach((c, i) => {
      for (let k = 0; k < 5; k++) {
        const t = (this.clock * 0.25 + k / 5 + pick(i, 3)) % 1, size = (0.02 + 0.07 * t) * Math.min(1, 6 * (1 - t))
        this.smoke!.setMatrixAt(i * 5 + k, at.makeScale(size, size, size).setPosition(c.x + 0.25 * t * t, c.y + 0.5 * t, c.z))
      }
    })
    this.smoke.instanceMatrix.needsUpdate = true
  }

  resize(width: number, height: number) {
    if (!width || !height) return
    this.width = width; this.height = height
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.sizeLabels()
    this.draw()
  }
  // Shows every place that is in use.
  reset(b = this.bounds) {
    const centre = new Vector3((b.left + b.right) / 2, 0, (b.top + b.bottom) / 2), from = new Vector3(0, 1, 0.95).normalize()
    const corners = [b.left, b.right].flatMap((x) => [b.top, b.bottom].map((z) => new Vector3(x, 0, z)))
    this.controls.target.copy(centre)
    for (let far = 4; far < 2000; far *= 1.04) {
      this.camera.position.copy(centre).addScaledVector(from, far)
      this.camera.lookAt(centre)
      this.camera.updateMatrixWorld()
      if (corners.every((c) => { const p = c.clone().project(this.camera); return Math.abs(p.x) < 0.96 && Math.abs(p.y) < 0.92 && p.z < 1 })) break
    }
    this.controls.update()
    this.draw()
  }
  zoom(factor: number) {
    const arm = this.camera.position.clone().sub(this.controls.target)
    this.camera.position.copy(this.controls.target).addScaledVector(arm, MathUtils.clamp(arm.length() * factor, this.controls.minDistance, this.controls.maxDistance) / arm.length())
    this.controls.update()
    this.draw()
  }
  turn(angle: number) {
    this.camera.position.sub(this.controls.target).applyAxisAngle(up, angle).add(this.controls.target)
    this.controls.update()
    this.draw()
  }

  // Where a cell is in the view, in pixels.
  project(cell: number, height = 0.75): Spot {
    this.camera.updateMatrixWorld()
    const p = this.spot(cell).setY(height).project(this.camera)
    return { cell, x: ((p.x + 1) / 2) * this.width, y: ((1 - p.y) / 2) * this.height }
  }
  // What is under the pointer: a label first, then the ground.
  hit(x: number, y: number): { site?: number; cell?: number } {
    const { world, only } = this.look!
    let best: Site | undefined, near = labelSize * 0.75
    for (const s of world.sites) {
      if (only && s.output !== only) continue
      const p = this.project(s.cell), far = Math.max(Math.abs(p.x - x), Math.abs(p.y - y))
      if (far < near) { near = far; best = s }
    }
    if (best) return { site: best.id, cell: best.cell }
    const ray = new Raycaster()
    ray.setFromCamera(new Vector2((x / this.width) * 2 - 1, 1 - (y / this.height) * 2), this.camera)
    const p = ray.ray.intersectPlane(new Plane(up, 0), new Vector3())
    if (!p) return {}
    const cx = Math.floor(p.x + this.map.width / 2), cy = Math.floor(p.z + this.map.height / 2)
    if (cx < 0 || cy < 0 || cx >= this.map.width || cy >= this.map.height) return {}
    const cell = cy * this.map.width + cx, own = world.sites.find((s) => s.cell === cell && (!only || s.output === only))
    return { site: own?.id, cell }
  }

  draw() {
    if (this.frame) return
    this.frame = requestAnimationFrame((now) => {
      this.frame = 0
      if (!this.seen || !this.look) { this.last = 0; return }
      const moves = this.look.moving && !this.still.matches && (this.cars.length > 0 || this.chimneys.length > 0)
      if (moves) this.clock += this.last ? Math.min(0.1, (now - this.last) / 1000) : 0
      this.last = moves ? now : 0
      this.moveCars()
      this.moveSmoke()
      this.renderer.render(this.scene, this.camera)
      if (moves) this.draw()
    })
  }

  // For the checks: what is on the screen now.
  get facts() {
    return { cars: this.cars.length, labels: this.labels.children.length, triangles: this.renderer.info.render.triangles, calls: this.renderer.info.render.calls }
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.watch.disconnect()
    this.controls.dispose()
    this.nature.clear(); this.roadLayer.clear(); this.town.clear()
    for (const m of [this.landMesh, this.plateMesh, this.smoke, ...(this.carGroup.children as InstancedMesh[])]) m?.dispose()
    for (const part of [this.puff, this.land, this.plates]) { part.geometry.dispose(); part.material.dispose() }
    for (const art of this.labelArt.values()) { art.map?.dispose(); art.dispose() }
    // Frees the copies on this graphics context. Another open city loads its own again.
    for (const m of Object.values(this.models)) { m.geometry.dispose(); (m.material as MeshLambertMaterial).map?.dispose(); m.material.dispose() }
    this.renderer.dispose()
  }
}

const stage = (s: Site) => Math.min(2, Math.floor(s.progress * 3))
