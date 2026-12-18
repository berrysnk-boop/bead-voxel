import { nearestMardColor, reduceToColorCount } from './mardPalette.js'

export const BEAD_DIAMETER_MM = 2.6
export const BEAD_BRAND = 'MARD'
/** Outline color for support-rod markers on 2D charts (not yellow — clearer) */
export const ROD_MARK_COLOR = '#E91E8C'

/**
 * axis: 'x' | 'y' | 'z' — which world axis to slice into layers
 * Layer plane coords are normalized to {u, v}.
 */
export function buildPatternFromVoxels(voxels, axis = 'y', options = {}) {
  const { positions, colors, voxelSize, count } = voxels
  const maxColors = options.maxColors ?? 0
  if (!count) return emptyPattern(axis)

  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  for (let i = 0; i < count; i++) {
    minX = Math.min(minX, positions[i * 3])
    minY = Math.min(minY, positions[i * 3 + 1])
    minZ = Math.min(minZ, positions[i * 3 + 2])
  }

  const cellMap = new Map()
  for (let i = 0; i < count; i++) {
    const ix = Math.round((positions[i * 3] - minX) / voxelSize)
    const iy = Math.round((positions[i * 3 + 1] - minY) / voxelSize)
    const iz = Math.round((positions[i * 3 + 2] - minZ) / voxelSize)
    const key = `${ix},${iy},${iz}`
    const mard = nearestMardColor(
      colors[i * 3],
      colors[i * 3 + 1],
      colors[i * 3 + 2],
    )
    cellMap.set(key, {
      ix,
      iy,
      iz,
      code: mard.code,
      name: mard.name,
      hex: mard.hex,
      r: mard.r / 255,
      g: mard.g / 255,
      b: mard.b / 255,
    })
  }

  let raw = [...cellMap.values()]
  if (maxColors > 0) {
    raw = reduceToColorCount(raw, maxColors)
  }
  const mapped = raw.map((c) => mapCellToAxis(c, axis))

  let maxU = 0
  let maxV = 0
  let maxL = 0
  for (const c of mapped) {
    maxU = Math.max(maxU, c.u)
    maxV = Math.max(maxV, c.v)
    maxL = Math.max(maxL, c.layer)
  }

  const width = maxU + 1
  const depth = maxV + 1
  const layerCountRaw = maxL + 1

  const buckets = Array.from({ length: layerCountRaw }, () => [])
  for (const c of mapped) buckets[c.layer].push(c)

  const layers = buckets
    .map((bucket, i) => ({
      index: i,
      axisIndex: i,
      label: `第 ${i + 1} 层`,
      cells: bucket.map(({ u, v, ix, iy, iz, code, name, hex, r, g, b }) => ({
        u,
        v,
        ix,
        iy,
        iz,
        // aliases used by older draw code
        x: u,
        z: v,
        code,
        name,
        hex,
        r,
        g,
        b,
      })),
    }))
    .filter((layer) => layer.cells.length > 0)

  layers.forEach((layer, i) => {
    layer.index = i
    layer.label = `第 ${i + 1} 层`
  })

  const rods = computeSupportRods(layers)

  // World extents for size display (always X/Y/Z of full voxel grid)
  let maxIx = 0
  let maxIy = 0
  let maxIz = 0
  for (const c of raw) {
    maxIx = Math.max(maxIx, c.ix)
    maxIy = Math.max(maxIy, c.iy)
    maxIz = Math.max(maxIz, c.iz)
  }

  const gridSize = {
    x: maxIx + 1,
    y: maxIy + 1,
    z: maxIz + 1,
  }
  const stats = computeStats(layers, width, depth, axis, gridSize)

  return {
    axis,
    layers,
    rods,
    width,
    depth,
    height: layers.length,
    voxelSize,
    gridSize,
    maxColors: maxColors || 0,
    stats,
  }
}

