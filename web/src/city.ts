// The 3D view of one world. It only draws the state that the server sends:
// it has no effect on the simulation. What each part means: docs/architecture.md.
import {
  BoxGeometry, BufferGeometry, CanvasTexture, CircleGeometry, Color, DirectionalLight, DynamicDrawUsage, Fog, Group, HemisphereLight, InstancedMesh, MathUtils, Matrix4, MeshBasicMaterial, MeshLambertMaterial,
  AdditiveBlending, MOUSE, PCFShadowMap, PerspectiveCamera, Plane, PlaneGeometry, Raycaster, Scene, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, TOUCH, Vector2, Vector3, WebGLRenderer,
} from 'three'
import { MapControls } from 'three/examples/jsm/controls/MapControls.js'
import { kinds, type Site, type WorldMap, type WorldState } from './api'
import { instances, Layer, up, white } from './layer'
import { Lens, natural, sunWay, time } from './light'
import { type Art, type Models, roofs } from './models'
import { buildRoads, type Roads } from './roads'
import { type Card, Cards } from './sprites'
import { pick, reach, Terrain } from './terrain'

export interface Look { world: WorldState; only: string | null; picked: number | null; moving: boolean; dark: boolean; ink: string; panel: string; colors: Record<string, string> }
export interface Spot { cell: number; x: number; y: number }

const maxWalkers = 160, homesPerCell = 25, labelSize = 18
const houseNames = 'acefghikmoqs'.split('').map((c) => `building-type-${c}`)
const factories = ['building-a', 'building-b', 'building-e', 'building-f', 'building-t', 'building-o']
const crops = ['crops_wheatStageB', 'crops_wheatStageA'], looks = 16
const empty = new Color('#77777c'), worn = new Color('#8a6f55'), faded = new Color('#b9b9b9')
const soil = new Color('#8c9cae'), wheat = new Color('#fff0a0')  // make the orange of the kit natural

const farthest = 16, labelHeight = 0.5  // how far the camera goes: farther out the flat map shows more

const one = <T,>(list: T[], seed: number, salt = 0) => list[Math.floor(pick(seed, salt) * list.length)]!

interface Walker { path: Vector3[]; length: number; start: number; look: number; side: number }

