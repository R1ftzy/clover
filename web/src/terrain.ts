// The land of the 3D city: ground, cliffs, water and plants. The kind of each cell inside
// the map is real. Everything outside the map, all plants and all heights are decoration.
import {
  BufferGeometry, ClampToEdgeWrapping, type DataArrayTexture, DataTexture, Float32BufferAttribute, FloatType, Group, LinearFilter, Mesh, MeshLambertMaterial, NearestFilter,
  PlaneGeometry, RedFormat, type Texture, UnsignedByteType, Vector2,
} from 'three'
import type { WorldMap } from './api'
import { natural, sunWay } from './light'
import type { Roads } from './roads'
import { type Card, Cards, type Plant, plants } from './sprites'

export const rim = 18  // cells of scenery around the map
const step = 0.34      // height of one cliff

export const pick = (seed: number, salt: number) => {
  let h = Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}
function field(x: number, y: number, salt: number) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, at = (a: number, b: number) => pick(a * 7349 + b * 91 + 50000, salt)
  const s = fx * fx * (3 - 2 * fx), t = fy * fy * (3 - 2 * fy)
  return (at(ix, iy) * (1 - s) + at(ix + 1, iy) * s) * (1 - t) + (at(ix, iy + 1) * (1 - s) + at(ix + 1, iy + 1) * s) * t
}

const shared = /* glsl */`
uniform highp sampler2DArray tTiles;
uniform sampler2D tKind, tSoftKind, tRoads;
uniform vec2 uCorner, uSpan;
const float kPixels = 96.0;
vec4 tile(vec2 p, float layer) { return texture(tTiles, vec3(p * kPixels / 16.0, layer)); }
// The kind of ground at a place: 0 water, 1 plain, 2 forest, 3 hill, 4 homes, 5 workplace.
// Borders wander in steps of one pixel; places in use keep almost straight ones.
int kindAt(vec2 p) {
  vec2 q = (floor(p * kPixels) + 0.5) / kPixels;
  vec2 wander = (vec2(smoothNoise(q * 2.3), smoothNoise(q * 2.3 + 31.0)) - 0.5) * 0.75 + (vec2(smoothNoise(q * 9.0), smoothNoise(q * 9.0 + 17.0)) - 0.5) * 0.22;
  int own = int(texelFetch(tKind, ivec2(floor(q - uCorner)), 0).r * 255.0 + 0.5);
  // Paving has a worn edge.
  if (own >= 4) return int(texelFetch(tKind, ivec2(floor(q + wander * 0.34 - uCorner)), 0).r * 255.0 + 0.5) >= 4 ? own : 1;
  int there = int(texelFetch(tKind, ivec2(floor(q + wander - uCorner)), 0).r * 255.0 + 0.5);
  return there >= 4 ? (own == 0 ? 0 : 1) : there;
}
int rawAt(vec2 p) { return int(texelFetch(tKind, ivec2(floor(p - uCorner)), 0).r * 255.0 + 0.5); }
float roadAt(vec2 p) {
  vec2 q = (floor(p * kPixels) + 0.5) / kPixels, c = floor(q + 0.5), d = q - c;
  float half_ = 0.105 + 0.022 * (smoothNoise(q * 13.0) - 0.5) * 2.0;
  int m = int(texelFetch(tRoads, ivec2(c - uCorner), 0).r * 255.0 + 0.5);
  if (m == 0) return 0.0;
  if (length(d) < half_) return 1.0;
  if (abs(d.y) < half_ && ((d.x > 0.0 && (m & 1) != 0) || (d.x < 0.0 && (m & 4) != 0))) return 1.0;
  if (abs(d.x) < half_ && ((d.y < 0.0 && (m & 2) != 0) || (d.y > 0.0 && (m & 8) != 0))) return 1.0;
  return 0.0;
}`

