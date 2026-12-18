import * as THREE from 'three'

/**
 * Decode a texture into CPU pixels for sampling.
 * glTF base-color textures use flipY = false (v=0 at image top).
 */
function getTexturePixels(texture, cache) {
  if (cache.has(texture)) return cache.get(texture)

  const image = texture?.image
  const width = image?.width || image?.videoWidth || 0
  const height = image?.height || image?.videoHeight || 0
  if (!image || !width || !height) {
    cache.set(texture, null)
    return null
  }

  try {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(image, 0, 0, width, height)
    const imageData = ctx.getImageData(0, 0, width, height)
    cache.set(texture, {
      data: imageData.data,
      width,
      height,
      // glTF: false → y = v * h; typical Three textures: true → y = (1 - v) * h
      flipY: texture.flipY === true,
      wrapS: texture.wrapS ?? THREE.RepeatWrapping,
      wrapT: texture.wrapT ?? THREE.RepeatWrapping,
    })
    return cache.get(texture)
  } catch {
    cache.set(texture, null)
    return null
  }
}

function wrapTexel(value, mode) {
  if (mode === THREE.ClampToEdgeWrapping) {
    return Math.min(1, Math.max(0, value))
  }
  if (mode === THREE.MirroredRepeatWrapping) {
    const m = Math.abs(value) % 2
    const f = m - Math.floor(m)
    return m < 1 ? f : 1 - f
  }
  let v = value % 1
  if (v < 0) v += 1
  return v
}

/** Nearest-neighbor sample in sRGB 0–1 */
function sampleTexture(pixels, u, v) {
  const uu = wrapTexel(u, pixels.wrapS)
  const vv = wrapTexel(v, pixels.wrapT)
  const x = Math.min(
    pixels.width - 1,
    Math.max(0, Math.round(uu * (pixels.width - 1))),
  )
  const y = Math.min(
    pixels.height - 1,
    Math.max(
      0,
      Math.round(
        (pixels.flipY ? 1 - vv : vv) * (pixels.height - 1),
      ),
    ),
  )
  const i = (y * pixels.width + x) * 4
  return {
    r: pixels.data[i] / 255,
    g: pixels.data[i + 1] / 255,
    b: pixels.data[i + 2] / 255,
    a: pixels.data[i + 3] / 255,
  }
}

function getMeshMaterial(mesh, materialIndex = 0) {
  if (Array.isArray(mesh.material)) {
    return mesh.material[materialIndex] || mesh.material[0]
  }
  return mesh.material
}

/**
 * Albedo at a barycentric surface point (most accurate for textured models).
 */
function colorAtSurface(mesh, materialIndex, uv, textureCache, out) {
  const material = getMeshMaterial(mesh, materialIndex)
  if (!material) {
    out.set(0.8, 0.8, 0.8)
    return out
  }

  // baseColorFactor (usually white when a texture is present)
  if (material.color) out.copy(material.color)
  else out.set(1, 1, 1)

  const map = material.map
  if (map && uv) {
    const pixels = getTexturePixels(map, textureCache)
    if (pixels) {
      let u = uv.x
      let v = uv.y
      if (map.matrix) {
        if (typeof map.updateMatrix === 'function') map.updateMatrix()
        // applyMatrix3 expects Vector2/3; manual multiply keeps it local
        const e = map.matrix.elements
        const nu = e[0] * u + e[3] * v + e[6]
        const nv = e[1] * u + e[4] * v + e[7]
        u = nu
        v = nv
      }
      const tex = sampleTexture(pixels, u, v)
      // Ignore almost-transparent texels
      if (tex.a >= 0.1) {
        out.r *= tex.r
        out.g *= tex.g
        out.b *= tex.b
      }
    }
  }

  return out
}

function luminance(r, g, b) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/**
 * Accumulate surface samples per voxel; later pick a robust "intrinsic" color
 * that down-weights highlight / shadow outliers.
 */
function writeVoxel(map, ix, iy, iz, dims, color, score) {
  if (ix < 0 || iy < 0 || iz < 0 || ix >= dims.x || iy >= dims.y || iz >= dims.z) {
    return
  }
  const key = `${ix},${iy},${iz}`
  let prev = map.get(key)
  if (!prev) {
    prev = { samples: [], bestScore: Infinity, best: null }
    map.set(key, prev)
  }
  const sample = { r: color.r, g: color.g, b: color.b, score, lum: luminance(color.r, color.g, color.b) }
  // Cap samples to keep memory/CPU bounded on dense meshes
  if (prev.samples.length < 24) {
    prev.samples.push(sample)
  } else if (score < prev.samples[prev.samples.length - 1].score) {
    prev.samples[prev.samples.length - 1] = sample
    prev.samples.sort((a, b) => a.score - b.score)
  }
  if (score < prev.bestScore) {
    prev.bestScore = score
    prev.best = sample
  }
}

