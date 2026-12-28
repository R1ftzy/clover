// The light of the 3D city: cloud shadows, fog with sunbeams, ambient occlusion, haze, bloom, depth of field and colour.
// The recipe comes from the triangle renderer of ronik's own Gen 5 recompilation project.
import {
  type Camera, DataArrayTexture, DepthTexture, HalfFloatType, LinearFilter, type DirectionalLight, LinearMipmapLinearFilter, type Material, Matrix4, Mesh,
  OrthographicCamera, type PerspectiveCamera, PlaneGeometry, RepeatWrapping, RGBAFormat, type Scene, ShaderChunk, ShaderMaterial, SRGBColorSpace, type Texture,
  Vector2, Vector3, type WebGLProgramParametersWithUniforms, type WebGLRenderer, WebGLRenderTarget,
} from 'three'

// Towards the sun: from the left and the front, as in the reference.
export const sunWay = new Vector3(-0.62, 1.15, 0.5).normalize()
export const time = { value: 0 }

export const noise = /* glsl */`
float hash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
  float d = dot(q, q.yzx + 33.33);
  return fract((q.x + q.y + 2.0 * d) * (q.z + d));
}
float smoothNoise(vec2 p) {
  vec2 cell = floor(p), f = fract(p), s = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(cell), hash(cell + vec2(1, 0)), s.x), mix(hash(cell + vec2(0, 1)), hash(cell + vec2(1, 1)), s.x), s.y);
}
// The share of the sun that comes past the clouds.
float cloudLight(vec3 place) {
  vec2 p = (place.xz + place.y * vec2(0.54, -0.43)) * 0.16 + vec2(uTime * 0.035, uTime * 0.012);
  float cloud = smoothNoise(p) * 0.58 + smoothNoise(p * 2.3 + 7.0) * 0.27 + smoothNoise(p * 5.1 + 3.0) * 0.15;
  return 1.0 - 0.60 * smoothstep(0.52, 0.70, cloud);
}`

const lights = ShaderChunk.lights_fragment_begin.replaceAll('getDirectionalLightInfo( directionalLight, directLight );',
  'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= cloudLight(vPlace);')

// Gives a material the place in the world and the cloud shadows. `more` changes it further.
export function natural<T extends Material>(material: T, name: string, more?: (shader: WebGLProgramParametersWithUniforms) => void): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 placeAt = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          placeAt = instanceMatrix * placeAt;
        #endif
        vPlace = (modelMatrix * placeAt).xyz;`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying vec3 vPlace;\n${noise}`)
      .replace('#include <lights_fragment_begin>', lights)
    more?.(shader)
  }
  material.customProgramCacheKey = () => name
  return material
}

// Joins the strips of the ground materials: colour + height, and normal x and y + roughness + occlusion.
// Each square of a strip becomes one layer of the texture.
export function layers(...[color, normal, extra]: HTMLImageElement[]) {
  const size = color!.width, tall = color!.height
  const read = (image: HTMLImageElement) => {
    const el = document.createElement('canvas'), g = el.getContext('2d', { willReadFrequently: true })!
    el.width = size; el.height = tall
    g.drawImage(image, 0, 0)
    return new Uint8Array(g.getImageData(0, 0, size, tall).data.buffer)
  }
  const make = (data: Uint8Array) => {
    const t = new DataArrayTexture(data as Uint8Array<ArrayBuffer>, size, size, tall / size)
    t.format = RGBAFormat
    t.wrapS = t.wrapT = RepeatWrapping
    t.magFilter = LinearFilter
    t.minFilter = LinearMipmapLinearFilter
    t.anisotropy = 8
    t.generateMipmaps = true
    t.needsUpdate = true
    return t
  }
  const a = read(color!), b = read(normal!), c = read(extra!)
  for (let i = 3; i < a.length; i += 4) { a[i] = c[i - 2]!; b[i] = c[i - 3]! }
  const first = make(a)
  first.colorSpace = SRGBColorSpace
  return { color: first, shape: make(b) }
}

const plain = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'

