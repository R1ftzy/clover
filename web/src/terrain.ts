// The land of the 3D city: a smooth heightmap, its ground, water and plants. The kind of each
// cell inside the map is real. Everything outside the map, all plants and all heights are decoration.
// Only the part around the camera exists; it moves along with it.
import {
  BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, type DataArrayTexture, DataTexture, DataUtils, Group, HalfFloatType, LinearFilter, Mesh, MeshStandardMaterial, NearestFilter,
  PlaneGeometry, RedFormat, RGBAFormat, type Texture, UnsignedByteType, Vector2,
} from 'three'
import type { WorldMap } from './api'
import { natural, sunWay } from './light'
import { type Layer, white } from './layer'
import type { Roads } from './roads'

export const rim = 18          // cells of scenery around the map
export const reach = 24        // cells of land around the middle of the view
const fine = 4                 // points of the heightmap in one cell
const seaLevel = -0.05
export const roadHalf = 0.055  // half the width of a road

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
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

const shared = /* glsl */`
uniform highp sampler2DArray tColor, tShape;   // colour + height; normal x and y, roughness, occlusion
uniform sampler2D tKind, tSoftKind, tRoads, tHeight;
uniform vec2 uCorner, uSpan;
uniform vec4 uPatch;                           // corner and size of the heightmap
// The kind of ground: 0 water, 1 plain, 2 forest, 3 hill, 4 homes, 5 workplace.
int rawAt(vec2 p) { return int(texelFetch(tKind, ivec2(floor(p - uCorner)), 0).r * 255.0 + 0.5); }
// The share of cells of one kind around a place, for soft borders.
float shareOf(int kind, vec2 p, float r) {
  float n = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) n += rawAt(p + vec2(x, y) * r) == kind ? 1.0 : 0.0;
  return n / 9.0;
}
float heightAt(vec2 p) { return texture2D(tHeight, (p - uPatch.xy) / uPatch.zw).r; }
// How far a place is from the middle of a road.
float roadAway(vec2 p) {
  vec2 c = floor(p + 0.5), d = p - c;
  int m = int(texelFetch(tRoads, ivec2(c - uCorner), 0).r * 255.0 + 0.5);
  float away = m == 0 ? 9.0 : length(d);
  if ((d.x > 0.0 && (m & 1) != 0) || (d.x < 0.0 && (m & 4) != 0)) away = min(away, abs(d.y));
  if ((d.y < 0.0 && (m & 2) != 0) || (d.y > 0.0 && (m & 8) != 0)) away = min(away, abs(d.x));
  return away;
}`
const scaleOf = '2.6'  // copies of a material in one cell

