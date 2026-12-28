// The 3D view of one world. It only draws the state that the server sends:
// it has no effect on the simulation. What each part means: docs/architecture.md.
import {
  BoxGeometry, CanvasTexture, CircleGeometry, Color, DirectionalLight, DoubleSide, DynamicDrawUsage, Group, HemisphereLight, InstancedMesh, MathUtils, Matrix4, MeshBasicMaterial, MeshLambertMaterial,
  AdditiveBlending, MOUSE, PCFShadowMap, PerspectiveCamera, Plane, PlaneGeometry, Quaternion, Raycaster, Scene, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, TOUCH, Vector2, Vector3, WebGLRenderer,
} from 'three'
import { MapControls } from 'three/examples/jsm/controls/MapControls.js'
import { kinds, type Site, type WorldMap, type WorldState } from './api'
import { Lens, natural, sunWay, time } from './light'
import { type Art, type Model, type Models, roofs } from './models'
import { buildRoads, type Roads } from './roads'
import { type Card, Cards, plants } from './sprites'
import { pick, Terrain } from './terrain'

export interface Look { world: WorldState; only: string | null; picked: number | null; moving: boolean; dark: boolean; ink: string; panel: string; colors: Record<string, string> }
export interface Spot { cell: number; x: number; y: number }

const maxWalkers = 160, homesPerCell = 25, labelSize = 18
const houseNames = 'abcdefghikmoqs'.split('').map((c) => `building-type-${c}`)
const factories = ['building-a', 'building-b', 'building-e', 'building-f', 'building-t', 'building-o']
const crops = ['crops_wheatStageB', 'crops_cornStageD', 'crops_wheatStageA'], looks = 16
const white = new Color('#ffffff'), empty = new Color('#77777c'), worn = new Color('#8a6f55'), faded = new Color('#b9b9b9')
const leaves = new Color('#ffc46b')  // makes the blue-green of the kit a natural green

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

interface Walker { path: Vector3[]; length: number; start: number; look: number; side: number }