function mapCellToAxis(c, axis) {
  const shared = {
    ix: c.ix,
    iy: c.iy,
    iz: c.iz,
    code: c.code,
    name: c.name,
    hex: c.hex,
    r: c.r,
    g: c.g,
    b: c.b,
  }
  if (axis === 'x') {
    return { ...shared, layer: c.ix, u: c.iz, v: c.iy }
  }
  if (axis === 'z') {
    return { ...shared, layer: c.iz, u: c.ix, v: c.iy }
  }
  // default y — same X/Z layout as the voxel mesh
  return { ...shared, layer: c.iy, u: c.ix, v: c.iz }
}

/** Material stats from voxels alone (before explode / blueprint). */
export function computeVoxelStats(voxels) {
  const { positions, colors, voxelSize, count } = voxels
  if (!count) {
    return emptyPattern().stats
  }

  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  const colorCounts = new Map()

  for (let i = 0; i < count; i++) {
    const x = positions[i * 3]
    const y = positions[i * 3 + 1]
    const z = positions[i * 3 + 2]
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    minZ = Math.min(minZ, z)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
    maxZ = Math.max(maxZ, z)

    const mard = nearestMardColor(
      colors[i * 3],
      colors[i * 3 + 1],
      colors[i * 3 + 2],
    )
    const prev = colorCounts.get(mard.code)
    if (prev) prev.count += 1
    else {
      colorCounts.set(mard.code, {
        code: mard.code,
        name: mard.name,
        hex: mard.hex,
        count: 1,
      })
    }
  }

  const gx = Math.round((maxX - minX) / voxelSize) + 1
  const gy = Math.round((maxY - minY) / voxelSize) + 1
  const gz = Math.round((maxZ - minZ) / voxelSize) + 1
  const colorsList = [...colorCounts.values()].sort((a, b) => b.count - a.count)

  return {
    totalBeads: count,
    layerCount: gy,
    colorCount: colorsList.length,
    brand: BEAD_BRAND,
    diameterMm: BEAD_DIAMETER_MM,
    sizeMm: {
      x: +(gx * BEAD_DIAMETER_MM).toFixed(1),
      y: +(gy * BEAD_DIAMETER_MM).toFixed(1),
      z: +(gz * BEAD_DIAMETER_MM).toFixed(1),
    },
    colors: colorsList,
  }
}

export function emptyPattern(axis = 'y') {
  return {
    axis,
    layers: [],
    rods: [],
    width: 0,
    depth: 0,
    height: 0,
    voxelSize: 1,
    gridSize: { x: 0, y: 0, z: 0 },
    stats: {
      totalBeads: 0,
      layerCount: 0,
      colorCount: 0,
      brand: BEAD_BRAND,
      diameterMm: BEAD_DIAMETER_MM,
      sizeMm: { x: 0, y: 0, z: 0 },
      colors: [],
    },
  }
}

export function clonePattern(pattern) {
  return structuredClone(pattern)
}

export function recomputePatternStats(pattern) {
  pattern.stats = computeStats(
    pattern.layers,
    pattern.width,
    pattern.depth,
    pattern.axis,
    pattern.gridSize,
  )
  return pattern
}

function computeStats(layers, width, depth, axis, gridSize) {
  const colorCounts = new Map()
  let total = 0
  for (const layer of layers) {
    for (const c of layer.cells) {
      total += 1
      const prev = colorCounts.get(c.code)
      if (prev) prev.count += 1
      else {
        colorCounts.set(c.code, {
          code: c.code,
          name: c.name,
          hex: c.hex,
          count: 1,
        })
      }
    }
  }
  const colors = [...colorCounts.values()].sort((a, b) => b.count - a.count)

  const gx = gridSize?.x ?? width
  const gy = gridSize?.y ?? layers.length
  const gz = gridSize?.z ?? depth

  return {
    totalBeads: total,
    layerCount: layers.length,
    colorCount: colors.length,
    brand: BEAD_BRAND,
    diameterMm: BEAD_DIAMETER_MM,
    sizeMm: {
      x: +(gx * BEAD_DIAMETER_MM).toFixed(1),
      y: +(gy * BEAD_DIAMETER_MM).toFixed(1),
      z: +(gz * BEAD_DIAMETER_MM).toFixed(1),
    },
    axis,
    colors,
  }
}

