import { jsPDF } from 'jspdf'
import {
  drawLayerToCanvas,
  downloadCanvasPng,
  BEAD_BRAND,
  BEAD_DIAMETER_MM,
} from './pattern.js'

const PAGE_W = 2480
const PAGE_H = 3508 // ~A4 @ 300dpi-ish

/** Single high-res layer PNG */
export function exportSingleLayer(layer, pattern) {
  const canvas = drawLayerToCanvas(layer, pattern, {
    cellSize: Math.max(32, Math.min(56, Math.floor(1600 / Math.max(pattern.width, 1)))),
    legendWidth: 240,
  })
  downloadCanvasPng(canvas, `拼豆-${layer.label}.png`)
}

/**
 * Pack small layers onto shared sheets when they fit; otherwise one per page.
 * Returns array of canvas pages for preview/PDF.
 */
export function renderLayerPages(pattern) {
  const pages = []
  const maxCell = 48
  const cellSize = Math.max(
    24,
    Math.min(maxCell, Math.floor(900 / Math.max(pattern.width, pattern.depth, 1))),
  )

  // One layer per page for clarity + high res (user asked 小面积合理排版 — pack when small)
  const layerArea = pattern.width * pattern.depth
  const canPack = layerArea <= 64 && pattern.layers.length > 1

  if (!canPack) {
    for (const layer of pattern.layers) {
      pages.push(
        drawLayerToCanvas(layer, pattern, {
          cellSize,
          legendWidth: 220,
          padding: 56,
        }),
      )
    }
    return pages
  }

  // Pack 2x2 on a page
  const cols = 2
  const rows = 2
  let i = 0
  while (i < pattern.layers.length) {
    const page = document.createElement('canvas')
    page.width = PAGE_W
    page.height = PAGE_H
    const ctx = page.getContext('2d')
    ctx.fillStyle = '#f7f5f0'
    ctx.fillRect(0, 0, PAGE_W, PAGE_H)
    ctx.fillStyle = '#111'
    ctx.font = 'bold 36px system-ui, sans-serif'
    ctx.fillText(`${BEAD_BRAND} 拼豆图纸合集`, 64, 64)

    const slotW = (PAGE_W - 120) / cols
    const slotH = (PAGE_H - 160) / rows

    for (let s = 0; s < cols * rows && i < pattern.layers.length; s++, i++) {
      const layer = pattern.layers[i]
      const tile = drawLayerToCanvas(layer, pattern, {
        cellSize: Math.max(16, Math.floor(slotW / (pattern.width + 8))),
        legendWidth: 160,
        padding: 28,
      })
      const col = s % cols
      const row = Math.floor(s / cols)
      const dx = 48 + col * slotW
      const dy = 100 + row * slotH
      const scale = Math.min(
        (slotW - 24) / tile.width,
        (slotH - 24) / tile.height,
      )
      ctx.drawImage(
        tile,
        dx,
        dy,
        tile.width * scale,
        tile.height * scale,
      )
    }
    pages.push(page)
  }
  return pages
}

function drawCoverPage(pattern) {
  const canvas = document.createElement('canvas')
  canvas.width = PAGE_W
  canvas.height = PAGE_H
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#1a1a1a'
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)

  ctx.fillStyle = '#f5f5f5'
  ctx.font = 'bold 72px system-ui, sans-serif'
  ctx.fillText('拼豆图纸', 120, 160)
  ctx.font = '36px system-ui, sans-serif'
  ctx.fillStyle = '#bbb'
  ctx.fillText(`${BEAD_BRAND} · Ø${BEAD_DIAMETER_MM}mm`, 120, 220)

  const { stats } = pattern
  ctx.fillStyle = '#ddd'
  ctx.font = '28px system-ui, sans-serif'
  const lines = [
    `总拼豆：${stats.totalBeads}`,
    `层数：${stats.layerCount}`,
    `尺寸：${stats.sizeMm.x} × ${stats.sizeMm.y} × ${stats.sizeMm.z} mm`,
    `颜色：${stats.colorCount} 种`,
    `切片轴：${String(pattern.axis).toUpperCase()}`,
  ]
  lines.forEach((t, i) => ctx.fillText(t, 120, 320 + i * 48))

  return canvas
}

function drawCoverWithPreview(pattern, previewCanvas) {
  const canvas = drawCoverPage(pattern)
  const ctx = canvas.getContext('2d')
  if (previewCanvas) {
    const maxW = PAGE_W - 240
    const maxH = PAGE_H * 0.45
    const scale = Math.min(maxW / previewCanvas.width, maxH / previewCanvas.height)
    const dw = previewCanvas.width * scale
    const dh = previewCanvas.height * scale
    const dx = (PAGE_W - dw) / 2
    const dy = PAGE_H - dh - 200
    ctx.fillStyle = '#222'
    ctx.fillRect(dx - 20, dy - 20, dw + 40, dh + 40)
    ctx.drawImage(previewCanvas, dx, dy, dw, dh)
  }
  return canvas
}

