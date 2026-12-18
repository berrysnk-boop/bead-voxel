import { useEffect, useRef, useState } from 'react'
import { MARD_COLORS } from './mardPalette.js'
import {
  drawLayerToCanvas,
  ROD_MARK_COLOR,
  recomputePatternStats,
} from './pattern.js'
import { exportSingleLayer } from './exportDocs.js'
import {
  IconPan,
  IconPaint,
  IconAdd,
  IconErase,
  IconReset,
  IconDownload,
  IconRod,
  IconBatch,
  IconPrev,
  IconNext,
} from './icons.jsx'

/**
 * Interactive layer chart: zoom/pan, paint/erase/add, rod toggle, batch recolor.
 */
export function BlueprintEditor({
  pattern,
  layerIndex,
  onPatternChange,
  onLayerIndex,
  originalPattern,
  onReset,
}) {
  const viewportRef = useRef(null)
  const [scale, setScale] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const dragRef = useRef(null)
  // pan | paint | erase | add | rod | batch
  const [tool, setTool] = useState('paint')
  const [paintCode, setPaintColor] = useState(MARD_COLORS[0]?.code || 'H7')
  const [canvasVersion, setCanvasVersion] = useState(0)

  const layer = pattern?.layers?.[layerIndex]
  const paintColor =
    MARD_COLORS.find((c) => c.code === paintCode) || MARD_COLORS[0]

  const redrawKey = `${layerIndex}-${canvasVersion}-${pattern?.rods?.length}-${pattern?.layers?.[layerIndex]?.cells?.length}`

  useEffect(() => {
    const host = viewportRef.current?.querySelector('.bp-canvas-host')
    if (!host || !layer || !pattern) return
    host.innerHTML = ''
    const canvas = drawLayerToCanvas(layer, pattern, {
      cellSize: 36,
      legendWidth: 200,
    })
    canvas.style.display = 'block'
    host.appendChild(canvas)
  }, [layer, pattern, redrawKey])

  const onWheel = (e) => {
    e.preventDefault()
    const delta = e.deltaY > 0 ? 0.9 : 1.1
    setScale((s) => Math.min(4, Math.max(0.35, s * delta)))
  }

  const onPointerDown = (e) => {
    const forcePan =
      tool === 'pan' || e.button === 1 || e.button === 2 || e.altKey
    dragRef.current = {
      mode: forcePan ? 'pan' : 'maybe',
      x: e.clientX,
      y: e.clientY,
      ox: offset.x,
      oy: offset.y,
      moved: false,
    }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const onPointerMove = (e) => {
    const d = dragRef.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (d.mode === 'maybe' && (Math.abs(dx) > 5 || Math.abs(dy) > 5)) {
      d.mode = 'pan'
      d.moved = true
    }
    if (d.mode === 'pan') {
      d.moved = true
      setOffset({ x: d.ox + dx, y: d.oy + dy })
    }
  }

  const onPointerUp = (e) => {
    const d = dragRef.current
    dragRef.current = null
    if (!d) return
    if (d.mode === 'maybe' && !d.moved && tool !== 'pan') {
      handleEditClick(e)
    }
  }

  const cellAtEvent = (e) => {
    const canvas = viewportRef.current?.querySelector('canvas')
    if (!canvas || !layer) return null
    const rect = canvas.getBoundingClientRect()
    const scaleX = canvas.width / rect.width
    const scaleY = canvas.height / rect.height
    const cx = (e.clientX - rect.left) * scaleX
    const cy = (e.clientY - rect.top) * scaleY
    const padding = 48
    const titleH = 40
    const cellSize = 36
    const u = Math.floor((cx - padding) / cellSize)
    const v = Math.floor((cy - (padding + titleH)) / cellSize)
    if (u < 0 || v < 0 || u >= pattern.width || v >= pattern.depth) return null
    return { u, v }
  }

  const handleEditClick = (e) => {
    const pos = cellAtEvent(e)
    if (!pos) return
    const { u, v } = pos
    const next = structuredClone(pattern)

    if (tool === 'rod') {
      toggleRodAt(next, u, v, layerIndex)
      onPatternChange(next)
      setCanvasVersion((n) => n + 1)
      return
    }

    if (tool === 'batch') {
      const cells = next.layers[layerIndex].cells
      const hit = cells.find((c) => c.u === u && c.v === v)
      if (!hit) return
      const fromCode = hit.code
      applyBatchRecolor(next, fromCode, paintColor)
      recomputePatternStats(next)
      onPatternChange(next)
      setCanvasVersion((n) => n + 1)
      return
    }

    const cells = next.layers[layerIndex].cells
    const idx = cells.findIndex((c) => c.u === u && c.v === v)

    if (tool === 'erase') {
      if (idx >= 0) cells.splice(idx, 1)
    } else if (tool === 'paint' || tool === 'add') {
      const bead = {
        u,
        v,
        x: u,
        z: v,
        ix: cells[idx]?.ix,
        iy: cells[idx]?.iy,
        iz: cells[idx]?.iz,
        code: paintColor.code,
        name: paintColor.name,
        hex: paintColor.hex,
        r: paintColor.r / 255,
        g: paintColor.g / 255,
        b: paintColor.b / 255,
      }
      // Keep / invent world coords for new beads on this layer
      if (bead.ix == null) {
        const axis = next.axis || 'y'
        const axisIndex = next.layers[layerIndex].axisIndex ?? layerIndex
        if (axis === 'x') {
          bead.ix = axisIndex
          bead.iy = v
          bead.iz = u
        } else if (axis === 'z') {
          bead.ix = u
          bead.iy = v
          bead.iz = axisIndex
        } else {
          bead.ix = u
          bead.iy = axisIndex
          bead.iz = v
        }
      }
      if (idx >= 0) cells[idx] = { ...cells[idx], ...bead }
      else cells.push(bead)
    }

    next.layers[layerIndex].cells = cells
    recomputePatternStats(next)
    onPatternChange(next)
    setCanvasVersion((n) => n + 1)
  }

  if (!pattern || !layer) return null

  const toolLabel = {
    pan: '拖动',
    paint: '涂色',
    add: '添加珠子',
    erase: '删除珠子',
    rod: '定位棍框线',
    batch: '批量改同色',
  }[tool]

  return (
    <div className="blueprint-editor">
      <div className="bp-toolbar">
        <div className="bp-tools">
          <ToolBtn active={tool === 'pan'} title="拖动" onClick={() => setTool('pan')}>
            <IconPan />
          </ToolBtn>
          <ToolBtn active={tool === 'paint'} title="改色" onClick={() => setTool('paint')}>
            <IconPaint />
          </ToolBtn>
          <ToolBtn active={tool === 'add'} title="增加珠子" onClick={() => setTool('add')}>
            <IconAdd />
          </ToolBtn>
          <ToolBtn active={tool === 'erase'} title="删除珠子" onClick={() => setTool('erase')}>
            <IconErase />
          </ToolBtn>
          <ToolBtn
            active={tool === 'rod'}
            title="删除/添加定位棍框线"
            onClick={() => setTool('rod')}
          >
            <IconRod />
          </ToolBtn>
          <ToolBtn
            active={tool === 'batch'}
            title="批量修改同色号"
            onClick={() => setTool('batch')}
          >
            <IconBatch />
          </ToolBtn>
          <ToolBtn
            title="一键重置"
            onClick={() => {
              if (originalPattern) {
                onReset(structuredClone(originalPattern))
                setCanvasVersion((n) => n + 1)
                setScale(1)
                setOffset({ x: 0, y: 0 })
              }
            }}
          >
            <IconReset />
          </ToolBtn>
          <ToolBtn
            title="导出本层 PNG"
            onClick={() => exportSingleLayer(layer, pattern)}
          >
            <IconDownload />
          </ToolBtn>
        </div>

        <div className="bp-layer-nav">
          <ToolBtn
            title="上一层"
            disabled={layerIndex <= 0}
            onClick={() => onLayerIndex(layerIndex - 1)}
          >
            <IconPrev />
          </ToolBtn>
          <span className="bp-layer-label">
            {layerIndex + 1}/{pattern.layers.length}
          </span>
          <ToolBtn
            title="下一层"
            disabled={layerIndex >= pattern.layers.length - 1}
            onClick={() => onLayerIndex(layerIndex + 1)}
          >
            <IconNext />
          </ToolBtn>
        </div>

        <label className="bp-color-pick">
          <span className="color-swatch" style={{ background: paintColor.hex }} />
          <select
            value={paintCode}
            onChange={(e) => setPaintColor(e.target.value)}
          >
            {MARD_COLORS.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div
        className="bp-viewport"
        ref={viewportRef}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div
          className="bp-canvas-host"
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
            transformOrigin: 'center center',
          }}
        />
      </div>
      <p className="bp-hint">
        滚轮缩放 · 拖动平移 · 粉框({ROD_MARK_COLOR})定位棍 · 当前：{toolLabel}
        {tool === 'batch' ? '（点一颗珠 → 全部同色改为所选色号）' : ''}
        {tool === 'rod' ? '（点击格子切换定位棍）' : ''}
      </p>
    </div>
  )
}