// Ground from several materials. Where two meet, the higher parts of each show first.
const mixGround = /* glsl */`
  vec2 at = vPlace.xz, dx = dFdx(at) * ${scaleOf}, dy = dFdy(at) * ${scaleOf};
  float big = smoothNoise(at * 0.55), mid = smoothNoise(at * 2.6 + 9.0), small = smoothNoise(at * 11.0);
  float steep = 1.0 - normalize(vLand).y, wet = texture2D(tSoftKind, (at - uCorner) / uSpan).g;
  vec2 wander = (vec2(smoothNoise(at * 2.3), smoothNoise(at * 2.3 + 31.0)) - 0.5) * 0.9 + (vec2(mid, small) - 0.5) * 0.3;
  int kind = rawAt(at), near = rawAt(at + wander);
  float forest = smoothstep(0.34, 0.62, texture2D(tSoftKind, (at - uCorner) / uSpan).r + (mid - 0.5) * 0.35);
  float w[7];
  float homes = shareOf(4, at + wander * 0.24, 0.09), lived = smoothstep(0.35, 0.95, homes + (mid - 0.5) * 0.5);
  w[1] = forest * (1.0 - lived);
  w[0] = 1.0 - w[1];
  float hilly = near == 3 && kind < 4 ? 1.0 : 0.0;
  w[4] = max(smoothstep(0.10, 0.24, steep + (mid - 0.5) * 0.10), hilly * smoothstep(0.62, 0.80, mid * 0.6 + small * 0.4) * 0.8);
  float shore = smoothstep(0.018, -0.012, vPlace.y + (mid - 0.5) * 0.03) * smoothstep(0.16, 0.34, wet + (mid - 0.5) * 0.12);
  w[2] = shore * (1.0 - lived);
  w[5] = smoothstep(0.42, 0.58, (big * 0.35 + mid * 0.45 + small * 0.2) - 0.55 * (1.0 - smoothstep(0.45, 1.0, homes)));
  float away = roadAway(at) + (small - 0.5) * 0.022;
  w[3] = smoothstep(${(roadHalf + 0.012).toFixed(3)}, ${(roadHalf - 0.014).toFixed(3)}, away);
  w[3] *= smoothstep(-0.05, -0.02, vPlace.y);
  w[6] = 0.0;
  // Later materials lie on top.
  float rest = 1.0;
  for (int i = 6; i >= 1; i--) { if (i == 1 || i == 0) continue; float take = i == 3 ? w[3] : w[i]; w[i] = take * rest; rest *= 1.0 - take; }
  w[0] *= rest; w[1] *= rest;
  vec3 colorSum = vec3(0.0); vec4 shapeSum = vec4(0.0); float sum = 0.0;
  for (int i = 0; i < 6; i++) {
    if (w[i] < 0.01) continue;
    vec2 uv = at * ${scaleOf};
    vec4 c = textureGrad(tColor, vec3(uv, float(i)), dx, dy), s = textureGrad(tShape, vec3(uv, float(i)), dx, dy);
    // A second, larger copy hides the repetition.
    c.rgb = mix(c.rgb, textureGrad(tColor, vec3(uv.yx * 0.23 + 0.37, float(i)), dx * 0.23, dy * 0.23).rgb, 0.45);
    float share = w[i] * w[i] * (0.25 + c.a);
    colorSum += c.rgb * share; shapeSum += s * share; sum += share;
  }
  vec3 ground = colorSum / sum; vec4 shape = shapeSum / sum;
  // Meadows change from fresh to dry.
  ground *= mix(vec3(1.0), mix(vec3(0.78, 1.02, 0.86), vec3(1.30, 1.12, 0.72), big), (w[0] + 0.4 * w[1]) );
  ground *= 1.0 - 0.45 * smoothstep(0.03, -0.02, vPlace.y) * wet;                   // wet sand is dark
  float rough = mix(shape.b, 0.35, smoothstep(0.02, -0.03, vPlace.y) * wet);
  diffuseColor.rgb = ground;`

export class Terrain {
  readonly group = new Group()
  readonly soft: DataTexture                       // r forest, g water; for the mist
  readonly heights: DataTexture                    // the heightmap around the camera
  readonly patch = { value: [0, 0, 1, 1] as [number, number, number, number] }
  readonly corner: Vector2; readonly span: Vector2
  private kinds: Uint8Array
  private w: number; private h: number
  private lift: Float32Array                       // rough height of each cell
  private busy: Uint8Array                         // cells that stay flat: places in use and roads
  private used: Uint8Array
  private kindMap: DataTexture; private roadMap: DataTexture
  private ground: Mesh<BufferGeometry, MeshStandardMaterial>; private water: Mesh<PlaneGeometry, MeshStandardMaterial>
  private side = 2 * reach * fine + 1