/** Prefer mid-tone samples (reject bright highlights / dark shadows). */
function finalizeVoxelColor(entry) {
  const samples = entry.samples
  if (!samples.length) {
    return entry.best || { r: 0.8, g: 0.8, b: 0.8 }
  }
  if (samples.length === 1) return samples[0]

  const byLum = [...samples].sort((a, b) => a.lum - b.lum)
  // Trim extreme 20% tails when we have enough samples
  let lo = 0
  let hi = byLum.length
  if (byLum.length >= 5) {
    lo = Math.floor(byLum.length * 0.2)
    hi = Math.ceil(byLum.length * 0.8)
    if (hi <= lo) {
      lo = 0
      hi = byLum.length
    }
  }
  const mid = byLum.slice(lo, hi)
  // Among remaining, prefer samples closer to voxel center
  mid.sort((a, b) => a.score - b.score)
  const take = mid.slice(0, Math.min(5, mid.length))
  let r = 0
  let g = 0
  let b = 0
  for (const s of take) {
    r += s.r
    g += s.g
    b += s.b
  }
  const n = take.length
  return { r: r / n, g: g / n, b: b / n }
}

const _vA = new THREE.Vector3()
const _vB = new THREE.Vector3()
const _vC = new THREE.Vector3()
const _uvA = new THREE.Vector2()
const _uvB = new THREE.Vector2()
const _uvC = new THREE.Vector2()
const _point = new THREE.Vector3()
const _uv = new THREE.Vector2()
const _color = new THREE.Color()
const _center = new THREE.Vector3()
const _normal = new THREE.Vector3()
const _ab = new THREE.Vector3()
const _ac = new THREE.Vector3()

/**
 * Rasterize every triangle into the voxel grid using barycentric surface samples.
 * Colors come directly from interpolated UVs → texture (not from fragile raycast UVs).
 */
function voxelizeMeshes(meshes, box, dims, voxelSize, textureCache, voxelMap) {
  const min = box.min

  for (const mesh of meshes) {
    const geometry = mesh.geometry
    const pos = geometry.attributes.position
    const uvAttr = geometry.attributes.uv
    if (!pos) continue

    const index = geometry.index
    const triCount = index ? index.count / 3 : pos.count / 3
    const materialIndex = 0

    mesh.updateWorldMatrix(true, false)
    const matrixWorld = mesh.matrixWorld

    for (let t = 0; t < triCount; t++) {
      let i0
      let i1
      let i2
      if (index) {
        i0 = index.getX(t * 3)
        i1 = index.getX(t * 3 + 1)
        i2 = index.getX(t * 3 + 2)
      } else {
        i0 = t * 3
        i1 = t * 3 + 1
        i2 = t * 3 + 2
      }

      _vA.fromBufferAttribute(pos, i0).applyMatrix4(matrixWorld)
      _vB.fromBufferAttribute(pos, i1).applyMatrix4(matrixWorld)
      _vC.fromBufferAttribute(pos, i2).applyMatrix4(matrixWorld)

      // Skip degenerate triangles
      _ab.subVectors(_vB, _vA)
      _ac.subVectors(_vC, _vA)
      _normal.crossVectors(_ab, _ac)
      const area2 = _normal.length()
      if (area2 < 1e-12) continue

      if (uvAttr) {
        _uvA.fromBufferAttribute(uvAttr, i0)
        _uvB.fromBufferAttribute(uvAttr, i1)
        _uvC.fromBufferAttribute(uvAttr, i2)
      }

      // How densely to sample this triangle (larger triangles → more samples)
      const extent = Math.max(
        _vA.distanceTo(_vB),
        _vB.distanceTo(_vC),
        _vC.distanceTo(_vA),
      )
      const steps = Math.max(2, Math.ceil((extent / voxelSize) * 2))

      for (let i = 0; i <= steps; i++) {
        for (let j = 0; j <= steps - i; j++) {
          const a = i / steps
          const b = j / steps
          const c = 1 - a - b
          if (c < -1e-6) continue

          _point
            .set(0, 0, 0)
            .addScaledVector(_vA, c)
            .addScaledVector(_vB, a)
            .addScaledVector(_vC, b)

          if (uvAttr) {
            _uv.set(
              _uvA.x * c + _uvB.x * a + _uvC.x * b,
              _uvA.y * c + _uvB.y * a + _uvC.y * b,
            )
            colorAtSurface(mesh, materialIndex, _uv, textureCache, _color)
          } else {
            const material = getMeshMaterial(mesh, materialIndex)
            if (material?.color) _color.copy(material.color)
            else _color.set(0.8, 0.8, 0.8)
          }

          const ix = Math.floor((_point.x - min.x) / voxelSize)
          const iy = Math.floor((_point.y - min.y) / voxelSize)
          const iz = Math.floor((_point.z - min.z) / voxelSize)

          _center.set(
            min.x + (ix + 0.5) * voxelSize,
            min.y + (iy + 0.5) * voxelSize,
            min.z + (iz + 0.5) * voxelSize,
          )
          const score = _point.distanceToSquared(_center)
          writeVoxel(voxelMap, ix, iy, iz, dims, _color, score)
        }
      }
    }
  }
}