export class City {
  private renderer: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera(26, 1, 0.08, 90)
  private controls: MapControls
  private sky = new HemisphereLight('#a3b4f5', '#5f7a62', 1.6)
  private sun = new DirectionalLight('#ffe9c2', 3.1)
  private town: Layer; private plants: Layer
  private models: Models
  private terrain: Terrain
  private lens: Lens; private effects = true
  private haze = new Vector3()
  private overlay = new Scene()
  private labels = new Group()
  private labelArt = new Map<string, SpriteMaterial>()
  private walkers: Walker[] = []; private crowd: Cards
  private feet = new InstancedMesh(new CircleGeometry(0.018, 10).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#10202a', transparent: true, opacity: 0.32, depthWrite: false }), maxWalkers)
  private bridges: InstancedMesh | undefined; private planks: { geometry: BufferGeometry; material: MeshLambertMaterial }
  private shine = new InstancedMesh(new SphereGeometry(0.009, 8, 6), new MeshBasicMaterial({ color: '#fff0c0' }), 300)
  private dust = new InstancedMesh(new PlaneGeometry(1, 1), glowMaterial(), 140)
  private smoke: InstancedMesh | undefined; private chimneys: Vector3[] = []
  private puff = { geometry: new SphereGeometry(1, 8, 6), material: new MeshLambertMaterial({ color: '#e4e4e4', transparent: true, opacity: 0.55, depthWrite: false }) }
  private plates = { geometry: new BoxGeometry(0.8, 0.012, 0.8), material: natural(new MeshLambertMaterial(), 'plain') }
  private plateMesh: InstancedMesh | undefined
  private roads: Roads | undefined
  private keys = { places: '', town: '', labels: '', walkers: '' }
  private look: Look | undefined
  private seen = false; private frame = 0; private last = 0; private clock = 0
  private bounds = { left: 0, right: 0, top: 0, bottom: 0 }
  private width = 1; private height = 1
  private watch: IntersectionObserver
  private still = matchMedia('(prefers-reduced-motion: reduce)')

  constructor(private canvas: HTMLCanvasElement, private map: WorldMap, private art: Art, private leave: () => void, private start: Vector2 | null) {
    this.models = art.models
    this.renderer = new WebGLRenderer({ canvas, antialias: true })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.info.autoReset = false
    this.renderer.autoClear = false
    this.town = new Layer(art.models)
    this.plants = new Layer(art.models)
    this.terrain = new Terrain(map, art.color, art.shape)
    this.lens = new Lens(this.terrain)
    this.crowd = new Cards(art.people, maxWalkers)
    this.planks = { geometry: new BoxGeometry(1.06, 0.018, 0.14), material: plankMaterial(art) }
    this.feet.count = 0
    this.feet.frustumCulled = this.dust.frustumCulled = this.shine.frustumCulled = false
    this.shine.count = 0
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(4096, 4096)
    this.sun.shadow.radius = 2
    this.sun.shadow.normalBias = 0.006
    this.sun.shadow.bias = -0.0004
    this.scene.add(this.sky, this.sun, this.sun.target, this.terrain.group, this.town.group, this.plants.group, this.crowd.mesh, this.feet, this.dust, this.shine)
    this.overlay.add(this.labels)

    const c = this.controls = new MapControls(this.camera, canvas)
    c.enableDamping = false
    c.maxPolarAngle = 1.15
    c.minDistance = 1.2
    c.maxDistance = farthest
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
    canvas.addEventListener('wheel', this.wheel, { capture: true, passive: false })
    City.open++
  }

  // Scrolling out past the farthest view leads back to the flat map.
  private wheel = (e: WheelEvent) => {
    if (!this.controls.enableZoom || e.deltaY <= 0 || this.focus < farthest * 0.98) return
    e.preventDefault(); e.stopImmediatePropagation()
    this.leave()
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
      this.drawBridges()
      this.bounds = this.around(places)
    }
    const newTown = changed('town', [world.houses, world.camps, look.only, world.sites.map((s) => [s.id, s.cell, s.output, s.building, s.workers, s.capacity, stage(s), Math.round(s.condition * 10)])])
    if (newTown && !newPlaces) this.drawTown()
    if (changed('labels', [world.sites.map((s) => [s.id, s.cell, s.output, s.building, s.workers > 0]), look.only, look.picked, look.dark])) this.drawLabels()
    if (newPlaces || changed('walkers', world.commutes)) this.drawWalkers()
    this.sky.intensity = look.dark ? 0.95 : 1.55
    this.sun.intensity = look.dark ? 1.7 : 3.3
    this.sun.color.set(look.dark ? '#ffb98f' : '#ffe3b0')
    if (look.dark) this.haze.set(0.12, 0.13, 0.30)
    else this.haze.set(0.56, 0.70, 0.80)
    if (newPlaces || newTown) this.renderer.shadowMap.needsUpdate = true
    // Starts at the largest group of homes that touch, with the places around it.
    if (first) this.open(homes)
    this.draw()
  }