export interface Land { soft: Texture; heights: Texture; corner: Vector2; span: Vector2; patch: { value: number[] } }

// Draws the scene, then the air and the lens over it.
export class Lens {
  private scene: WebGLRenderTarget
  private half = [0, 1].map(() => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false }))
  private glow = [0, 1].map(() => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false }))
  private quad = new Mesh(new PlaneGeometry(2, 2))
  private flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private blur = new ShaderMaterial({
    depthTest: false, depthWrite: false, vertexShader: plain,
    uniforms: { tIn: { value: null as Texture | null }, uStep: { value: new Vector2() }, uFloor: { value: 0 } },
    fragmentShader: `varying vec2 vUv; uniform sampler2D tIn; uniform vec2 uStep; uniform float uFloor;
      vec3 take(vec2 at) { vec3 c = min(texture2D(tIn, at).rgb, vec3(6.0)); float l = max(c.r, max(c.g, c.b)); return c * (uFloor > 0.0 ? max(l - uFloor, 0.0) / max(l, 0.001) : 1.0); }
      void main() {
        vec3 sum = take(vUv) * 0.227;
        sum += (take(vUv + uStep * 1.385) + take(vUv - uStep * 1.385)) * 0.316;
        sum += (take(vUv + uStep * 3.231) + take(vUv - uStep * 3.231)) * 0.0703;
        gl_FragColor = vec4(sum, 1.0);
      }`,
  })
  private air = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })
  private march: ShaderMaterial
  private compose: ShaderMaterial
  private size = new Vector2()

  constructor(land: Land) {
    this.scene = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4, minFilter: LinearFilter })
    this.scene.depthTexture = new DepthTexture(1, 1)
    this.quad.frustumCulled = false
    const back = { value: new Matrix4() }, eye = { value: new Vector3() }
    // At half the size: how much each place is closed in (r), and the fog before it: cover (g), sunlight (b), distance (a).
    this.march = new ShaderMaterial({
      depthTest: false, depthWrite: false, vertexShader: plain,
      uniforms: {
        tDepth: { value: this.scene.depthTexture }, tShadow: { value: null }, tKind: { value: land.soft }, tHeight: { value: land.heights },
        uCorner: { value: land.corner }, uSpan: { value: land.span }, uPatch: land.patch, uTime: time, uBack: back, uEye: eye, uSunView: { value: new Matrix4() }, uNear: { value: 1 },
      },
      fragmentShader: `varying vec2 vUv;
        uniform highp sampler2D tDepth, tKind, tHeight; uniform highp sampler2DShadow tShadow;
        uniform vec2 uCorner, uSpan; uniform vec4 uPatch; uniform float uTime, uNear; uniform mat4 uBack, uSunView; uniform vec3 uEye;
        ${noise}
        vec3 placeAt(vec2 uv) { vec4 p = uBack * vec4(vec3(uv, texture2D(tDepth, uv).x) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
        float sunAt(vec3 p) {
          vec3 s = (uSunView * vec4(p, 1.0)).xyz;
          if (any(lessThan(s, vec3(0.0))) || any(greaterThan(s, vec3(1.0)))) return 1.0;
          return texture(tShadow, vec3(s.xy, s.z - 0.0005));
        }
        void main() {
          vec2 texel = 1.0 / vec2(textureSize(tDepth, 0));
          vec3 here = placeAt(vUv), way = here - uEye; float far = length(way); vec3 ray = way / far;
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

          // Ambient occlusion: what stands around a place takes light from it.
          vec3 a = placeAt(vUv + vec2(texel.x, 0.0)) - here, b = here - placeAt(vUv - vec2(texel.x, 0.0)), c = placeAt(vUv + vec2(0.0, texel.y)) - here, d = here - placeAt(vUv - vec2(0.0, texel.y));
          vec3 face = normalize(cross(dot(a, a) < dot(b, b) ? a : b, dot(c, c) < dot(d, d) ? c : d));
          float closed = 0.0, reach = 0.13, wide = clamp(reach / (far * uNear), 0.004, 0.12);
          for (int i = 0; i < 10; i++) {
            float turn = (float(i) + grain) * 2.3999632, out_ = sqrt((float(i) + 0.5) / 10.0) * wide;
            vec3 v = placeAt(vUv + vec2(cos(turn) * texel.x / texel.y, sin(turn)) * out_) - here;
            float dd = dot(v, v);
            closed += max(dot(v, face) - 0.004 - 0.0008 * far, 0.0) / (dd + 0.0006) * max(0.0, 1.0 - dd / (reach * reach * 2.0)) * 0.035;
          }
          float open_ = clamp(1.0 - closed * 1.6, 0.0, 1.0);

          // Fog lies low on the real heights of the land. It takes the shadows of clouds and trees, so the sun makes beams in it.
          float thick = 0.0, lit = 0.0, top = 1.1;
          if (ray.y < -0.02) {
            float from = max(0.0, (top - uEye.y) / ray.y), stride = max(0.0, min(far, (-0.05 - uEye.y) / ray.y) - from) / 12.0;
            for (int i = 0; i < 12; i++) {
              vec3 p = uEye + ray * (from + (float(i) + grain) * stride);
              float height = max(p.y - max(texture2D(tHeight, (p.xz - uPatch.xy) / uPatch.zw).r, -0.05), 0.0);
              vec2 kind = texture2D(tKind, (p.xz - uCorner) / uSpan).rg, drift = p.xz * 0.8 + vec2(uTime * 0.05, uTime * 0.02);
              float cloud = smoothNoise(drift + p.y * 1.5) * 0.6 + smoothNoise(drift * 2.7 - uTime * 0.04) * 0.4;
              float low = exp(-height * 9.0) * smoothstep(0.42, 0.72, cloud) * (0.34 + 1.35 * kind.r + 0.35 * kind.g), high = exp(-height * 2.6) * (0.05 + 0.13 * kind.r);
              float amount = (low + high) * stride;
              thick += amount; lit += amount * sunAt(p) * cloudLight(p);
            }
          }
          gl_FragColor = vec4(open_, 1.0 - exp(-thick * 0.85), lit / max(thick, 0.0001), far);
        }`,
    })
    this.compose = new ShaderMaterial({
      depthTest: false, depthWrite: false, vertexShader: plain,
      uniforms: {
        tScene: { value: this.scene.texture }, tDepth: { value: this.scene.depthTexture }, tSoft: { value: this.half[1]!.texture }, tGlow: { value: this.glow[1]!.texture }, tAir: { value: this.air.texture },
        uBack: back, uEye: eye, uTarget: { value: new Vector3() }, uFocus: { value: 10 }, uDusk: { value: 0 }, uHaze: { value: new Vector3() },
      },
      fragmentShader: `varying vec2 vUv;
        uniform highp sampler2D tDepth; uniform sampler2D tScene, tSoft, tGlow, tAir;
        uniform float uFocus, uDusk; uniform mat4 uBack; uniform vec3 uEye, uHaze, uTarget;
        float hash(vec2 p) { vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        void main() {
          float depth = texture2D(tDepth, vUv).x;
          vec4 there = uBack * vec4(vec3(vUv, depth) * 2.0 - 1.0, 1.0);
          vec3 place = there.xyz / there.w;
          float far = length(place - uEye);

          // Joins the grains of the air pass, but not across an edge.
          vec3 air = vec3(0.0); float all = 0.0; vec2 texel = 1.0 / vec2(textureSize(tAir, 0));
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec4 s = texture2D(tAir, vUv + vec2(x, y) * texel * 1.35);
            float share = 0.0005 + exp(-abs(s.a - far) * 14.0);
            air += s.rgb * share; all += share;
          }
          air /= all;

          // Depth of field: what lies far in front of or behind the middle gets soft.
          float soft = smoothstep(0.14, 0.50, abs(far - uFocus) / far) * 0.85;
          vec3 color = mix(texture2D(tScene, vUv).rgb, texture2D(tSoft, vUv).rgb, soft);
          color *= pow(vec3(max(air.r, 0.02)), vec3(1.0, 0.92, 0.78));  // closed places turn blue, not black

          // Fog: violet and teal in the shade, gold in the sun.
          vec3 shade = mix(vec3(0.30, 0.46, 0.62), vec3(0.14, 0.17, 0.42), uDusk), gold = mix(vec3(1.10, 1.06, 0.82), vec3(0.80, 0.50, 0.52), uDusk);
          color = mix(color, mix(shade, gold, air.b), min(air.g, 0.62));
          // The haze closes the view before the land ends.
          color = mix(color, uHaze, smoothstep(9.0, 21.0, length(place.xz - uTarget.xz)));
          color += texture2D(tGlow, vUv).rgb * mix(0.55, 0.8, uDusk);

          color = pow(max(color, 0.0), vec3(1.0 / 2.2));
          float luma = dot(color, vec3(0.299, 0.587, 0.114));
          color *= mix(mix(vec3(0.93, 0.97, 1.13), vec3(0.86, 0.90, 1.22), uDusk), vec3(1.04, 1.0, 0.94), smoothstep(0.15, 0.65, luma));
          vec3 rich = max(luma + (color - luma) * 1.10, 0.0), low = min(rich, 1.0);
          color = mix(rich, low * low * (3.0 - 2.0 * low), 0.25);
          // Highlights roll off, or they burn out to white.
          color = mix(color, 0.72 + 0.28 * (1.0 - exp((0.72 - color) / 0.28)), step(0.72, color));
          color *= 1.0 - 0.24 * smoothstep(0.45, 0.85, length((vUv - 0.5) * vec2(1.0, 0.9)));
          gl_FragColor = vec4(color + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
        }`,
    })
  }
  resize(width: number, height: number) {
    const w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height))
    if (this.size.x === w && this.size.y === h) return
    this.size.set(w, h)
    this.scene.setSize(w, h)
    for (const t of [this.air, ...this.half]) t.setSize(Math.ceil(w / 2), Math.ceil(h / 2))
    for (const t of this.glow) t.setSize(Math.ceil(w / 4), Math.ceil(h / 4))
  }
  set samples(n: number) { if (this.scene.samples !== n) { this.scene.samples = n; this.scene.dispose() } }
  private pass(renderer: WebGLRenderer, material: ShaderMaterial, to: WebGLRenderTarget | null) {
    this.quad.material = material
    renderer.setRenderTarget(to)
    renderer.render(this.quad, this.flat)
  }
  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, sun: DirectionalLight, middle: Vector3, haze: Vector3, dusk: number) {
    renderer.setRenderTarget(this.scene)
    renderer.render(scene, camera as Camera)
    const b = this.blur.uniforms, c = this.compose.uniforms
    const twice = (from: Texture, [a, z]: WebGLRenderTarget[], floor: number) => {
      b.tIn!.value = from; b.uFloor!.value = floor; b.uStep!.value.set(1 / a!.width, 0)
      this.pass(renderer, this.blur, a!)
      b.tIn!.value = a!.texture; b.uFloor!.value = 0; b.uStep!.value.set(0, 1 / a!.height)
      this.pass(renderer, this.blur, z!)
    }
    twice(this.scene.texture, this.half, 0)
    twice(this.half[1]!.texture, this.glow, 0.85)
    c.uBack!.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    c.uEye!.value.copy(camera.position)
    c.uFocus!.value = camera.position.distanceTo(middle)
    c.uTarget!.value.copy(middle)
    c.uHaze!.value.copy(haze)
    c.uDusk!.value = dusk
    const m = this.march.uniforms
    m.tShadow!.value = sun.shadow.map?.depthTexture ?? null
    m.uSunView!.value.copy(sun.shadow.matrix)
    m.uNear!.value = 2 * Math.tan((camera.fov * Math.PI) / 360)
    this.pass(renderer, this.march, this.air)
    this.pass(renderer, this.compose, null)
  }
  dispose() {
    this.scene.depthTexture?.dispose()
    for (const t of [this.scene, this.air, ...this.half, ...this.glow]) t.dispose()
    this.blur.dispose(); this.march.dispose(); this.compose.dispose(); this.quad.geometry.dispose()
  }
}
