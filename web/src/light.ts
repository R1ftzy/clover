// The light of the 3D city: cloud shadows, water, mist, haze, bloom, depth of field and colour.
// The recipe comes from the triangle renderer of ronik's own Gen 5 recompilation project.
import {
  type Camera, DataArrayTexture, DepthTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, type Material, Matrix4, Mesh, NearestFilter,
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
  return 1.0 - 0.72 * smoothstep(0.50, 0.66, cloud);
}`

const lights = ShaderChunk.lights_fragment_begin.replaceAll('getDirectionalLightInfo( directionalLight, directLight );',
  'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= cloudLight(vPlace);')

// Gives a Lambert material the place in the world and the cloud shadows. `more` changes it further.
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

// A picture with square tiles below each other becomes one texture with a layer for each tile.
export function tileLayers(image: HTMLImageElement): DataArrayTexture {
  const size = image.width, count = image.height / size, el = document.createElement('canvas'), g = el.getContext('2d')!
  el.width = size; el.height = image.height
  g.drawImage(image, 0, 0)
  const t = new DataArrayTexture(new Uint8Array(g.getImageData(0, 0, size, image.height).data), size, size, count)
  t.format = RGBAFormat
  t.colorSpace = SRGBColorSpace
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = NearestFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

const plain = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'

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
  private compose: ShaderMaterial
  private size = new Vector2()

  constructor(forest: Texture, corner: Vector2, span: Vector2) {
    this.scene = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4, minFilter: LinearFilter })
    this.scene.depthTexture = new DepthTexture(1, 1)
    this.quad.frustumCulled = false
    this.compose = new ShaderMaterial({
      depthTest: false, depthWrite: false, vertexShader: plain,
      uniforms: {
        tScene: { value: this.scene.texture }, tDepth: { value: this.scene.depthTexture }, tSoft: { value: this.half[1]!.texture }, tGlow: { value: this.glow[1]!.texture },
        tForest: { value: forest }, uCorner: { value: corner }, uSpan: { value: span }, uTime: time,
        uBack: { value: new Matrix4() }, uEye: { value: new Vector3() }, uFocus: { value: 10 }, uLens: { value: 1 }, uDusk: { value: 0 }, uHaze: { value: new Vector3() },
      },
      fragmentShader: `varying vec2 vUv;
        uniform sampler2D tScene, tDepth, tSoft, tGlow, tForest;
        uniform vec2 uCorner, uSpan; uniform float uTime, uFocus, uLens, uDusk; uniform mat4 uBack; uniform vec3 uEye, uHaze;
        ${noise}
        // Mist over the ground: three level sheets, so it hides feet but not heads.
        vec2 mist(vec3 ray, float far) {
          float thick = 0.0, lit = 0.0;
          if (ray.y > -0.02) return vec2(0.0);
          for (int i = 0; i < 3; i++) {
            float height = 0.05 + 0.13 * float(i), t = (height - uEye.y) / ray.y;
            float clear = clamp((far - t) / 0.12, 0.0, 1.0);
            if (t <= 0.0 || clear <= 0.0) continue;
            vec3 p = uEye + ray * t;
            vec2 drift = p.xz * vec2(0.55, 0.8) + vec2(uTime * 0.05, uTime * 0.015) + float(i) * vec2(1.7, 0.6);
            vec2 bend = 0.5 + 0.35 * sin(drift.yx * 1.3 + vec2(uTime * 0.055, -uTime * 0.035));
            float cloud = smoothNoise(drift + bend * 1.6) * 0.65 + smoothNoise(drift * 2.3 - bend + uTime * 0.035) * 0.35;
            vec2 kind = texture2D(tForest, (p.xz - uCorner) / uSpan).rg;
            float amount = smoothstep(0.40, 0.80, cloud) * clear * (1.0 - float(i) * 0.25) * (0.05 + 0.75 * kind.r + 0.2 * kind.g);
            thick += amount;
            lit += amount * cloudLight(p);
          }
          return vec2(thick, lit / max(thick, 0.001));
        }
        void main() {
          float depth = texture2D(tDepth, vUv).x;
          vec4 there = uBack * vec4(vec3(vUv, depth) * 2.0 - 1.0, 1.0);
          vec3 way = there.xyz / there.w - uEye;
          float far = length(way);
          vec3 ray = way / far;

          // Depth of field: what lies far in front of or behind the middle gets soft.
          float apart = (far - uFocus) / far;
          float soft = smoothstep(0.10, 0.42, abs(apart)) * uLens;
          vec3 color = mix(texture2D(tScene, vUv).rgb, texture2D(tSoft, vUv).rgb, soft);

          vec2 fog = mist(ray, far);
          float cover = 1.0 - exp(-fog.x * 0.55);
          color = mix(color, mix(vec3(0.30, 0.46, 0.50), vec3(0.78, 0.86, 0.70), fog.y) * (1.0 - 0.6 * uDusk), cover);
          // The haze closes the view in the distance.
          float haze = 1.0 - exp(-pow(max(far / uFocus - 1.12, 0.0), 1.5) * 1.5);
          color = mix(color, uHaze, haze * 0.92);
          color += texture2D(tGlow, vUv).rgb * 0.55;

          color = pow(max(color, 0.0), vec3(1.0 / 2.2));
          float luma = dot(color, vec3(0.299, 0.587, 0.114));
          vec3 rich = max(luma + (color - luma) * 1.12, 0.0), low = min(rich, 1.0);
          color = mix(rich, low * low * (3.0 - 2.0 * low), 0.22);
          // Highlights roll off, or they burn out to white.
          color = mix(color, 0.72 + 0.28 * (1.0 - exp((0.72 - color) / 0.28)), step(0.72, color));
          color *= 1.0 - 0.20 * smoothstep(0.45, 0.85, length((vUv - 0.5) * vec2(1.0, 0.9)));
          gl_FragColor = vec4(color + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
        }`,
    })
  }
  resize(width: number, height: number) {
    const w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height))
    if (this.size.x === w && this.size.y === h) return
    this.size.set(w, h)
    this.scene.setSize(w, h)
    for (const t of this.half) t.setSize(Math.ceil(w / 2), Math.ceil(h / 2))
    for (const t of this.glow) t.setSize(Math.ceil(w / 4), Math.ceil(h / 4))
  }
  set samples(n: number) { if (this.scene.samples !== n) { this.scene.samples = n; this.scene.dispose() } }
  private pass(renderer: WebGLRenderer, material: ShaderMaterial, to: WebGLRenderTarget | null) {
    this.quad.material = material
    renderer.setRenderTarget(to)
    renderer.render(this.quad, this.flat)
  }
  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, focus: number, haze: Vector3, dusk: number) {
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
    c.uFocus!.value = focus
    c.uLens!.value = Math.min(1, Math.max(0, (45 - focus) / 25))  // a wide view stays sharp
    c.uHaze!.value.copy(haze)
    c.uDusk!.value = dusk
    this.pass(renderer, this.compose, null)
  }
  dispose() {
    this.scene.depthTexture?.dispose()
    for (const t of [this.scene, ...this.half, ...this.glow]) t.dispose()
    this.blur.dispose(); this.compose.dispose(); this.quad.geometry.dispose()
  }
}