  private open(homes: number[]) {
    if (!this.start) { this.reset(this.around(this.largestTown(homes), 0.6)); return }
    const { x, y } = this.start
    this.reset({ left: x - 3, right: x + 3, top: y - 2, bottom: y + 2 })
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

  // Lamps where roads meet in the towns.
  private drawLamps() {
    const lit = new Set<number>(), { width } = this.map, at = new Matrix4(), size = this.models['light-curved']!
    this.lamps = []
    for (const cell of new Set(this.look!.world.houses.map((h) => h[1]))) {
      const corner = cell + Math.floor(cell / width), p = this.spot(cell)
      if (!this.roads!.mask[corner] || lit.has(corner) || pick(cell, 74) > 0.75 || !this.near(p)) continue
      lit.add(corner)
      this.town.stand('light-curved', p.x - 0.41, p.z - 0.41, 1, -Math.PI * 0.75)
      this.lamps.push(new Vector3(p.x - 0.435, size.size.y * size.scale * 0.97, p.z - 0.435))
    }
    this.shine.count = Math.min(this.lamps.length, 300)
    this.lamps.slice(0, 300).forEach((l, i) => this.shine.setMatrixAt(i, at.makeTranslation(l)))
    this.shine.instanceMatrix.needsUpdate = true
  }
  private lamps: Vector3[] = []
  // Planks where a road crosses open water.
  private drawBridges() {
    const across = this.map.width + 1, { cells, width, height } = this.map, list: Matrix4[] = []
    const wet = (x: number, y: number) => x < 0 || y < 0 || x >= width || y >= height || cells[y * width + x]! % 4 === 0
    this.roads!.mask.forEach((mask, c) => {
      const x = c % across, y = Math.floor(c / across), p = this.corner(c)
      if (mask & 1 && wet(x, y) && wet(x, y - 1)) list.push(new Matrix4().makeTranslation(p.x + 0.5, 0, p.z))
      if (mask & 8 && wet(x, y) && wet(x - 1, y)) list.push(new Matrix4().makeRotationY(Math.PI / 2).setPosition(p.x, 0, p.z + 0.5))
    })
    if (this.bridges) { this.scene.remove(this.bridges); this.bridges.dispose() }
    this.bridges = instances(this.planks, Math.max(1, list.length))
    this.bridges.count = list.length
    this.bridges.castShadow = this.bridges.receiveShadow = true
    list.forEach((m, i) => this.bridges!.setMatrixAt(i, m))
    this.scene.add(this.bridges)
  }
  private near(p: Vector3) { return Math.max(Math.abs(p.x - this.window.x), Math.abs(p.z - this.window.y)) < reach - 1 }
  // Only the land around the middle of the view exists. It moves in steps of 4 cells.
  private aimLand() {
    const t = this.controls.target, x = Math.round(t.x / 4) * 4, z = Math.round(t.z / 4) * 4, key = `${x}/${z}/${this.dense}/${this.keys.places}`
    if (key === this.landKey) return
    this.landKey = key
    this.window.set(x, z)
    this.terrain.show(x, z, this.plants, this.dense)
    this.plants.build()
    this.drawTown()
    this.renderer.shadowMap.needsUpdate = true
  }
  private dense = 1  // the share of the plants that is drawn
  private landKey = ''
  private window = new Vector2()

  private drawTown() {
    const { world, only } = this.look!, town = this.town
    this.drawLamps()
    // Homes, tents and new homes share the space of a cell. `fit` makes them smaller only in a full cell.
    const cells = new Map<number, ((x: number, z: number, fit: number) => void)[]>()
    const put = (cell: number, draw: (x: number, z: number, fit: number) => void) => {
      if (!this.near(this.spot(cell))) return
      if (!cells.has(cell)) cells.set(cell, [])
      cells.get(cell)!.push(draw)
    }
    for (const [id, cell, residents] of world.houses)
      put(cell, (x, z, fit) => town.stand(`${one(houseNames, id)}~${residents ? Math.floor(pick(id, 5) * roofs) : roofs}`, x, z, fit, 0, only ? faded : white))
    for (const [cell, people] of world.camps)
      for (let k = 0; k < people; k++) put(cell, (x, z, fit) => town.stand('tent', x, z, fit, pick(cell, k) * 6, only ? faded : white))
    for (const s of world.sites) if (s.output === 'housing')
      put(s.cell, (x, z, fit) => town.stand(`building_stage_${'ABC'[stage(s)]}`, x, z, fit, 0, only ? faded : white))
    for (const [cell, draws] of cells) {
      const n = Math.min(draws.length, homesPerCell), side = Math.max(1, Math.ceil(Math.sqrt(n))), room = Math.min(0.30, 0.86 / side), fit = Math.min(1, room / 0.245), p = this.spot(cell)
      draws.slice(0, n).forEach((draw, i) => {
        const row = Math.floor(i / side), inRow = Math.min(side, n - row * side)
        draw(p.x + ((i % side) - (inRow - 1) / 2) * room, p.z + (row - (Math.ceil(n / side) - 1) / 2) * room, fit)
      })
    }

    // Workplaces.
    const works = world.sites.filter((s) => s.output !== 'housing' && this.near(this.spot(s.cell)))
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
      this.plateMesh!.setColorAt(i, away ? faded : busy && !s.building ? new Color(this.look!.colors[kind.color]).lerp(white, 0.22) : new Color('#a7a49c'))
      const tone = away ? faded : busy ? white.clone().lerp(worn, (1 - s.condition) * 0.7) : empty
      const add = (name: string, x: number, z: number, size = 1, turn = 0) => town.stand(name, p.x + x, p.z + z, size, turn, name === 'crops_dirtRow' ? tone.clone().multiply(soil) : name.startsWith('crops') ? tone.clone().multiply(wheat) : tone, 0.011)
      if (s.building) {
        add(`building_stage_${'ABC'[stage(s)]}`, -0.05, 0, 1.7)
        if (busy) add('building_scaffolding', 0.24, -0.14, 0.6)
        add('construction-barrier', -0.12, 0.32)
        add('construction-cone', 0.2, 0.3)
      } else if (s.output === 'food') {
        add('building-i', -0.2, -0.2)
        // One field per share of the jobs that is filled. The other fields are bare soil.
        const fields = [[0.13, -0.27], [0.13, -0.09], [0.13, 0.09], [0.13, 0.27], [-0.22, 0.09], [-0.22, 0.27]], used = Math.ceil((fields.length * s.workers) / Math.max(1, s.capacity))
        fields.forEach(([x, z], k) => {
          const long = k < 4 ? 3 : 2
          for (let j = 0; j < long; j++) {
            const fx = x! + (j - (long - 1) / 2) * 0.15
            add('crops_dirtRow', fx, z!, 1.1)
            if (k < used) { add(one(crops, s.id), fx - 0.035, z!, 1.25); add(one(crops, s.id), fx + 0.035, z!, 1.25) }
          }
        })
      } else if (s.output === 'water') {
        add('water-tower', -0.18, -0.14)
        add('detail-tank-large', 0.14, 0.12)
      } else if (s.output === 'energy') {
        add('building-l', 0.1, 0.12)
        add('chimney-large', -0.24, -0.2)
        add('chimney-large', 0.04, -0.24)
        if (busy && !away) this.chimneys.push(this.top('chimney-large', p.x - 0.24, p.z - 0.2), this.top('chimney-large', p.x + 0.04, p.z - 0.24))
      } else if (s.output === 'materials') {
        add('building_mine_blue', 0, -0.06, 1.25)
        add('stone_largeA', -0.28, 0.26, 1, 1); add('stone_largeC', 0.28, 0.28, 0.9, 2)
      } else {
        add(one(factories, s.id), -0.05, -0.08)
        add('chimney-medium', 0.27, -0.22)
        add(one(['shipping-container-a', 'shipping-container-b', 'shipping-container-c'], s.id, 1), -0.16, 0.26, 1, Math.PI / 2)
        if (busy && !away) this.chimneys.push(this.top('chimney-medium', p.x + 0.27, p.z - 0.22))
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
  private top(name: string, x: number, z: number) {
    const { size, scale } = this.models[name]!
    return new Vector3(x, size.y * scale, z)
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
      label.position.copy(this.spot(s.cell)).setY(labelHeight)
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
          this.walkers.push({ path: path.map((c) => this.corner(c)), length: path.length - 1, start: pick(seed, 9), look: Math.floor(pick(seed, 10) * looks), side: 0.012 + 0.03 * pick(seed, 11) })
      }
    }
    this.moveWalkers()
  }
  private moveWalkers() {
    const at = new Matrix4(), place = new Vector3(), way = new Vector3(), cards: Card[] = [], pace = 0.28, e = this.camera.matrixWorld.elements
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
      cards.push({ x: place.x, y: 0.004, z: place.z, width: 0.052, height: 0.065, box: [w.look * 64 + frame * 16, row * 20, 16, 20] })
      this.feet.setMatrixAt(i, at.makeTranslation(place.x, 0.008, place.z))
    })
    this.feet.count = cards.length
    this.feet.instanceMatrix.needsUpdate = true
    this.crowd.fill(cards)
  }
  // Lights that float in the air around the middle of the view.
  private moveDust() {
    const t = this.controls.target, far = this.focus, wide = far * 0.9, at = new Matrix4(), size = far * (this.look!.dark ? 0.0060 : 0.0042), now = time.value
    for (let i = 0; i < this.dust.count; i++) {
      const r = (k: number) => pick(i, 200 + k), wrap = (v: number, m: number) => (((v % m) + m) % m) - m / 2
      const x = t.x + wrap(r(1) * wide + now * (0.02 + 0.03 * r(2)) + 0.1 * Math.sin(now * 0.5 + i) - t.x, wide), z = t.z + wrap(r(3) * wide + 0.12 * Math.sin(now * 0.37 + 2 * i) - t.z, wide)
      const glow = size * (0.35 + 0.65 * Math.max(0, Math.sin(now * (0.5 + r(4)) + i * 2.4)))
      this.dust.setMatrixAt(i, at.compose(new Vector3(x, this.terrain.heightAt(x, z) + 0.06 + 0.4 * r(5) + 0.04 * Math.sin(now * 0.7 + i), z), this.camera.quaternion, new Vector3(glow, glow, glow)))
    }
    this.dust.instanceMatrix.needsUpdate = true
  }
  private get focus() { return this.camera.position.distanceTo(this.controls.target) }
  // The shadow map covers what the camera sees, in steps, so that it is sharp near by.
  private aimSun() {
    const wideness = 1.5 * 1.5 ** Math.ceil(Math.log(Math.max(1, (this.focus * 0.75) / 1.5)) / Math.log(1.5)), grid = wideness / 4
    const x = Math.round(this.controls.target.x / grid) * grid, z = Math.round(this.controls.target.z / grid) * grid, key = `${wideness}/${x}/${z}`
    if (key === this.sunKey) return
    this.sunKey = key
    const c = this.sun.shadow.camera, wide = wideness * 1.35, away = wide * 2 + 4
    Object.assign(c, { left: -wide, right: wide, top: wide, bottom: -wide, near: 0.1, far: away * 2 })
    c.updateProjectionMatrix()
    this.sun.target.position.set(x, 0, z)
    this.sun.position.copy(this.sun.target.position).addScaledVector(sunWay, away)
    this.renderer.shadowMap.needsUpdate = true
  }
  private sunKey = ''
  setEffects(on: boolean) {
    this.effects = on
    this.scene.fog = on ? null : new Fog(0, 1, 2)
    this.sizeUp()
    this.draw()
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
  // A slow computer gets fewer pixels and plants, step by step.
  private judge(took: number) {
    if (!this.effects || took > 3000) return
    this.slow = this.slow * 0.95 + took * 0.05
    if (this.slow < 40 || this.quality <= 0.5) return
    this.quality = Math.max(0.5, this.quality - 0.25)
    this.lens.samples = this.quality > 0.7 ? 4 : 0
    this.dense = Math.min(this.dense, this.quality)
    this.slow = 0
    this.sizeUp()
  }

  // Shows a part of the land, as far as the camera may go.
  reset(b = this.bounds) {
    const centre = new Vector3((b.left + b.right) / 2, 0, (b.top + b.bottom) / 2), from = new Vector3(0, 1, 1.05).normalize()
    const corners = [b.left, b.right].flatMap((x) => [b.top, b.bottom].map((z) => new Vector3(x, 0, z)))
    this.controls.target.copy(centre)
    for (let far = 2; far < farthest; far *= 1.04) {
      this.camera.position.copy(centre).addScaledVector(from, far)
      this.camera.lookAt(centre)
      this.camera.updateMatrixWorld()
      if (corners.every((c) => { const p = c.clone().project(this.camera); return Math.abs(p.x) < 0.96 && Math.abs(p.y) < 0.92 && p.z < 1 })) break
    }
    this.controls.update()
    this.draw()
  }
  zoom(factor: number) {
    if (factor > 1 && this.focus > farthest * 0.98) { this.leave(); return }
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
  project(cell: number, height = labelHeight): Spot {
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
    this.aimLand()
    this.aimSun()
    this.crowd.face(this.camera)
    this.moveWalkers()
    this.moveSmoke()
    this.moveDust()
    const r = this.renderer
    r.info.reset()
    r.setClearColor(new Color().setRGB(this.haze.x, this.haze.y, this.haze.z))
    if (this.effects) {
      r.autoClear = true
      this.lens.render(r, this.scene, this.camera, this.sun, this.controls.target, this.haze, this.look!.dark ? 1 : 0)
      r.autoClear = false
    } else {
      const fog = this.scene.fog as Fog
      fog.color.setRGB(this.haze.x, this.haze.y, this.haze.z)
      fog.near = this.focus + 5; fog.far = this.focus + 17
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
    this.canvas.removeEventListener('wheel', this.wheel, { capture: true })
    this.controls.dispose()
    City.open--
    this.town.clear(); this.terrain.dispose(); this.lens.dispose(); this.crowd.dispose(); this.plants.clear()
    for (const m of [this.plateMesh, this.smoke, this.bridges, this.feet, this.dust, this.shine]) m?.dispose()
    for (const m of [this.feet, this.dust, this.shine]) { m.geometry.dispose(); (m.material as MeshBasicMaterial).dispose() }
    for (const part of [this.puff, this.plates, this.planks]) { part.geometry.dispose(); part.material.dispose() }
    for (const art of this.labelArt.values()) { art.map?.dispose(); art.dispose() }
    // Frees the copies on this graphics context. Another open city loads its own again.
    for (const m of Object.values(this.models)) { m.geometry.dispose(); (m.material as MeshLambertMaterial).map?.dispose(); m.material.dispose() }
    for (const t of [this.art.color, this.art.shape, this.art.people]) t.dispose()
    this.renderer.dispose()
  }
}

const stage = (s: Site) => Math.min(2, Math.floor(s.progress * 3))

// A soft round light.
function glowMaterial() {
  const m = new MeshBasicMaterial({ color: '#ffe08a', transparent: true, blending: AdditiveBlending, depthWrite: false })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = uv * 2.0 - 1.0;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vAt;')
      .replace('#include <opaque_fragment>', `float out_ = length(vAt);
        diffuseColor.a = 0.35 * pow(max(0.0, 1.0 - out_), 2.5) + smoothstep(0.24, 0.10, out_);
        outgoingLight *= 1.6;
        #include <opaque_fragment>`)
  }
  return m
}
function plankMaterial(art: Art) {
  return natural(new MeshLambertMaterial(), 'planks', (shader) => {
    shader.uniforms.tColor = { value: art.color }
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform highp sampler2DArray tColor;\nvoid main() {')
      .replace('#include <map_fragment>', 'diffuseColor.rgb = texture(tColor, vec3(vPlace.xz * 2.6, 6.0)).rgb;')
  })
}
