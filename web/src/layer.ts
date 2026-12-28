// Collects copies of models, then draws all copies of a model at once.
import { Color, Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three'
import type { Model, Models } from './models'

export const up = new Vector3(0, 1, 0), white = new Color('#ffffff')

export function instances(model: Pick<Model, 'geometry' | 'material'>, count: number) {
  const mesh = new InstancedMesh(model.geometry, model.material, count)
  mesh.frustumCulled = false
  return mesh
}

export class Layer {
  readonly group = new Group()
  private lists = new Map<string, { matrix: Matrix4; color: Color }[]>()
  constructor(private models: Models) {}
  // Size 1 is the scale of the kit, so that all models fit each other.
  stand(name: string, x: number, z: number, size = 1, turn = 0, color = white, y = 0) {
    const scale = this.models[name]!.scale * size
    const matrix = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(up, turn), new Vector3(scale, scale, scale))
    if (!this.lists.has(name)) this.lists.set(name, [])
    this.lists.get(name)!.push({ matrix, color })
  }
  build() {
    this.clear()
    for (const [name, list] of this.lists) {
      const mesh = instances(this.models[name]!, list.length)
      list.forEach((item, i) => { mesh.setMatrixAt(i, item.matrix); mesh.setColorAt(i, item.color) })
      mesh.castShadow = !/^(flower|grass)/.test(name)
      mesh.receiveShadow = true
      this.group.add(mesh)
    }
    this.lists.clear()
  }
  clear() {
    for (const mesh of this.group.children) (mesh as InstancedMesh).dispose()
    this.group.clear()
  }
}