export class Terrain {
  readonly group = new Group()
  readonly soft: DataTexture                       // r forest, g water; for the mist
  readonly corner: Vector2; readonly span: Vector2
  readonly kinds: Uint8Array
  shafts: { x: number; y: number; z: number; size: number }[] = []
  private w: number; private h: number
  private levels: Uint8Array
  private kindMap: DataTexture; private roadMap: DataTexture
  private ground: Mesh<PlaneGeometry, MeshLambertMaterial>; private water: Mesh<PlaneGeometry, MeshLambertMaterial>
  private cliffs: Mesh<BufferGeometry, MeshLambertMaterial[]>
  readonly plants: Cards

  constructor(private map: WorldMap, tiles: DataArrayTexture, sheet: Texture) {
    const w = this.w = map.width + 2 * rim, h = this.h = map.height + 2 * rim
    this.corner = new Vector2(-w / 2, -h / 2)
    this.span = new Vector2(w, h)
    this.kinds = new Uint8Array(w * h)
    this.levels = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const mx = x - rim, my = y - rim, out = Math.max(-mx, my < 0 ? -my : 0, mx - map.width + 1, my - map.height + 1, 0)
      if (!out) { this.kinds[y * w + x] = map.cells[my * map.width + mx]! % 4; continue }
      // Outside, the land goes on: first like the border, then woods and mountains.
      const bend = (salt: number) => Math.round((field(x / 4, y / 4, salt) - 0.5) * 5)
      const cx = Math.min(map.width - 1, Math.max(0, mx + bend(1))), cy = Math.min(map.height - 1, Math.max(0, my + bend(2)))
      const near = map.cells[cy * map.width + cx]! % 4, wild = field(x / 7, y / 7, 3) + 0.5 * field(x / 3, y / 3, 4)
      this.kinds[y * w + x] = out < 2 + 5 * field(x / 5, y / 5, 5) ? near : wild > 0.88 ? 3 : wild < 0.42 ? (wild < 0.3 ? 0 : 1) : 2
    }
    const bytes = (data: Uint8Array, bw: number, bh: number, format: typeof RedFormat) => {
      const t = new DataTexture(data, bw, bh, format, UnsignedByteType)
      t.unpackAlignment = 1
      t.magFilter = t.minFilter = NearestFilter
      return t
    }
    this.kindMap = bytes(new Uint8Array(w * h), w, h, RedFormat)
    this.roadMap = bytes(new Uint8Array((w + 1) * (h + 1)), w + 1, h + 1, RedFormat)
    // Twice as fine as the cells, with soft borders.
    const soft = new Float32Array(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let forest = 0, water = 0, all = 0
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const k = this.kinds[Math.min(h - 1, Math.max(0, y + b)) * w + Math.min(w - 1, Math.max(0, x + a))], share = a || b ? (a && b ? 0.5 : 0.8) : 3
        all += share
        if (k === 2) forest += share
        if (k === 0) water += share
      }
      soft.set([forest / all, water / all, 0, 1], (y * w + x) * 4)
    }
    this.soft = new DataTexture(soft, w, h, undefined, FloatType)
    this.soft.magFilter = this.soft.minFilter = LinearFilter
    this.soft.wrapS = this.soft.wrapT = ClampToEdgeWrapping
    this.soft.needsUpdate = true

    const uniforms = { tTiles: { value: tiles }, tKind: { value: this.kindMap }, tSoftKind: { value: this.soft }, tRoads: { value: this.roadMap }, uCorner: { value: this.corner }, uSpan: { value: this.span }, uSun: { value: sunWay } }
    const land = natural(new MeshLambertMaterial(), 'land', (s) => {
      Object.assign(s.uniforms, uniforms)
      s.fragmentShader = s.fragmentShader.replace('void main() {', `${shared}\nvoid main() {`).replace('#include <map_fragment>', /* glsl */`
        vec2 at = vPlace.xz;
        int kind = kindAt(at);
        float wet = texture2D(tSoftKind, (at - uCorner) / uSpan).g, high = step(0.05, vPlace.y);
        float patchy = smoothNoise(at * 0.9) * 0.6 + smoothNoise(at * 3.7) * 0.4, fine = smoothNoise(floor(at * kPixels) / kPixels * 7.0);
        float way = high < 0.5 ? roadAt(at) : 0.0;
        if (kind == 0 && high < 0.5 && way < 0.5) discard;
        vec3 grass = tile(at, 0.0).rgb * mix(vec3(1.9, 0.50, 0.86), vec3(3.6, 0.62, 0.80), patchy);
        vec3 deep = mix(tile(at, 0.0).rgb * vec3(0.72, 0.36, 0.62), tile(at, 1.0).rgb * vec3(0.38, 0.30, 0.75), step(0.55, fine));
        vec3 sand = tile(at, 2.0).rgb * vec3(0.92, 0.86, 0.80), dirt = tile(at, 3.0).rgb * vec3(0.98, 0.86, 0.72), rock = tile(at, 4.0).rgb * vec3(0.72, 0.68, 0.66);
        vec3 base = grass;
        float blooms = smoothNoise(at * 1.3 + 40.0);
        if (kind == 1 && blooms > 0.70 && fine > 0.35) base = tile(at, blooms > 0.80 ? 7.0 : 6.0).rgb * vec3(1.25, 0.56, 0.85);
        if (kind == 2) base = deep;
        if (kind == 3) base = high > 0.5 ? mix(grass * vec3(1.05, 0.9, 0.8), rock, step(0.56, fine * 0.55 + patchy * 0.5)) : mix(grass, dirt, step(0.50, fine * 0.5 + patchy * 0.5));
        if (kind == 4) base = tile(at, 8.0).rgb * vec3(0.80, 0.76, 0.70);
        if (high < 0.5 && kind != 4 && wet + (fine - 0.5) * 0.10 > (kind == 5 ? 0.42 : 0.27)) base = sand * mix(1.0, 0.72, smoothstep(0.36, 0.5, wet));
        // A road over water is a bridge of planks.
        if (way > 0.5) base = (rawAt(at + 0.2) == 0 || rawAt(at - 0.2) == 0 || rawAt(at + vec2(0.2, -0.2)) == 0 || rawAt(at + vec2(-0.2, 0.2)) == 0) ? tile(abs(at.x - floor(at.x + 0.5)) < 0.13 && abs(at.y - floor(at.y + 0.5)) > 0.13 ? at.yx : at, 9.0).rgb * vec3(0.78, 0.70, 0.62) : dirt * (0.92 + 0.16 * fine);
        diffuseColor.rgb = base;`)
        // Patches of sun between the leaves.
        .replace('#include <opaque_fragment>', `if (kind == 2) { vec2 q = floor(at * kPixels) / kPixels; float spot = smoothstep(0.70, 0.86, smoothNoise(q * 5.0 + 3.0) * 0.7 + smoothNoise(q * 1.1) * 0.42); outgoingLight += diffuseColor.rgb * vec3(1.5, 1.4, 0.7) * spot * 0.9 * cloudLight(vPlace); }
        #include <opaque_fragment>`)
    })
    const side = natural(new MeshLambertMaterial(), 'cliff', (s) => {
      Object.assign(s.uniforms, uniforms)
      s.fragmentShader = s.fragmentShader.replace('void main() {', `${shared}\nvoid main() {`).replace('#include <map_fragment>', /* glsl */`
        vec2 along = vec2(vPlace.x + vPlace.z, vPlace.y), q = floor(along * kPixels) / kPixels;
        float inStep = fract(vPlace.y / ${step} + 0.0001), ragged = 0.86 - 0.12 * smoothNoise(vec2(q.x * 14.0, 1.0));
        diffuseColor.rgb = tile(along, 4.0).rgb * mix(vec3(0.52, 0.45, 0.44), vec3(0.92, 0.80, 0.72), smoothstep(0.0, 0.75, inStep));
        if (inStep > ragged) diffuseColor.rgb = tile(along, 1.0).rgb * vec3(1.5, 0.46, 0.7);
        else if (inStep > ragged - 0.05) diffuseColor.rgb *= 0.45;`)
    })
    this.ground = new Mesh(new PlaneGeometry(w, h).rotateX(-Math.PI / 2), land)
    this.ground.receiveShadow = true
    const sea = natural(new MeshLambertMaterial(), 'sea', (s) => {
      Object.assign(s.uniforms, uniforms)
      s.fragmentShader = s.fragmentShader.replace('void main() {', `${shared}\nuniform vec3 uSun;\nvoid main() {`).replace('#include <map_fragment>', /* glsl */`
        vec2 at = vPlace.xz, ripple = vec2(0.0);
        float wet = texture2D(tSoftKind, (at - uCorner) / uSpan).g, turn = 0.4, pitch = 9.0, grain = length(fwidth(at));
        // Many short crossing waves; few or long ones look like sand dunes.
        for (int i = 0; i < 7; i++) {
          vec2 along = vec2(cos(turn), sin(turn)); float small = pitch * grain;
          ripple += along * cos(dot(along, at) * pitch + uTime * sqrt(pitch) * 0.55 + float(i) * 1.9 + 1.3 * sin(dot(at, along.yx) * pitch * 0.31)) / (1.0 + small * small);
          turn += 2.3999632; pitch *= 1.27;
        }
        vec3 bent = normalize(vec3(ripple.x * 0.05, 1.0, ripple.y * 0.05)), view = normalize(cameraPosition - vPlace);
        vec2 slide = at + ripple * 0.012 + vec2(uTime * 0.02, uTime * 0.008);
        vec3 deepSea = tile(slide, 5.0).rgb * vec3(0.55, 0.62, 0.85), shallow = vec3(0.10, 0.52, 0.62);
        diffuseColor.rgb = mix(shallow, deepSea, smoothstep(0.45, 0.85, wet)) * (1.0 + 0.09 * (ripple.x + ripple.y));
        float beat = 0.05 + 0.03 * sin(uTime * 0.9 + smoothNoise(at * 2.0) * 6.0);
        // Foam: the shore is close.
        bool shore = kindAt(at + vec2(beat, 0.0)) != 0 || kindAt(at - vec2(beat, 0.0)) != 0 || kindAt(at + vec2(0.0, beat)) != 0 || kindAt(at - vec2(0.0, beat)) != 0;
        if (shore) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.93, 0.95), 0.75);`)
        .replace('#include <opaque_fragment>', /* glsl */`
        float away = 1.0 - max(dot(bent, view), 0.0), mirror = 0.10 + 0.90 * away * away * away * away * away;
        outgoingLight = mix(outgoingLight, mix(vec3(0.70, 0.84, 0.95), vec3(0.30, 0.52, 0.85), smoothstep(0.55, 1.0, reflect(-view, bent).y)), mirror);
        // Glints come from the far side of the sky: the sun of the shadows stands behind the camera.
        vec3 middle = normalize(vec3(-uSun.x, uSun.y, -uSun.z) + view);
        outgoingLight += vec3(1.0, 0.95, 0.85) * pow(max(dot(normalize(vec3(ripple.x * 0.11, 1.0, ripple.y * 0.11)), middle), 0.0), 260.0) * 1.6 * cloudLight(vPlace);
        #include <opaque_fragment>`)
    })
    this.water = new Mesh(new PlaneGeometry(w, h).rotateX(-Math.PI / 2), sea)
    this.water.position.y = -0.05
    this.water.receiveShadow = true
    this.cliffs = new Mesh(new BufferGeometry(), [land, side])
    this.cliffs.castShadow = this.cliffs.receiveShadow = true
    this.cliffs.frustumCulled = false
    this.plants = new Cards(sheet, this.w * this.h * 6, true)
    this.group.add(this.water, this.ground, this.cliffs, this.plants.mesh)
  }

  heightAt(x: number, z: number) {
    return (this.levels[Math.floor(z + this.h / 2) * this.w + Math.floor(x + this.w / 2)] ?? 0) * step
  }

  // Shapes the land around the places in use.
  build(homes: Set<number>, works: Set<number>, roads: Roads) {
    const { map, w, h, kinds } = this, used = new Uint8Array(w * h), kind = this.kindMap.image.data as Uint8Array, road = this.roadMap.image.data as Uint8Array
    kind.set(kinds)
    for (const [cells, value] of [[works, 5], [homes, 4]] as const) for (const c of cells) {
      const i = (Math.floor(c / map.width) + rim) * w + (c % map.width) + rim
      used[i] = 1
      kind[i] = value
    }
    road.fill(0)
    const byRoad = new Uint8Array(w * h)
    roads.mask.forEach((mask, c) => {
      if (!mask) return
      const x = (c % (map.width + 1)) + rim, y = Math.floor(c / (map.width + 1)) + rim
      road[y * (w + 1) + x] = mask
      for (const i of [y * w + x, y * w + x - 1, (y - 1) * w + x, (y - 1) * w + x - 1]) byRoad[i] = 1
    })
    this.kindMap.needsUpdate = this.roadMap.needsUpdate = true

    // Hills rise in steps, but never under a building or beside a road.
    this.levels.fill(0)
    let ring = [...kinds.keys()].filter((i) => kinds[i] === 3 && !used[i] && !byRoad[i])
    for (let level = 1; level <= 5 && ring.length; level++) {
      for (const i of ring) this.levels[i] = level
      const has = new Set(ring)
      ring = ring.filter((i) => [1, -1, w, -w, w + 1, w - 1, -w + 1, -w - 1].every((d) => has.has(i + d)))
    }
    this.buildCliffs()
    this.plant(used, byRoad)
  }

  private buildCliffs() {
    const { w, h, levels } = this, tops: number[] = [], sides: number[] = [], up: number[] = [], out: number[] = []
    // Corners move a little, so the cliffs are not a chessboard.
    const move = (x: number, y: number, s: number) => (pick(y * (w + 1) + x, s) - 0.5) * 0.36
    const at = (x: number, y: number, height: number) => [x - w / 2 + move(x, y, 60), height, y - h / 2 + move(x, y, 61)]
    const face = (to: number[], n: number[], [a, b, c, d]: number[][], normal: number[]) => { for (const p of [a!, b!, c!, a!, c!, d!]) { to.push(...p); n.push(...normal) } }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const level = levels[y * w + x]!, height = level * step
      if (!level) continue
      face(tops, up, [at(x, y, height), at(x, y + 1, height), at(x + 1, y + 1, height), at(x + 1, y, height)], [0, 1, 0])
      for (const [dx, dy, ax, ay, bx, by] of [[0, 1, 0, 1, 1, 1], [0, -1, 1, 0, 0, 0], [1, 0, 1, 1, 1, 0], [-1, 0, 0, 0, 0, 1]] as const) {
        const nx = x + dx, ny = y + dy, low = nx < 0 || ny < 0 || nx >= w || ny >= h ? 0 : levels[ny * w + nx]!
        if (low < level) face(sides, out, [at(x + ax, y + ay, height), at(x + ax, y + ay, low * step), at(x + bx, y + by, low * step), at(x + bx, y + by, height)], [dx, 0.25, dy])
      }
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute([...tops, ...sides], 3))
    g.setAttribute('normal', new Float32BufferAttribute([...up, ...out], 3))
    g.addGroup(0, tops.length / 3, 0)
    g.addGroup(tops.length / 3, sides.length / 3, 1)
    this.cliffs.geometry.dispose()
    this.cliffs.geometry = g
  }

  private plant(used: Uint8Array, byRoad: Uint8Array) {
    const { w, h, kinds, levels } = this, cards: Card[] = [], many = w * h > 9000
    this.shafts = []
    const add = (name: Plant, i: number, x: number, z: number, height: number, sway = 0.02, tint = 1) => {
      const box = plants[name], cx = (i % w) - w / 2 + 0.5 + x, cz = Math.floor(i / w) - h / 2 + 0.5 + z
      cards.push({ x: cx, y: levels[i]! * step, z: cz, width: (height * box[2]) / box[3], height, box, sway, tint })
    }
    for (let i = 0; i < w * h; i++) {
      const kind = kinds[i], r = (salt: number) => pick(i, salt), x = i % w, y = Math.floor(i / w)
      if (used[i] || kind === 0) continue
      const wet = [1, -1, w, -w].some((d) => kinds[i + d] === 0), hides = used[i - w] || used[i - 2 * w]  // a tall tree would hide the place behind it
      const spread = byRoad[i] ? 0.52 : 0.8
      if (kind === 2) {
        const pines = field(x / 5, y / 5, 8) > 0.5, n = many ? 3 : 5
        for (let k = 0; k < n; k++) {
          const px = (((k * 2) % n) / n + 0.5 / n - 0.5) * spread + (r(20 + k) - 0.5) * 0.14, pz = ((k + 0.5) / n - 0.5) * spread + (r(30 + k) - 0.5) * 0.1, q = r(40 + k)
          if (hides && pz > -0.2) { if (q < 0.6) add(q < 0.3 ? 'bush' : 'shrub', i, px, pz, 0.16 + 0.05 * r(50 + k)); continue }
          const name: Plant = pines ? (q < 0.86 ? 'pine' : 'dark') : q < 0.52 ? 'round' : q < 0.86 ? 'dark' : 'pine'
          add(name, i, px, pz, 0.62 + 0.26 * r(50 + k), 0.018, 0.86 + 0.2 * r(60 + k))
        }
        for (let k = 0; k < (many ? 1 : 3); k++) add(k ? 'tuft' : r(70) < 0.3 ? 'berries' : 'shrub', i, (r(80 + k) - 0.5) * spread, (r(84 + k) - 0.5) * spread, 0.11, 0.012, 0.8)
        if (r(90) < 0.10) this.shafts.push({ x: x - w / 2 + 0.5, y: 0, z: y - h / 2 + 0.5, size: 0.8 + 0.6 * r(91) })
      } else if (kind === 3) {
        const q = r(9)
        if (levels[i]) {
          for (let k = 0; k < 2; k++) if (r(20 + k) < 0.55 && !hides) add('pine', i, (r(22 + k) - 0.5) * 0.6, (k - 0.5) * 0.5, 0.5 + 0.22 * r(24 + k), 0.015)
        } else if (q < 0.3 && !hides) add('pine', i, (r(22) - 0.5) * spread, -0.1, 0.6)
        if (q > 0.5) add(q > 0.75 ? 'boulder' : 'grey', i, (r(26) - 0.5) * spread, 0.25, 0.14 + 0.1 * r(27), 0)
        if (q < 0.2) add('rocks', i, (r(28) - 0.5) * spread, 0.3, 0.13, 0)
      } else {
        const q = r(9), grove = field(x / 4, y / 4, 12)
        if (wet) {
          if (q < 0.30) add('palm', i, (r(21) - 0.5) * 0.5, (r(22) - 0.5) * 0.4, 0.52 + 0.14 * r(23), 0.03)
          else if (q < 0.42) add('boulder', i, (r(21) - 0.5) * 0.6, (r(22) - 0.5) * 0.6, 0.15, 0)
        } else if (grove > 0.62 && !hides) {
          for (let k = 0; k < 2; k++) if (r(20 + k) < 0.6) add(r(24 + k) < 0.7 ? 'round' : 'dark', i, (r(26 + k) - 0.5) * spread, (k - 0.5) * 0.5, 0.62 + 0.2 * r(28 + k))
        } else if (q < 0.035 && !hides) add('willow', i, 0, 0, 0.95, 0.03)
        else if (q < 0.07) add('stump', i, 0.1, 0.1, 0.13, 0)
        else if (q < 0.17) add('bush', i, (r(21) - 0.5) * spread, (r(22) - 0.5) * spread, 0.2)
        // Tall grass grows in blocks, as on a route.
        if (!wet && field(x / 3, y / 3, 14) > 0.60 && !byRoad[i]) for (let k = 0; k < (many ? 6 : 20); k++) add('tuft', i, ((k % 5) - 2) * 0.17, (Math.floor(k / 5) - 1.5) * 0.2, 0.15, 0.014, 0.9)
      }
    }
    // Far cards first is not needed: they have hard edges and use the depth buffer.
    this.plants.fill(cards)
  }

  dispose() {
    this.plants.dispose()
    for (const m of [this.ground, this.water, this.cliffs]) m.geometry.dispose()
    for (const m of [this.ground.material, this.water.material, ...this.cliffs.material]) m.dispose()
    for (const t of [this.soft, this.kindMap, this.roadMap]) t.dispose()
  }
}
