// Flat pixel pictures that stand in the 3D world and turn to the camera, as in the DS games.
import {
  DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshLambertMaterial, PlaneGeometry,
  type PerspectiveCamera, type Texture, Vector3,
} from 'three'
import { natural } from './light'

export interface Card { x: number; y: number; z: number; width: number; height: number; box: readonly [number, number, number, number] }

export class Cards {
  mesh: Mesh<InstancedBufferGeometry, MeshLambertMaterial>
  private right = { value: new Vector3(1, 0, 0) }
  private lift = { value: new Vector3(0, 1, 0) }
  private place: InstancedBufferAttribute; private size: InstancedBufferAttribute; private box: InstancedBufferAttribute
  constructor(private map: Texture, private room: number, private lean = 0.35) {
    const g = new InstancedBufferGeometry(), quad = new PlaneGeometry(1, 1).translate(0, 0.5, 0)
    g.setIndex(quad.index)
    for (const name of ['position', 'normal', 'uv']) g.setAttribute(name, quad.getAttribute(name))
    this.place = new InstancedBufferAttribute(new Float32Array(room * 3), 3)
    this.size = new InstancedBufferAttribute(new Float32Array(room * 2), 2)
    this.box = new InstancedBufferAttribute(new Float32Array(room * 4), 4)
    for (const a of [this.place, this.size, this.box]) a.setUsage(DynamicDrawUsage)
    g.setAttribute('aPlace', this.place); g.setAttribute('aSize', this.size); g.setAttribute('aBox', this.box)
    g.instanceCount = 0
    const material = natural(new MeshLambertMaterial({ map, alphaTest: 0.5, side: DoubleSide }), 'cards', (shader) => {
      Object.assign(shader.uniforms, { uRight: this.right, uLift: this.lift })
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aPlace; attribute vec4 aBox; attribute vec2 aSize; uniform vec3 uRight, uLift;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = aBox.xy + uv * aBox.zw;')
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3(0.0, 1.0, 0.35));')
        .replace('#include <begin_vertex>', 'vec3 transformed = aPlace + uRight * position.x * aSize.x + uLift * position.y * aSize.y;')
      // Small pictures lose their thin parts, so the edge moves with the size.
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
          vec2 texels = fwidth(vMapUv * vec2(textureSize(map, 0)));
          diffuseColor.a *= 1.0 + 0.6 * clamp(log2(max(texels.x, texels.y)), 0.0, 3.0);`)
        .replace('faceDirection = gl_FrontFacing ? 1.0 : - 1.0', 'faceDirection = 1.0')
    })
    this.mesh = new Mesh(g, material)
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
  }
  fill(cards: Card[]) {
    const { width, height } = this.map.image as { width: number; height: number }, n = Math.min(cards.length, this.room)
    for (let i = 0; i < n; i++) {
      const c = cards[i]!, [x, y, w, h] = c.box
      this.place.setXYZ(i, c.x, c.y, c.z)
      this.size.setXY(i, c.width, c.height)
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
  }
}