function findIslands(cells) {
  const set = new Map(cells.map((c) => [`${c.u},${c.v}`, c]))
  const visited = new Set()
  const islands = []

  for (const cell of cells) {
    const start = `${cell.u},${cell.v}`
    if (visited.has(start)) continue
    const stack = [cell]
    const island = []
    visited.add(start)
    while (stack.length) {
      const cur = stack.pop()
      island.push(cur)
      for (const [du, dv] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const key = `${cur.u + du},${cur.v + dv}`
        if (set.has(key) && !visited.has(key)) {
          visited.add(key)
          stack.push(set.get(key))
        }
      }
    }
    islands.push(island)
  }
  return islands
}

function computeSupportRods(layers) {
  const rods = []
  if (layers.length < 2) return rods

  for (let li = 1; li < layers.length; li++) {
    const belowKeys = new Set(
      layers[li - 1].cells.map((c) => `${c.u},${c.v}`),
    )
    const islands = findIslands(layers[li].cells)

    for (const island of islands) {
      const supported = island.filter((c) =>
        belowKeys.has(`${c.u},${c.v}`),
      ).length
      const needsRod =
        island.length <= 10 ||
        supported < Math.max(1, Math.ceil(island.length * 0.25))
      if (!needsRod) continue

      const cu = Math.round(island.reduce((s, c) => s + c.u, 0) / island.length)
      const cv = Math.round(island.reduce((s, c) => s + c.v, 0) / island.length)
      rods.push({
        u: cu,
        v: cv,
        x: cu,
        z: cv,
        fromLayer: li - 1,
        toLayer: li,
      })
    }
  }

  const uniq = new Map()
  for (const rod of rods) {
    uniq.set(`${rod.u},${rod.v},${rod.fromLayer},${rod.toLayer}`, rod)
  }
  return [...uniq.values()]
}

/**
 * High-resolution layer chart with legend + rod outlines.
 */