function drawMaterialsPage(pattern) {
  const canvas = document.createElement('canvas')
  canvas.width = PAGE_W
  canvas.height = PAGE_H
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#f7f5f0'
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)

  ctx.fillStyle = '#111'
  ctx.font = 'bold 48px system-ui, sans-serif'
  ctx.fillText('材料清单 · 色号 + 数量', 100, 120)

  ctx.font = '26px system-ui, sans-serif'
  ctx.fillText(
    `${BEAD_BRAND}  ·  Ø${BEAD_DIAMETER_MM}mm  ·  共 ${pattern.stats.totalBeads} 颗 / ${pattern.stats.colorCount} 色`,
    100,
    180,
  )

  let y = 240
  const colX = [100, 900]
  let col = 0
  ctx.font = '24px system-ui, sans-serif'
  for (const c of pattern.stats.colors) {
    if (y > PAGE_H - 100) {
      col = 1
      y = 240
    }
    const x = colX[col]
    ctx.fillStyle = c.hex
    ctx.fillRect(x, y - 22, 28, 28)
    ctx.strokeStyle = '#333'
    ctx.strokeRect(x + 0.5, y - 21.5, 27, 27)
    ctx.fillStyle = '#222'
    ctx.fillText(`${c.code}  ${c.name}`, x + 44, y)
    ctx.fillText(`${c.count}`, x + 520, y)
    y += 42
  }
  return canvas
}

/** Fit canvas onto an A4 sheet without stretching. */
function fitToA4Page(src) {
  const page = document.createElement('canvas')
  page.width = PAGE_W
  page.height = PAGE_H
  const ctx = page.getContext('2d')
  ctx.fillStyle = '#f7f5f0'
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)
  const scale = Math.min(PAGE_W / src.width, PAGE_H / src.height)
  const dw = src.width * scale
  const dh = src.height * scale
  const dx = (PAGE_W - dw) / 2
  const dy = (PAGE_H - dh) / 2
  ctx.drawImage(src, dx, dy, dw, dh)
  return page
}

/**
 * Full PDF: cover (solid preview) + layers + materials.
 * Images are letterboxed onto A4 so aspect ratio is preserved.
 */
export async function exportPatternPdf(pattern, previewCanvas) {
  const cover = drawCoverWithPreview(pattern, previewCanvas)
  const layerPages = renderLayerPages(pattern).map(fitToA4Page)
  const materials = drawMaterialsPage(pattern)

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  })
  const pdfW = pdf.internal.pageSize.getWidth()
  const pdfH = pdf.internal.pageSize.getHeight()

  const addCanvas = (canvas, first) => {
    if (!first) pdf.addPage()
    // Canvas is already A4 aspect — still use exact page size
    const data = canvas.toDataURL('image/jpeg', 0.92)
    pdf.addImage(data, 'JPEG', 0, 0, pdfW, pdfH)
  }

  addCanvas(cover, true)
  for (const page of layerPages) addCanvas(page, false)
  addCanvas(materials, false)

  pdf.save('拼豆图纸全套.pdf')
}

/** Packed (non-exploded) isometric-ish preview of the whole model */
export function drawSolidPreviewCanvas(pattern) {
  const cell = 10
  const lift = 5
  const layers = pattern.layers
  const maxU = pattern.width
  const maxV = pattern.depth
  const isoW = (maxU + maxV) * cell
  const isoH = (maxU + maxV) * (cell * 0.5) + layers.length * lift + 80
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(Math.ceil(isoW + 120), 640)
  canvas.height = Math.max(Math.ceil(isoH + 80), 480)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#1a1a1a'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  const originX = canvas.width / 2
  const originY = canvas.height * 0.72

  const project = (u, v, layer) => {
    const x = (u - v) * cell * 0.866
    const y = (u + v) * cell * 0.5 - layer * lift
    return [originX + x, originY + y]
  }

  for (let li = 0; li < layers.length; li++) {
    const sorted = [...layers[li].cells].sort(
      (a, b) => a.u + a.v - (b.u + b.v),
    )
    for (const c of sorted) {
      const [px, py] = project(c.u, c.v, li)
      ctx.fillStyle = c.hex
      ctx.beginPath()
      ctx.moveTo(px, py - cell * 0.35)
      ctx.lineTo(px + cell * 0.55, py)
      ctx.lineTo(px, py + cell * 0.35)
      ctx.lineTo(px - cell * 0.55, py)
      ctx.closePath()
      ctx.fill()
    }
  }
  return canvas
}
