// Loads the 3D models in public/models. Sources and licences: docs/assets.md.
import { BufferGeometry, Color, Float32BufferAttribute, type Material, type Mesh, MeshLambertMaterial, type MeshStandardMaterial, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

export interface Model { geometry: BufferGeometry; material: Material; size: Vector3 }
export type Models = Record<string, Model>

const kits: Record<string, string> = {
  industrial: 'building-a building-b building-e building-f building-l building-t building-i building-n building-o chimney-large chimney-medium water-tower detail-tank-large shipping-container-a shipping-container-b shipping-container-c',
  suburban: 'building-type-a building-type-b building-type-c building-type-d building-type-e building-type-f building-type-g building-type-h building-type-i building-type-k building-type-m building-type-o building-type-q building-type-s',
  roads: 'road-straight road-bend road-intersection road-crossroad road-end construction-barrier construction-cone',
  cars: 'sedan van suv taxi truck delivery hatchback-sports',
  nature: 'crops_dirtRow crops_wheatStageB crops_wheatStageA crops_cornStageD tree_default tree_oak tree_detailed tree_fat tree_pineRoundC tree_pineDefaultA rock_largeA rock_largeC rock_smallA plant_bush',
  kaykit: 'building_mine_blue building_stage_A building_stage_B building_stage_C building_scaffolding tent mountain_A_grass mountain_B_grass mountain_C_grass hills_A hills_B hills_C',
}

// Joins the parts of a model into one mesh that stands on y = 0, centred on x and z.
function flatten(root: import('three').Object3D, shared: { material?: Material }): Model {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], color: number[] = []
  const v = new Vector3()
  root.updateMatrixWorld(true)
  root.traverse((node) => {
    const mesh = node as Mesh
    if (!mesh.isMesh) return
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry
    const from = mesh.material as MeshStandardMaterial
    shared.material ??= new MeshLambertMaterial({ map: from.map, vertexColors: true })
    const at = g.getAttribute('position'), n = g.getAttribute('normal'), t = g.getAttribute('uv')
    const paint = from.map ? new Color(1, 1, 1) : from.color
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld)
      position.push(v.x, v.y, v.z)
      v.fromBufferAttribute(n, i).transformDirection(mesh.matrixWorld)
      normal.push(v.x, v.y, v.z)
      uv.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0)
      color.push(paint.r, paint.g, paint.b)
    }
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3))
  geometry.computeBoundingBox()
  const box = geometry.boundingBox!, centre = box.getCenter(new Vector3())
  geometry.translate(-centre.x, -box.min.y, -centre.z)
  return { geometry, material: shared.material!, size: box.getSize(new Vector3()) }
}

let loading: Promise<Models> | undefined
export function loadModels(): Promise<Models> {
  loading ??= (async () => {
    const loader = new GLTFLoader(), models: Models = {}
    await Promise.all(Object.entries(kits).map(async ([kit, names]) => {
      const shared = {}  // one material for the whole kit
      const roots = await Promise.all(names.split(' ').map(async (name) =>
        [name, (await loader.loadAsync(`/models/${kit}/${name}.${kit === 'kaykit' ? 'gltf' : 'glb'}`)).scene] as const))
      for (const [name, root] of roots) models[name] = flatten(root, shared)
    }))
    return models
  })()
  loading.catch(() => { loading = undefined })  // the next view tries again
  return loading
}