function ToolBtn({ active, title, onClick, disabled, children }) {
  return (
    <button
      type="button"
      className={`icon-btn ${active ? 'active' : ''}`}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function toggleRodAt(pattern, u, v, layerIndex) {
  if (!pattern.rods) pattern.rods = []
  const existing = pattern.rods.findIndex(
    (r) =>
      r.u === u &&
      r.v === v &&
      (r.fromLayer === layerIndex || r.toLayer === layerIndex),
  )
  if (existing >= 0) {
    pattern.rods.splice(existing, 1)
    return
  }
  if (pattern.layers.length < 2) return
  const fromLayer = layerIndex > 0 ? layerIndex - 1 : 0
  const toLayer = layerIndex > 0 ? layerIndex : 1
  pattern.rods.push({
    u,
    v,
    x: u,
    z: v,
    fromLayer,
    toLayer,
  })
}

function applyBatchRecolor(pattern, fromCode, paintColor) {
  for (const layer of pattern.layers) {
    for (const cell of layer.cells) {
      if (cell.code !== fromCode) continue
      cell.code = paintColor.code
      cell.name = paintColor.name
      cell.hex = paintColor.hex
      cell.r = paintColor.r / 255
      cell.g = paintColor.g / 255
      cell.b = paintColor.b / 255
    }
  }
}