export class City {
  private renderer: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera(26, 1, 0.1, 2000)
  private controls: MapControls
  private sky = new HemisphereLight('#a9c4f2', '#6d7a5a', 1.6)
  private sun = new DirectionalLight('#ffe9c2', 3.1)
  private town: Layer
  private models: Models
  private terrain: Terrain
  private lens: Lens; private effects = true
  private haze = new Vector3()
  private overlay = new Scene()
  private labels = new Group()
  private labelArt = new Map<string, SpriteMaterial>()
  private walkers: Walker[] = []; private crowd: Cards; private extras: Cards
  private feet = new InstancedMesh(new CircleGeometry(0.055, 12).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#10202a', transparent: true, opacity: 0.32, depthWrite: false }), maxWalkers)
  private rays: InstancedMesh | undefined
  private rayArt = { geometry: new PlaneGeometry(1, 1).translate(0, 0.5, 0), material: rayMaterial() }
  private dust = new InstancedMesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ color: '#fff3b8', transparent: true, opacity: 0.55, blending: AdditiveBlending, depthWrite: false }), 90)
  private smoke: InstancedMesh | undefined; private chimneys: Vector3[] = []
  private puff = { geometry: new SphereGeometry(1, 8, 6), material: new MeshLambertMaterial({ color: '#e4e4e4', transparent: true, opacity: 0.55, depthWrite: false }) }
  private plates = { geometry: new BoxGeometry(0.8, 0.02, 0.8), material: natural(new MeshLambertMaterial(), 'plain') }
  private plateMesh: InstancedMesh | undefined
  private roads: Roads | undefined
  private keys = { places: '', town: '', labels: '', walkers: '' }
  private look: Look | undefined
  private seen = false; private frame = 0; private last = 0; private clock = 0
  private bounds = { left: 0, right: 0, top: 0, bottom: 0 }
  private width = 1; private height = 1
  private watch: IntersectionObserver
  private still = matchMedia('(prefers-reduced-motion: reduce)')

  constructor(private canvas: HTMLCanvasElement, private map: WorldMap, private art: Art) {
    this.models = art.models
    this.renderer = new WebGLRenderer({ canvas, antialias: true })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.info.autoReset = false
    this.renderer.autoClear = false
    this.town = new Layer(art.models)
    this.terrain = new Terrain(map, art.tiles, art.plants)
    this.lens = new Lens(this.terrain.soft, this.terrain.corner, this.terrain.span)
    this.crowd = new Cards(art.people, maxWalkers, false, 0.35)
    this.extras = new Cards(art.plants, 1200, true)
    this.feet.count = 0
    this.feet.frustumCulled = this.dust.frustumCulled = false
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(4096, 4096)
    this.sun.shadow.radius = 2
    this.sun.shadow.normalBias = 0.015
    this.sun.shadow.bias = -0.0004
    this.scene.add(this.sky, this.sun, this.sun.target, this.terrain.group, this.town.group, this.extras.mesh, this.crowd.mesh, this.feet, this.dust)
    this.overlay.add(this.labels)

    const c = this.controls = new MapControls(this.camera, canvas)
    c.enableDamping = false
    c.maxPolarAngle = 1.15
    c.minDistance = 3
    c.maxDistance = Math.max(map.width, map.height) * 2.6
    c.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE }
    c.addEventListener('change', () => {
      // The camera cannot lose the land.
      const t = c.target, x = MathUtils.clamp(t.x, -map.width / 2, map.width / 2), z = MathUtils.clamp(t.z, -map.height / 2, map.height / 2)
      this.camera.position.add(new Vector3(x - t.x, -t.y, z - t.z))
      t.set(x, 0, z)
      this.touched = true
      this.draw()
    })
    this.setLarge(false)
    this.watch = new IntersectionObserver((e) => { this.seen = e.at(-1)!.isIntersecting; this.draw() })
    this.watch.observe(canvas)
    City.open++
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
      const lived = new Set(homes)
      this.terrain.build(lived, new Set(world.sites.map((s) => s.cell).filter((c) => !lived.has(c))), this.roads)
      this.drawRays()
      this.drawExtras(homes)
      this.bounds = this.around(places)
    }
    const newTown = changed('town', [world.houses, world.camps, look.only, world.sites.map((s) => [s.id, s.cell, s.output, s.building, s.workers, s.capacity, stage(s), Math.round(s.condition * 10)])])
    if (newTown) this.drawTown()
    if (changed('labels', [world.sites.map((s) => [s.id, s.cell, s.output, s.building, s.workers > 0]), look.only, look.picked, look.dark])) this.drawLabels()
    if (newPlaces || changed('walkers', world.commutes)) this.drawWalkers()
    this.sky.intensity = look.dark ? 1.25 : 1.6
    this.sun.intensity = look.dark ? 2.3 : 3.1
    this.haze.set(0.50, 0.70, 0.80).multiplyScalar(look.dark ? 0.55 : 1)
    if (newPlaces || newTown) this.renderer.shadowMap.needsUpdate = true
    // Starts at the largest group of homes that touch, with the places around it.
    if (first) this.reset(this.around(this.largestTown(homes), 1.2))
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

  // Beams of sun in the woods, along the way of the light.
  private drawRays() {
    if (this.rays) { this.scene.remove(this.rays); this.rays.dispose() }
    const list = this.terrain.shafts
    this.rays = instances(this.rayArt, Math.max(1, list.length))
    this.rays.count = list.length
    const lean = new Quaternion().setFromUnitVectors(up, sunWay), at = new Matrix4()
    list.forEach((r, i) => this.rays!.setMatrixAt(i, at.compose(new Vector3(r.x, 0, r.z), lean, new Vector3(0.34 * r.size, 1.9 * r.size, 1))))
    this.scene.add(this.rays)
  }
  // Lamps, benches and flowers in the towns.
  private drawExtras(homes: number[]) {
    const cards: Card[] = [], lit = new Set<number>()
    const add = (name: keyof typeof plants, x: number, z: number, height: number) => { const box = plants[name]; cards.push({ x, y: 0, z, height, width: (height * box[2]) / box[3], box }) }
    for (const cell of homes) {
      const p = this.spot(cell), corner = cell + Math.floor(cell / this.map.width)
      if (pick(cell, 71) < 0.5) add('pots', p.x + (pick(cell, 72) - 0.5) * 0.5, p.z + 0.40, 0.07)
      if (pick(cell, 73) < 0.25) add('bench', p.x - 0.3, p.z - 0.38, 0.09)
      if (this.roads!.mask[corner] && !lit.has(corner) && pick(cell, 74) < 0.7) { lit.add(corner); add('lamp', p.x - 0.36, p.z - 0.36, 0.34) }
    }
    this.extras.fill(cards)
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
      put(cell, (x, z, room) => town.add(`${one(houseNames, id)}~${residents ? Math.floor(pick(id, 5) * roofs) : roofs}`, x, z, Math.min(0.40, room * 0.94), 0, only ? faded : white))
    for (const [cell, people] of world.camps)
      for (let k = 0; k < people; k++) put(cell, (x, z, room) => town.add('tent', x, z, Math.min(0.2, room * 0.7), pick(cell, k) * 6, only ? faded : white))
    for (const s of world.sites) if (s.output === 'housing')
      put(s.cell, (x, z, room) => town.add(`building_stage_${'ABC'[stage(s)]}`, x, z, Math.min(0.32, room * 0.85), 0, only ? faded : white))
    for (const [cell, draws] of cells) {
      const n = Math.min(draws.length, homesPerCell), side = Math.max(1, Math.ceil(Math.sqrt(n))), room = 0.84 / side, p = this.spot(cell)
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
  private labelFor(kind: (typeof kinds)[number] | undefined, form: 'busy' | 'idle' | 'plan', picked: boolean) {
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
      const label = new Sprite(this.labelFor(kind, s.building ? 'plan' : s.workers ? 'busy' : 'idle', s.id === picked))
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

  // People take the trips to work that people really make, home to workplace and back.
  private drawWalkers() {
    const { commutes, sites } = this.look!.world
    this.walkers = []
    const cellOf = new Map(sites.map((s) => [s.id, s.cell])), all = commutes.reduce((n, c) => n + c[2], 0)
    const step = Math.max(1, all / maxWalkers)
    let passed = 0, next = step / 2
    for (const [home, site, workers] of commutes) {
      passed += workers
      for (let k = 0; next <= passed; k++) {
        next += step
        const to = cellOf.get(site), path = to === undefined ? null : this.roads!.route(home, to), seed = home * 7919 + site * 31 + k * 104729
        if (path && path.length > 1 && this.walkers.length < maxWalkers)
          this.walkers.push({ path: path.map((c) => this.corner(c)), length: path.length - 1, start: pick(seed, 9), look: Math.floor(pick(seed, 10) * looks), side: 0.035 + 0.045 * pick(seed, 11) })
      }
    }
    this.moveWalkers()
  }
  private moveWalkers() {
    const at = new Matrix4(), place = new Vector3(), way = new Vector3(), cards: Card[] = [], pace = 0.42, e = this.camera.matrixWorld.elements
    this.walkers.forEach((w, i) => {
      // Goes there, waits, goes back, waits.
      const wait = 1.5, round = 2 * (w.length + wait), t = (this.clock * pace + w.start * round) % round, back = t > round / 2, s = Math.min(back ? t - round / 2 : t, w.length)
      const far = back ? w.length - s : s, k = Math.min(Math.floor(far), w.length - 1), stands = s >= w.length
      way.subVectors(w.path[k + 1]!, w.path[k]!).multiplyScalar(back ? -1 : 1)
      place.lerpVectors(w.path[k]!, w.path[k + 1]!, far - k)
      place.x -= way.z * w.side; place.z += way.x * w.side
      // The picture shows the side that the camera sees: front, back, left or right.
      const across = way.x * e[0]! + way.z * e[2]!, deep = way.x * e[8]! + way.z * e[10]!
      const row = Math.abs(across) > Math.abs(deep) ? (across < 0 ? 2 : 3) : deep > 0 ? 0 : 1
      const frame = stands || !this.look?.moving ? 0 : Math.floor(this.clock * 7 + w.start * 4) % 4
      cards.push({ x: place.x, y: 0.004, z: place.z, width: 0.144, height: 0.18, box: [w.look * 64 + frame * 16, row * 20, 16, 20] })
      this.feet.setMatrixAt(i, at.makeTranslation(place.x, 0.008, place.z))
    })
    this.feet.count = cards.length
    this.feet.instanceMatrix.needsUpdate = true
    this.crowd.fill(cards)
  }
  // Dust in the sun, around the middle of the view.
  private moveDust() {
    const t = this.controls.target, far = this.focus, wide = Math.min(14, far * 0.8), at = new Matrix4(), size = Math.min(0.03, far * 0.0014)
    this.dust.visible = far < 26
    for (let i = 0; i < this.dust.count; i++) {
      const r = (k: number) => pick(i, 200 + k), wrap = (v: number, m: number) => (((v % m) + m) % m) - m / 2
      const x = t.x + wrap(r(1) * wide + time.value * (0.05 + 0.06 * r(2)) - t.x, wide), z = t.z + wrap(r(3) * wide + time.value * 0.03 - t.z, wide)
      const glow = size * (0.4 + 0.6 * Math.max(0, Math.sin(time.value * (0.5 + r(4)) + i)))
      this.dust.setMatrixAt(i, at.compose(new Vector3(x, 0.15 + 0.9 * r(5) + 0.05 * Math.sin(time.value * 0.7 + i), z), this.camera.quaternion, new Vector3(glow, glow, glow)))
    }
    this.dust.instanceMatrix.needsUpdate = true
  }
  private get focus() { return this.camera.position.distanceTo(this.controls.target) }
  // The shadow map covers what the camera sees, in steps, so that it is sharp near by.
  private aimSun() {
    const all = Math.hypot(this.terrain.span.x, this.terrain.span.y) / 2
    const reach = Math.min(all, 6 * 1.5 ** Math.ceil(Math.log(Math.max(1, (this.focus * 0.75) / 6)) / Math.log(1.5))), grid = reach / 4
    const x = Math.round(this.controls.target.x / grid) * grid, z = Math.round(this.controls.target.z / grid) * grid, key = `${reach}/${x}/${z}`
    // From far away the shadow of a house is smaller than a pixel.
    for (const m of this.town.group.children) m.castShadow = reach < 45
    if (key === this.sunKey) return
    this.sunKey = key
    const c = this.sun.shadow.camera, wide = reach * 1.35
    Object.assign(c, { left: -wide, right: wide, top: wide, bottom: -wide, near: 0.1, far: wide * 4 })
    c.updateProjectionMatrix()
    this.sun.target.position.set(x, 0, z)
    this.sun.position.copy(this.sun.target.position).addScaledVector(sunWay, wide * 2)
    this.renderer.shadowMap.needsUpdate = true
  }
  private sunKey = ''
  setEffects(on: boolean) { this.effects = on; this.sizeUp(); this.draw() }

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
    this.sizeUp()
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.sizeLabels()
    this.draw()
  }
  private quality = 1; private slow = 0
  private sizeUp() {
    const ratio = Math.min(2, window.devicePixelRatio || 1) * (this.effects ? this.quality : 1)
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(this.width, this.height, false)
    this.lens.resize(this.width * ratio, this.height * ratio)
  }
  // A slow computer gets fewer pixels, step by step.
  private judge(took: number) {
    if (!this.effects || took > 3000) return
    this.slow = this.slow * 0.95 + took * 0.05
    if (this.slow < 40 || this.quality <= 0.5) return
    this.quality = Math.max(0.5, this.quality - 0.25)
    this.lens.samples = this.quality > 0.7 ? 4 : 0
    this.slow = 0
    this.sizeUp()
  }

  // Shows every place that is in use.
  reset(b = this.bounds) {
    const centre = new Vector3((b.left + b.right) / 2, 0, (b.top + b.bottom) / 2), from = new Vector3(0, 1, 0.86).normalize()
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
      const alive = !this.still.matches, took = this.last ? now - this.last : 0
      // Paused: only water, clouds and leaves move, at half the frames.
      if (alive && !this.look.moving && took && took < 30 && !this.touched) { this.draw(); return }
      this.touched = false
      if (alive && took) {
        const passed = Math.min(0.1, took / 1000)
        this.judge(took)
        time.value += passed / City.open
        if (this.look.moving) this.clock += passed
      }
      this.last = now
      this.paint()
      if (alive) this.draw()
    })
  }
  private touched = false
  private static open = 0  // views share the time of the weather
  private paint() {
    this.camera.updateMatrixWorld()
    this.aimSun()
    this.terrain.plants.face(this.camera); this.extras.face(this.camera); this.crowd.face(this.camera)
    this.moveWalkers()
    this.moveSmoke()
    this.moveDust()
    const r = this.renderer
    r.info.reset()
    r.setClearColor(new Color().setRGB(this.haze.x, this.haze.y, this.haze.z))
    if (this.effects) {
      r.autoClear = true
      this.lens.render(r, this.scene, this.camera, this.focus, this.haze, this.look!.dark ? 1 : 0)
      r.autoClear = false
    } else {
      r.setRenderTarget(null)
      r.clear()
      r.render(this.scene, this.camera)
    }
    r.render(this.overlay, this.camera)
  }

  // For the checks: what is on the screen now.
  get facts() {
    return { walkers: this.walkers.length, labels: this.labels.children.length, triangles: this.renderer.info.render.triangles, calls: this.renderer.info.render.calls, quality: this.quality, frame: Math.round(this.slow) }
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.watch.disconnect()
    this.controls.dispose()
    City.open--
    this.town.clear(); this.terrain.dispose(); this.lens.dispose(); this.crowd.dispose(); this.extras.dispose()
    for (const m of [this.plateMesh, this.smoke, this.rays, this.feet, this.dust]) m?.dispose()
    for (const m of [this.feet, this.dust]) { m.geometry.dispose(); (m.material as MeshBasicMaterial).dispose() }
    for (const part of [this.puff, this.plates, this.rayArt]) { part.geometry.dispose(); part.material.dispose() }
    for (const art of this.labelArt.values()) { art.map?.dispose(); art.dispose() }
    // Frees the copies on this graphics context. Another open city loads its own again.
    for (const m of Object.values(this.models)) { m.geometry.dispose(); (m.material as MeshLambertMaterial).map?.dispose(); m.material.dispose() }
    for (const t of [this.art.tiles, this.art.plants, this.art.people]) t.dispose()
    this.renderer.dispose()
  }
}

const stage = (s: Site) => Math.min(2, Math.floor(s.progress * 3))

function rayMaterial() {
  const m = new MeshBasicMaterial({ color: '#ffe9a8', transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide })
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vAt; varying float vSeed;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = uv; vSeed = instanceMatrix[3].x * 3.1 + instanceMatrix[3].z;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vAt; varying float vSeed; uniform float uTime;')
      .replace('#include <opaque_fragment>', `float across = abs(vAt.x - 0.5) * 2.0;
        diffuseColor.a = pow(1.0 - across, 1.5) * smoothstep(0.0, 0.12, vAt.y) * pow(1.0 - vAt.y, 1.3) * (0.20 + 0.07 * sin(uTime * 0.5 + vSeed));
        #include <opaque_fragment>`)
  }
  return m
}