export function drawLayerToCanvas(layer, pattern, options = {}) {
  const cellSize = options.cellSize ?? 36
  const showCodes = options.showCodes !== false
  const padding = options.padding ?? 48
  const titleH = 40
  const legendW = options.legendWidth ?? 200

  const gridW = pattern.width * cellSize
  const gridH = pattern.depth * cellSize
  const w = gridW + padding * 2 + legendW
  const h = Math.max(gridH + padding * 2 + titleH, 400)

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')

  ctx.fillStyle = '#f7f5f0'
  ctx.fillRect(0, 0, w, h)

  ctx.fillStyle = '#1a1a1a'
  ctx.font = 'bold 18px system-ui, sans-serif'
  ctx.fillText(
    `${layer.label}  ·  ${layer.cells.length} 颗  ·  ${BEAD_BRAND}  ·  轴 ${String(pattern.axis).toUpperCase()}`,
    padding,
    28,
  )

  const ox = padding
  const oy = padding + titleH

  for (let v = 0; v < pattern.depth; v++) {
    for (let u = 0; u < pattern.width; u++) {
      const px = ox + u * cellSize
      const py = oy + v * cellSize
      ctx.fillStyle = '#fff'
      ctx.fillRect(px, py, cellSize, cellSize)
      ctx.strokeStyle = '#c5c5c5'
      ctx.lineWidth = 1
      ctx.strokeRect(px + 0.5, py + 0.5, cellSize - 1, cellSize - 1)
    }
  }

  ctx.fillStyle = '#666'
  ctx.font = '11px system-ui, sans-serif'
  for (let u = 0; u < pattern.width; u++) {
    ctx.fillText(
      String(u + 1),
      ox + u * cellSize + cellSize / 2 - 4,
      oy - 8,
    )
  }
  for (let v = 0; v < pattern.depth; v++) {
    ctx.fillText(
      String(v + 1),
      ox - 22,
      oy + v * cellSize + cellSize / 2 + 4,
    )
  }

  // Beads (squares)
  for (const cell of layer.cells) {
    const px = ox + cell.u * cellSize
    const py = oy + cell.v * cellSize
    ctx.fillStyle = cell.hex
    ctx.fillRect(px + 2, py + 2, cellSize - 4, cellSize - 4)

    if (showCodes && cellSize >= 22) {
      const lum = 0.2126 * cell.r + 0.7152 * cell.g + 0.0722 * cell.b
      ctx.fillStyle = lum > 0.55 ? '#111' : '#fff'
      const fontPx = Math.max(11, Math.floor(cellSize * 0.42))
      ctx.font = `bold ${fontPx}px system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      // subtle halo for readability without covering too much
      ctx.lineWidth = 3
      ctx.strokeStyle = lum > 0.55 ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.45)'
      ctx.strokeText(cell.code, px + cellSize / 2, py + cellSize / 2)
      ctx.fillText(cell.code, px + cellSize / 2, py + cellSize / 2)
      ctx.textAlign = 'start'
      ctx.textBaseline = 'alphabetic'
    }
  }

  // Rod marks — outline only, outside cell fill
  const rodsHere = pattern.rods.filter(
    (r) => r.fromLayer === layer.index || r.toLayer === layer.index,
  )
  for (const rod of rodsHere) {
    const px = ox + rod.u * cellSize
    const py = oy + rod.v * cellSize
    ctx.strokeStyle = ROD_MARK_COLOR
    ctx.lineWidth = 3
    ctx.strokeRect(px + 1.5, py + 1.5, cellSize - 3, cellSize - 3)
  }

  // Legend
  const lx = ox + gridW + 24
  let ly = oy
  ctx.fillStyle = '#1a1a1a'
  ctx.font = 'bold 13px system-ui, sans-serif'
  ctx.fillText('色号对照', lx, ly)
  ly += 8

  const used = new Map()
  for (const c of layer.cells) {
    if (!used.has(c.code)) used.set(c.code, c)
  }
  // also show pattern-wide colors if few on layer
  const legendItems = [...used.values()].sort((a, b) =>
    a.code.localeCompare(b.code),
  )

  ctx.font = '12px system-ui, sans-serif'
  for (const c of legendItems) {
    ly += 20
    if (ly > h - 40) break
    ctx.fillStyle = c.hex
    ctx.fillRect(lx, ly - 10, 14, 14)
    ctx.strokeStyle = '#333'
    ctx.strokeRect(lx + 0.5, ly - 9.5, 13, 13)
    ctx.fillStyle = '#222'
    ctx.fillText(`${c.code}  ${c.name}`, lx + 22, ly)
  }

  ly += 28
  ctx.fillStyle = ROD_MARK_COLOR
  ctx.strokeStyle = ROD_MARK_COLOR
  ctx.lineWidth = 3
  ctx.strokeRect(lx, ly - 10, 14, 14)
  ctx.fillStyle = '#222'
  ctx.font = '12px system-ui, sans-serif'
  ctx.fillText('粉框 = 定位棍位置', lx + 22, ly)

  return canvas
}

export function downloadCanvasPng(canvas, filename) {
  const a = document.createElement('a')
  a.href = canvas.toDataURL('image/png')
  a.download = filename
  a.click()
}

export function exportLayerPng(layer, pattern, filename) {
  const canvas = drawLayerToCanvas(layer, pattern, { cellSize: 40 })
  downloadCanvasPng(canvas, filename || `${layer.label}.png`)
}
