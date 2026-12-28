// Loads the 3D models in public/models. Sources and licences: docs/assets.md.
import {
  BufferGeometry, Color, type DataArrayTexture, Float32BufferAttribute, ImageLoader, LinearMipmapLinearFilter, type Material, type Mesh, MeshLambertMaterial, type MeshStandardMaterial, NearestFilter,
  SRGBColorSpace, type Texture, TextureLoader, Vector3,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { layers, natural } from './light'

export interface Model { geometry: BufferGeometry; material: Material; size: Vector3; scale: number }
export type Models = Record<string, Model>
export interface Art { models: Models; color: DataArrayTexture; shape: DataArrayTexture; people: Texture }
export const roofs = 3  // colours of a house with people: name~0 to name~2; name~3 is gray, for an empty one

const kits: Record<string, string> = {
  industrial: 'building-a building-b building-e building-f building-l building-t building-i building-n building-o chimney-large chimney-medium water-tower detail-tank-large shipping-container-a shipping-container-b shipping-container-c',
  suburban: 'building-type-a building-type-c building-type-e building-type-f building-type-g building-type-h building-type-i building-type-k building-type-m building-type-o building-type-q building-type-s',
  roads: 'construction-barrier construction-cone light-curved',
  nature: 'crops_dirtRow crops_wheatStageB crops_wheatStageA stone_largeA stone_largeC stone_smallA tree_pineTallA tree_pineSmallC tree_pineSmallD tree_fat tree_default tree_small tree_tall tree_palmTall plant_bush plant_bushSmall stump_round grass_leafs flower_purpleA flower_yellowA flower_redA',
  kaykit: 'building_mine_blue building_stage_A building_stage_B building_stage_C building_scaffolding tent',
}

// One scale for each kit, in cells for each unit of the kit. A house is about 0.2 cells wide.
const scales: Record<string, number> = { industrial: 0.19, suburban: 0.16, roads: 0.17, nature: 0.13, kaykit: 0.19 }

// Joins the parts of a model into one mesh that stands on y = 0, centred on x and z.
function flatten(root: import('three').Object3D, shared: { material?: Material }, scale: number, soft: boolean): Model {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], color: number[] = []
  const v = new Vector3()
  root.updateMatrixWorld(true)
  root.traverse((node) => {
    const mesh = node as Mesh
    if (!mesh.isMesh) return
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry
    const from = mesh.material as MeshStandardMaterial
    shared.material ??= natural(new MeshLambertMaterial({ map: from.map, vertexColors: true }), soft ? 'plant' : 'model', soft ? sway : undefined)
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
  return { geometry, material: shared.material!, size: box.getSize(new Vector3()), scale }
}

// The wind moves the tops of plants.
function sway(shader: { vertexShader: string }) {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
    #ifdef USE_INSTANCING
      transformed.x += (sin(uTime * 1.5 + instanceMatrix[3].x * 1.7 + instanceMatrix[3].z) + 0.5 * sin(uTime * 2.6 + instanceMatrix[3].z * 2.3)) * 0.018 * position.y * position.y;
    #endif`)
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
      for (const [name, root] of roots) models[name] = flatten(root, shared, scales[kit]!, kit === 'nature')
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
    const strip = (name: string) => new ImageLoader().loadAsync(`/materials/${name}.jpg`)
    const [color, normal, extra, people] = await Promise.all([strip('color'), strip('normal-roughness'), strip('occlusion-height'), picture('people'), kitsReady])
    return { models, ...layers(color, normal, extra), people }
  })()
  loading.catch(() => { loading = undefined })  // the next view tries again
  return loading
}