  constructor(private map: WorldMap, color: DataArrayTexture, shape: DataArrayTexture) {
    const w = this.w = map.width + 2 * rim, h = this.h = map.height + 2 * rim
    this.corner = new Vector2(-w / 2, -h / 2)
    this.span = new Vector2(w, h)
    this.kinds = new Uint8Array(w * h)
    this.lift = new Float32Array(w * h)
    this.busy = new Uint8Array(w * h)
    this.used = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const mx = x - rim, my = y - rim, out = Math.max(-mx, -my, mx - map.width + 1, my - map.height + 1, 0)
      if (!out) { this.kinds[y * w + x] = map.cells[my * map.width + mx]! % 4; continue }
      // Outside, the land goes on: first like the border, then woods and mountains.
      const bend = (salt: number) => Math.round((field(x / 4, y / 4, salt) - 0.5) * 5)
      const cx = Math.min(map.width - 1, Math.max(0, mx + bend(1))), cy = Math.min(map.height - 1, Math.max(0, my + bend(2)))
      const near = map.cells[cy * map.width + cx]! % 4, wild = field(x / 7, y / 7, 3) + 0.5 * field(x / 3, y / 3, 4)
      this.kinds[y * w + x] = out < 2 + 5 * field(x / 5, y / 5, 5) ? near : wild > 0.88 ? 3 : wild < 0.42 ? (wild < 0.3 ? 0 : 1) : 2
    }
    const bytes = (bw: number, bh: number) => {
      const t = new DataTexture(new Uint8Array(bw * bh), bw, bh, RedFormat, UnsignedByteType)
      t.unpackAlignment = 1
      t.magFilter = t.minFilter = NearestFilter
      return t
    }
    this.kindMap = bytes(w, h)
    this.roadMap = bytes(w + 1, h + 1)
    const half = (data: Uint16Array, tw: number, th: number, format: typeof RedFormat | typeof RGBAFormat) => {
      const t = new DataTexture(data, tw, th, format, HalfFloatType)
      t.magFilter = t.minFilter = LinearFilter
      t.wrapS = t.wrapT = ClampToEdgeWrapping
      t.unpackAlignment = 1
      t.needsUpdate = true
      return t
    }
    const soft = new Uint16Array(w * h * 4), number = DataUtils.toHalfFloat
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let forest = 0, water = 0, all = 0
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const k = this.kinds[Math.min(h - 1, Math.max(0, y + b)) * w + Math.min(w - 1, Math.max(0, x + a))], share = a || b ? (a && b ? 0.5 : 0.8) : 3
        all += share
        if (k === 2) forest += share
        if (k === 0) water += share
      }
      soft.set([number(forest / all), number(water / all), 0, number(1)], (y * w + x) * 4)
    }
    this.soft = half(soft, w, h, RGBAFormat)
    this.heights = half(new Uint16Array(this.side ** 2), this.side, this.side, RedFormat)

    const uniforms = {
      tColor: { value: color }, tShape: { value: shape }, tKind: { value: this.kindMap }, tSoftKind: { value: this.soft }, tRoads: { value: this.roadMap }, tHeight: { value: this.heights },
      uCorner: { value: this.corner }, uSpan: { value: this.span }, uSun: { value: sunWay }, uPatch: this.patch,
    }
    const land = natural(new MeshStandardMaterial({ metalness: 0 }), 'land', (s) => {
      Object.assign(s.uniforms, uniforms)
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLand;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLand = normal;')
      s.fragmentShader = s.fragmentShader.replace('void main() {', `varying vec3 vLand;\n${shared}\nvoid main() {`)
        .replace('#include <map_fragment>', mixGround)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough, 0.2, 1.0);')
        // The normal maps lie flat on the land.
        .replace('#include <normal_fragment_maps>', `vec2 bump = (shape.rg * 2.0 - 1.0) * 0.9;
          vec3 inWorld = normalize(normalize(vLand) + vec3(bump.x, 0.0, -bump.y));
          normal = normalize((viewMatrix * vec4(inWorld, 0.0)).xyz);`)
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= shape.a; reflectedLight.directDiffuse *= mix(1.0, shape.a, 0.5);')
    })
    this.ground = new Mesh(new BufferGeometry(), land)
    this.ground.castShadow = this.ground.receiveShadow = true
    this.ground.frustumCulled = false
    const n = this.side, index = new Uint32Array((n - 1) ** 2 * 6)
    for (let y = 0, i = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
      const a = y * n + x
      index.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], i)
      i += 6
    }
    this.ground.geometry.setIndex(new BufferAttribute(index, 1))
    this.ground.geometry.setAttribute('position', new BufferAttribute(new Float32Array(n * n * 3), 3))
    this.ground.geometry.setAttribute('normal', new BufferAttribute(new Float32Array(n * n * 3), 3))

    const sea = natural(new MeshStandardMaterial({ metalness: 0, roughness: 0.25, transparent: true }), 'sea', (s) => {
      Object.assign(s.uniforms, uniforms)
      s.fragmentShader = s.fragmentShader.replace('void main() {', `${shared}\nuniform vec3 uSun;\nvoid main() {`).replace('#include <map_fragment>', /* glsl */`
        vec2 at = vPlace.xz, ripple = vec2(0.0);
        float deep = vPlace.y - heightAt(at), turn = 0.4, pitch = 16.0, grain = length(fwidth(at));
        if (deep < 0.0) discard;
        // Many short crossing waves; few or long ones look like sand dunes.
        for (int i = 0; i < 7; i++) {
          vec2 along = vec2(cos(turn), sin(turn)); float small = pitch * grain;
          ripple += along * cos(dot(along, at) * pitch + uTime * sqrt(pitch) * 0.42 + float(i) * 1.9 + 1.3 * sin(dot(at, along.yx) * pitch * 0.31)) / (1.0 + small * small);
          turn += 2.3999632; pitch *= 1.27;
        }
        vec3 bent = normalize(vec3(ripple.x * 0.05, 1.0, ripple.y * 0.05)), view = normalize(cameraPosition - vPlace);
        diffuseColor.rgb = mix(vec3(0.10, 0.50, 0.52), vec3(0.02, 0.15, 0.34), smoothstep(0.01, 0.16, deep)) * (1.0 + 0.07 * (ripple.x + ripple.y));
        // Clear at the shore, so the sand shows through.
        diffuseColor.a = mix(0.45, 0.95, smoothstep(0.0, 0.09, deep));
        // Foam runs up and down the shore.
        float lace = smoothNoise(at * 19.0 + uTime * 0.15) * 0.5 + smoothNoise(at.yx * 43.0 - uTime * 0.12) * 0.5;
        float run = 0.005 + 0.003 * sin(uTime * 0.8 + smoothNoise(at * 1.7) * 9.0), foam = smoothstep(run + 0.005, run, deep + (lace - 0.5) * 0.008) * 0.8;
        foam += 0.45 * smoothstep(0.004, 0.0, abs(deep - run * 3.6)) * smoothstep(0.40, 0.65, lace);
        diffuseColor = mix(diffuseColor, vec4(0.88, 0.95, 0.95, 0.95), min(foam, 1.0));`)
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(bent, 0.0)).xyz);')
        .replace('#include <opaque_fragment>', /* glsl */`
        float away = 1.0 - max(dot(bent, view), 0.0), mirror = (0.06 + 0.94 * away * away * away * away * away) * (1.0 - min(foam, 1.0));
        outgoingLight = mix(outgoingLight, mix(vec3(0.62, 0.78, 0.86), vec3(0.16, 0.36, 0.62), smoothstep(0.55, 1.0, reflect(-view, bent).y)), mirror);
        // Glints come from the far side of the sky: the sun of the shadows stands behind the camera.
        vec3 middle = normalize(vec3(-uSun.x, uSun.y, -uSun.z) + view);
        float glint = pow(max(dot(normalize(vec3(ripple.x * 0.10, 1.0, ripple.y * 0.10)), middle), 0.0), 420.0);
        outgoingLight += vec3(1.0, 0.92, 0.75) * glint * 2.4 * cloudLight(vPlace);
        diffuseColor.a = min(1.0, diffuseColor.a + mirror + glint);
        #include <opaque_fragment>`)
    })
    this.water = new Mesh(new PlaneGeometry(2 * reach, 2 * reach).rotateX(-Math.PI / 2), sea)
    this.water.position.y = seaLevel
    this.water.receiveShadow = true
    this.group.add(this.ground, this.water)
  }

  // Shapes the land around the places in use. Those and the roads stay flat, at height 0.
  build(homes: Set<number>, works: Set<number>, roads: Roads) {
    const { map, w, h, kinds, used, busy, lift } = this, kind = this.kindMap.image.data as Uint8Array, road = this.roadMap.image.data as Uint8Array
    kind.set(kinds)
    used.fill(0)
    for (const [cells, value] of [[works, 5], [homes, 4]] as const) for (const c of cells) {
      const i = (Math.floor(c / map.width) + rim) * w + (c % map.width) + rim
      used[i] = 1
      kind[i] = value
    }
    busy.set(used)
    road.fill(0)
    roads.mask.forEach((mask, c) => {
      if (!mask) return
      const x = (c % (map.width + 1)) + rim, y = Math.floor(c / (map.width + 1)) + rim
      road[y * (w + 1) + x] = mask
      for (const i of [y * w + x, y * w + x - 1, (y - 1) * w + x, (y - 1) * w + x - 1]) if (kinds[i]) busy[i] = 1
    })
    this.kindMap.needsUpdate = this.roadMap.needsUpdate = true
    // Hills are higher and water is deeper the farther it is to other land.
    const inside = (test: (i: number) => boolean) => {
      const level = new Uint8Array(w * h)
      let ring = [...kinds.keys()].filter(test)
      for (let n = 1; n <= 6 && ring.length; n++) {
        for (const i of ring) level[i] = n
        ring = ring.filter((i) => [1, -1, w, -w].every((d) => (level[i + d] ?? 0) >= n))
      }
      return level
    }
    const up = inside((i) => kinds[i] === 3 && !busy[i]), down = inside((i) => kinds[i] === 0)
    for (let i = 0; i < w * h; i++) {
      const x = i % w, y = Math.floor(i / w)
      lift[i] = down[i] ? -0.16 - 0.10 * Math.min(3, down[i]!) : up[i] ? 0.12 + 0.27 * up[i]! + 0.22 * field(x / 2, y / 2, 15) : 0.03 + 0.16 * field(x / 4, y / 4, 16) ** 2
    }
  }

  heightAt(x: number, z: number) {
    const { w, h, lift, busy } = this
    // Smooth curves through the heights of 4 x 4 cells, at a place that wanders a little.
    const px = x + w / 2 - 0.5 + (field(x * 0.9, z * 0.9, 17) - 0.5) * 0.7, pz = z + h / 2 - 0.5 + (field(x * 0.9, z * 0.9, 18) - 0.5) * 0.7
    const ix = Math.floor(px), iz = Math.floor(pz), curve = (t: number) => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6]
    const cx = curve(px - ix), cz = curve(pz - iz)
    let sum = 0
    for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++)
      sum += cx[a]! * cz[b]! * lift[Math.min(h - 1, Math.max(0, iz + b - 1)) * w + Math.min(w - 1, Math.max(0, ix + a - 1))]!
    if (sum > 0.12) sum += (field(x * 1.9, z * 1.9, 19) - 0.5) * Math.min(0.34, (sum - 0.12) * 0.8)
    // Level near places in use and roads.
    const mx = x + w / 2, mz = z + h / 2, bx = Math.floor(mx), bz = Math.floor(mz)
    let near = 1
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      if (!busy[(bz + b) * w + bx + a]) continue
      near = Math.min(near, Math.hypot(Math.max(bx + a - mx, 0, mx - bx - a - 1), Math.max(bz + b - mz, 0, mz - bz - b - 1)))
    }
    return sum * smooth(0, sum < 0 ? 0.45 : 0.95, near)
  }

  // Moves the land under the camera and plants it.
  show(mx: number, mz: number, plants: Layer, dense: number) {
    const n = this.side, g = this.ground.geometry, place = g.getAttribute('position') as BufferAttribute, way = g.getAttribute('normal') as BufferAttribute
    const data = this.heights.image.data as Uint16Array, step = 1 / fine, left = mx - reach, top = mz - reach, line = new Float32Array(n * n)
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x, height = this.heightAt(left + x * step, top + y * step)
      line[i] = height
      place.setXYZ(i, left + x * step, height, top + y * step)
      data[i] = DataUtils.toHalfFloat(height)
    }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const at = (a: number, b: number) => line[Math.min(n - 1, Math.max(0, y + b)) * n + Math.min(n - 1, Math.max(0, x + a))]!
      const nx = (at(-1, 0) - at(1, 0)) / (2 * step), nz = (at(0, -1) - at(0, 1)) / (2 * step), long = Math.hypot(nx, 1, nz)
      way.setXYZ(y * n + x, nx / long, 1 / long, nz / long)
    }
    place.needsUpdate = way.needsUpdate = this.heights.needsUpdate = true
    // The middle of a texel is half a texel away from its border.
    this.patch.value = [left - step / 2, top - step / 2, n * step, n * step]
    this.water.position.set(mx, seaLevel, mz)
    this.plant(mx, mz, plants, dense)
  }

  private plant(mx: number, mz: number, out: Layer, dense: number) {
    const { w, h, kinds, used } = this, color = new Color()
    const greens = ['#ffc46b', '#ffd98a', '#e8b860', '#ffcf5c', '#f2b77a'].map((c) => new Color(c))
    const cx = Math.floor(mx + w / 2), cy = Math.floor(mz + h / 2), r2 = (reach - 1) ** 2
    for (let y = Math.max(0, cy - reach); y < Math.min(h, cy + reach); y++) for (let x = Math.max(0, cx - reach); x < Math.min(w, cx + reach); x++) {
      const i = y * w + x, kind = kinds[i], far = (x - cx) ** 2 + (y - cy) ** 2
      if (kind === 0 || far > r2) continue
      const r = (salt: number) => pick(i, salt)
      // Every plant has the scale of its kit, so sizes fit each other and the houses.
      const add = (name: string, ax: number, az: number, size = 1, tint = 1) => {
        const px = x - w / 2 + ax, pz = y - h / 2 + az
        // Roads run on the borders of the cells.
        if (this.busy[i] && (Math.min(ax, 1 - ax) < 0.13 || Math.min(az, 1 - az) < 0.13)) return
        const height = this.heightAt(px, pz)
        if (height < seaLevel + 0.025) return
        out.stand(name, px, pz, size, (ax * 977 + az * 613) % 6.28, /^(flower|stone)/.test(name) ? white : color.copy(greens[Math.floor(((ax * 37 + az * 91) % 1) * 5)]!).multiplyScalar(tint).clone(), height - 0.004)
      }
      if (used[i]) {
        // Gardens stand at the edge of a home cell.
        if ((this.kindMap.image.data as Uint8Array)[i] !== 4) continue
        for (let k = 0; k < 4; k++) {
          const q = r(100 + k), a = 0.16 + 0.68 * r(104 + k), edge = k % 2 ? 0.86 : 0.15
          if (q < 0.55) add(q < 0.2 ? 'tree_fat' : q < 0.3 ? 'tree_small' : q < 0.45 ? 'plant_bush' : 'flower_redA', k < 2 ? edge : a, k < 2 ? a : edge, 0.8 + 0.3 * r(108 + k))
        }
        continue
      }
      const close = far < 110, wood = field(x / 5, y / 5, 8), hilly = kind === 3
      const grove = kind === 1 ? smooth(0.56, 0.78, field(x / 3.5, y / 3.5, 12)) * 0.55 : 0
      const n = Math.round((kind === 2 ? 38 : hilly ? 9 + 8 * r(9) : 34 * grove) * (close ? 1 : 0.42) * dense), side = Math.max(1, Math.ceil(Math.sqrt(n)))
      for (let k = 0; k < n; k++) {
        const ax = ((k % side) + 0.15 + 0.7 * r(200 + k)) / side, az = (Math.floor(k / side) + 0.15 + 0.7 * r(240 + k)) / side, q = r(280 + k)
        const pine = hilly || wood + (q - 0.5) * 0.35 > 0.5
        const name = pine ? (q < 0.45 ? 'tree_pineTallA' : q < 0.75 ? 'tree_pineSmallC' : 'tree_pineSmallD') : q < 0.4 ? 'tree_fat' : q < 0.62 ? 'tree_default' : q < 0.82 ? 'tree_tall' : 'tree_small'
        add(name, ax, az, 0.85 + 0.5 * r(320 + k), 0.82 + 0.3 * r(360 + k))
      }
      const wet = [1, -1, w, -w].some((d) => kinds[i + d] === 0)
      if (wet && r(21) < 0.4) for (let k = 0; k < 2; k++) add('tree_palmTall', 0.2 + 0.6 * r(22 + k), 0.2 + 0.6 * r(24 + k), 0.85 + 0.3 * r(26 + k))
      if (hilly && r(30) < 0.6) add(r(31) < 0.4 ? 'stone_largeA' : r(31) < 0.7 ? 'stone_largeC' : 'stone_smallA', r(32), r(33), 0.6 + 0.8 * r(34))
      if (r(40) < 0.10) add('stump_round', r(41), r(42))
      if (!close) continue
      for (let k = 0, m = Math.round((kind === 2 ? 7 : 5) * dense); k < m; k++) add(r(50 + k) < 0.25 ? 'plant_bushSmall' : 'grass_leafs', r(60 + k), r(70 + k), 0.8 + 0.5 * r(80 + k))
      const blooms = kind === 1 ? field(x / 2.5, y / 2.5, 14) : 0
      if (blooms > 0.55) for (let k = 0; k < 14 * dense; k++) add(field(x / 6, y / 6, 13) + (r(400 + k) - 0.5) * 0.4 > 0.5 ? 'flower_purpleA' : 'flower_yellowA', r(420 + k), r(440 + k), 0.9 + 0.4 * r(460 + k))
    }
  }

  dispose() {
    for (const m of [this.ground, this.water]) { m.geometry.dispose(); m.material.dispose() }
    for (const t of [this.soft, this.heights, this.kindMap, this.roadMap] as Texture[]) t.dispose()
  }
}
