// Loads the 3D models in public/models. Sources and licences: docs/assets.md.
import {
  BufferGeometry, Color, type DataArrayTexture, Float32BufferAttribute, ImageLoader, LinearMipmapLinearFilter, type Material, type Mesh, MeshLambertMaterial, type MeshStandardMaterial, NearestFilter,
  SRGBColorSpace, type Texture, TextureLoader, Vector3,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { natural, tileLayers } from './light'

export interface Model { geometry: BufferGeometry; material: Material; size: Vector3 }
export type Models = Record<string, Model>
export interface Art { models: Models; tiles: DataArrayTexture; plants: Texture; people: Texture }
export const roofs = 3  // colours of a house with people: name~0 to name~2; name~3 is gray, for an empty one

const kits: Record<string, string> = {
  industrial: 'building-a building-b building-e building-f building-l building-t building-i building-n building-o chimney-large chimney-medium water-tower detail-tank-large shipping-container-a shipping-container-b shipping-container-c',
  suburban: 'building-type-a building-type-b building-type-c building-type-d building-type-e building-type-f building-type-g building-type-h building-type-i building-type-k building-type-m building-type-o building-type-q building-type-s',
  roads: 'construction-barrier construction-cone',
  nature: 'crops_dirtRow crops_wheatStageB crops_wheatStageA crops_cornStageD rock_largeA rock_largeC rock_smallA',
  kaykit: 'building_mine_blue building_stage_A building_stage_B building_stage_C building_scaffolding tent',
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
    shared.material ??= natural(new MeshLambertMaterial({ map: from.map, vertexColors: true }), 'model')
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

async function picture(name: string): Promise<Texture> {
  const t = await new TextureLoader().loadAsync(`/sprites/${name}.png`)
  t.colorSpace = SRGBColorSpace
  t.magFilter = NearestFilter
  t.minFilter = LinearMipmapLinearFilter
  return t
}

let loading: Promise<Art> | undefined
export function loadArt(): Promise<Art> {
  loading ??= (async () => {
    const loader = new GLTFLoader(), models: Models = {}
    const kitsReady = Promise.all(Object.entries(kits).map(async ([kit, names]) => {
      const shared: { material?: Material } = {}  // one material for the whole kit
      const roots = await Promise.all(names.split(' ').map(async (name) =>
        [name, (await loader.loadAsync(`/models/${kit}/${name}.${kit === 'kaykit' ? 'gltf' : 'glb'}`)).scene] as const))
      for (const [name, root] of roots) models[name] = flatten(root, shared)
      if (kit !== 'suburban') return
      const first = shared.material as MeshLambertMaterial
      const colors = [first, ...await Promise.all(['a', 'b', 'c'].map(async (v) => {
        const map = first.map!.clone()
        map.source = (await new TextureLoader().loadAsync(`/models/suburban/Textures/variation-${v}.png`)).source
        map.needsUpdate = true
        return natural(new MeshLambertMaterial({ map, vertexColors: true }), 'model')
      }))]
      for (const [name] of roots) colors.forEach((material, i) => { models[`${name}~${i}`] = { ...models[name]!, material } })
    }))
    const [tiles, plants, people] = await Promise.all([new ImageLoader().loadAsync('/sprites/ground.png').then(tileLayers), picture('plants'), picture('people'), kitsReady])
    return { models, tiles, plants, people }
  })()
  loading.catch(() => { loading = undefined })  // the next view tries again
  return loading
}