/**
 * Convert a Three.js object into colored voxels.
 */
export function voxelizeObject(root, resolution = 32) {
  // Work on a transform-reset clone so <Center> parenting cannot skew results.
  const target = root.clone(true)
  target.position.set(0, 0, 0)
  target.rotation.set(0, 0, 0)
  target.scale.set(1, 1, 1)
  target.updateWorldMatrix(true, true)

  const meshes = []
  const box = new THREE.Box3()
  target.traverse((obj) => {
    // Skip cameras/lights that may live inside glTF scenes
    if (!obj.isMesh || !obj.geometry) return
    meshes.push(obj)
    box.expandByObject(obj)
  })

  if (box.isEmpty() || meshes.length === 0) {
    return { positions: [], colors: [], voxelSize: 1, count: 0 }
  }

  // Slight padding so edge voxels are not clipped
  box.expandByScalar(1e-4)

  const size = box.getSize(new THREE.Vector3())
  const maxDim = Math.max(size.x, size.y, size.z, 1e-6)
  const voxelSize = maxDim / resolution
  const dims = {
    x: Math.max(1, Math.ceil(size.x / voxelSize)),
    y: Math.max(1, Math.ceil(size.y / voxelSize)),
    z: Math.max(1, Math.ceil(size.z / voxelSize)),
  }

  const textureCache = new Map()
  const voxelMap = new Map()

  voxelizeMeshes(meshes, box, dims, voxelSize, textureCache, voxelMap)

  const min = box.min
  const positions = []
  const colors = []
  for (const [key, value] of voxelMap) {
    const [ix, iy, iz] = key.split(',').map(Number)
    const col = finalizeVoxelColor(value)
    positions.push(
      min.x + (ix + 0.5) * voxelSize,
      min.y + (iy + 0.5) * voxelSize,
      min.z + (iz + 0.5) * voxelSize,
    )
    colors.push(col.r, col.g, col.b)
  }

  return {
    positions,
    colors,
    voxelSize,
    count: voxelMap.size,
    resolution,
    gridSize: { ...dims },
  }
}

/**
 * Fast bbox-based size preview for the resolution slider (no meshing).
 * Bead count uses occupancy from a prior voxelize when available.
 */
export function estimateStatsFromScene(root, resolution, priorVoxels = null) {
  const BEAD_MM = 2.6
  const target = root.clone(true)
  target.position.set(0, 0, 0)
  target.rotation.set(0, 0, 0)
  target.scale.set(1, 1, 1)
  target.updateWorldMatrix(true, true)

  const box = new THREE.Box3()
  let hasMesh = false
  target.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return
    hasMesh = true
    box.expandByObject(obj)
  })
  if (!hasMesh || box.isEmpty()) {
    return {
      totalBeads: 0,
      layerCount: 0,
      colorCount: 0,
      brand: 'MARD',
      diameterMm: BEAD_MM,
      sizeMm: { x: 0, y: 0, z: 0 },
      colors: [],
      estimated: true,
    }
  }
  box.expandByScalar(1e-4)
  const size = box.getSize(new THREE.Vector3())
  const maxDim = Math.max(size.x, size.y, size.z, 1e-6)
  const voxelSize = maxDim / resolution
  const gx = Math.max(1, Math.ceil(size.x / voxelSize))
  const gy = Math.max(1, Math.ceil(size.y / voxelSize))
  const gz = Math.max(1, Math.ceil(size.z / voxelSize))

  let totalBeads
  let colorCount = 0
  let colors = []
  if (priorVoxels?.count && priorVoxels.resolution) {
    const scale =
      (resolution / priorVoxels.resolution) ** 2.2 // surface-ish growth
    totalBeads = Math.max(1, Math.round(priorVoxels.count * scale))
  } else {
    // Rough filled occupancy guess until a real voxelize runs
    const volume = gx * gy * gz
    totalBeads = Math.max(1, Math.round(volume * 0.18))
  }

  return {
    totalBeads,
    layerCount: gy,
    colorCount,
    brand: 'MARD',
    diameterMm: BEAD_MM,
    sizeMm: {
      x: +(gx * BEAD_MM).toFixed(1),
      y: +(gy * BEAD_MM).toFixed(1),
      z: +(gz * BEAD_MM).toFixed(1),
    },
    colors,
    estimated: true,
  }
}
