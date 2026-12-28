// Flat pixel pictures that stand in the 3D world and turn to the camera, as in the DS games.
import {
  DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshDepthMaterial, MeshLambertMaterial, PlaneGeometry, RGBADepthPacking,
  type PerspectiveCamera, type Texture, Vector3,
} from 'three'
import { natural, sunWay, time } from './light'

// Place in plants.png: x, y, width, height in pixels.
export const plants = {
  willow: [2, 2, 112, 122], round: [118, 2, 71, 94], dark: [193, 2, 71, 94], pine: [268, 2, 50, 82], dead: [322, 2, 33, 62], lamp: [359, 2, 10, 46], bush: [373, 2, 31, 28],
  palm: [408, 2, 16, 31], shrub: [428, 2, 16, 16], berries: [448, 2, 16, 16], stump: [468, 2, 16, 13], rocks: [488, 2, 16, 16], tuft: [2, 128, 16, 16], pots: [22, 128, 30, 14],
  bench: [56, 128, 26, 15], boulder: [86, 128, 16, 16], grey: [106, 128, 16, 16],
} satisfies Record<string, [number, number, number, number]>
export type Plant = keyof typeof plants

export interface Card { x: number; y: number; z: number; width: number; height: number; box: readonly [number, number, number, number]; sway?: number; tint?: number }

export class Cards {
  mesh: Mesh<InstancedBufferGeometry, MeshLambertMaterial>
  private right = { value: new Vector3(1, 0, 0) }
  private lift = { value: new Vector3(0, 1, 0) }
  private place: InstancedBufferAttribute; private size: InstancedBufferAttribute; private box: InstancedBufferAttribute
  constructor(private map: Texture, private room: number, shadows: boolean, private lean = 0.45) {
    const g = new InstancedBufferGeometry(), quad = new PlaneGeometry(1, 1).translate(0, 0.5, 0)
    g.setIndex(quad.index)
    for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, quad.getAttribute(name))
    this.place = new InstancedBufferAttribute(new Float32Array(room * 4), 4)  // w: light
    this.size = new InstancedBufferAttribute(new Float32Array(room * 3), 3)   // z: how far the wind moves it
    this.box = new InstancedBufferAttribute(new Float32Array(room * 4), 4)
    for (const a of [this.place, this.size, this.box]) a.setUsage(DynamicDrawUsage)
    g.setAttribute('aPlace', this.place); g.setAttribute('aSize', this.size); g.setAttribute('aBox', this.box)
    g.instanceCount = 0
    const stand = (right: { value: Vector3 }, lift: { value: Vector3 }) => (shader: { uniforms: Record<string, unknown>; vertexShader: string }) => {
      Object.assign(shader.uniforms, { uRight: right, uLift: lift, uTime: time, uSun: { value: sunWay } })
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aPlace, aBox; attribute vec3 aSize; uniform vec3 uRight, uLift, uSun; uniform float uTime; varying float vLight;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = aBox.xy + uv * aBox.zw; vLight = aPlace.w;')
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(0.0, 1.0, 0.35));')
        .replace('#include <begin_vertex>', `float wind = sin(uTime * 1.6 + aPlace.x * 1.7 + aPlace.z) + 0.5 * sin(uTime * 2.7 + aPlace.z * 2.3);
          vec3 transformed = aPlace.xyz + uRight * (position.x * aSize.x + wind * aSize.z * position.y) + uLift * position.y * aSize.y;`)
        // Shade is taken from beyond the crown, or a tree would shade its own flat picture.
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0\nworldPosition.xyz += uSun * (aSize.y * 0.75);\n#endif')
    }
    const material = natural(new MeshLambertMaterial({ map, alphaTest: 0.5, side: DoubleSide }), `cards`, (shader) => {
      stand(this.right, this.lift)(shader)
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLight;')
        // Small pictures lose their thin parts, so the edge moves with the size.
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec2 texels = fwidth(vMapUv * vec2(textureSize(map, 0)));
          diffuseColor.a *= 1.0 + 0.6 * clamp(log2(max(texels.x, texels.y)), 0.0, 3.0);
          diffuseColor.rgb *= vLight;`)
        .replace('faceDirection = gl_FrontFacing ? 1.0 : - 1.0', 'faceDirection = 1.0')
    })
    this.mesh = new Mesh(g, material)
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
    this.mesh.castShadow = shadows
    if (shadows) {
      // For the shadow the card turns to the sun.
      const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map, alphaTest: 0.4, side: DoubleSide })
      depth.onBeforeCompile = stand({ value: new Vector3(sunWay.z, 0, -sunWay.x).normalize() }, { value: new Vector3(0, 1, 0) })
      depth.customProgramCacheKey = () => 'cards-depth'
      this.mesh.customDepthMaterial = depth
    }
  }
  fill(cards: Card[]) {
    const { width, height } = this.map.image as { width: number; height: number }, n = Math.min(cards.length, this.room)
    for (let i = 0; i < n; i++) {
      const c = cards[i]!, [x, y, w, h] = c.box
      this.place.setXYZW(i, c.x, c.y, c.z, c.tint ?? 1)
      this.size.setXYZ(i, c.width, c.height, c.sway ?? 0)
      this.box.setXYZW(i, x / width, 1 - (y + h) / height, w / width, h / height)
    }
    this.mesh.geometry.instanceCount = n
    for (const a of [this.place, this.size, this.box]) a.needsUpdate = true
  }
  // Half upright, half to the camera: upright cards look too short from above.
  face(camera: PerspectiveCamera) {
    const e = camera.matrixWorld.elements
    this.right.value.set(e[0]!, e[1]!, e[2]!).normalize()
    this.lift.value.set(e[4]!, e[5]!, e[6]!).multiplyScalar(this.lean).add(new Vector3(0, 1 - this.lean, 0)).normalize()
  }
  dispose() {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.mesh.customDepthMaterial?.dispose()
  }
}
