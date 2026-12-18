import {
  exportAllLayersPng,
  exportLayerPng,
  drawLayerToCanvas,
} from './pattern.js'
import { useEffect, useRef } from 'react'

/**
 * Right-side materials panel + layer preview + export controls.
 */
export function PatternPanel({
  pattern,
  layerIndex,
  onLayerIndex,
  patternMode,
  onPatternMode,
  onClose,
}) {
  const previewRef = useRef(null)
  const layer = pattern?.layers?.[layerIndex]

  useEffect(() => {
    const host = previewRef.current
    if (!host || !layer || !pattern) return
    host.innerHTML = ''
    const canvas = drawLayerToCanvas(layer, pattern, {
      cellSize: Math.max(
        12,
        Math.min(20, Math.floor(200 / Math.max(pattern.width, pattern.depth, 1))),
      ),
      showCodes: true,
      padding: 28,
    })
    canvas.style.width = '100%'
    canvas.style.height = 'auto'
    canvas.style.borderRadius = '6px'
    host.appendChild(canvas)
  }, [layer, pattern, layerIndex])

  if (!pattern) return null
  const { stats } = pattern

  return (
    <aside className="pattern-panel">
      <div className="pattern-panel-head">
        <h2 className="side-title">拼豆图纸</h2>
        <button type="button" className="toolbar-btn" onClick={onClose}>
          关闭
        </button>
      </div>

      <div className="toolbar-toggle pattern-mode-toggle">
        <button
          type="button"
          className={`toolbar-btn ${patternMode === 'layer' ? 'active' : ''}`}
          onClick={() => onPatternMode('layer')}
        >
          逐层预览
        </button>
        <button
          type="button"
          className={`toolbar-btn ${patternMode === 'explode' ? 'active' : ''}`}
          onClick={() => onPatternMode('explode')}
        >
          爆炸图
        </button>
      </div>

      {patternMode === 'layer' && (
        <div className="pattern-layer-nav">
          <button
            type="button"
            className="toolbar-btn"
            disabled={layerIndex <= 0}
            onClick={() => onLayerIndex(layerIndex - 1)}
          >
            上一层
          </button>
          <span>
            {layerIndex + 1} / {pattern.layers.length}
          </span>
          <button
            type="button"
            className="toolbar-btn"
            disabled={layerIndex >= pattern.layers.length - 1}
            onClick={() => onLayerIndex(layerIndex + 1)}
          >
            下一层
          </button>
        </div>
      )}

      <div className="pattern-preview" ref={previewRef} />

      <div className="pattern-export">
        <button
          type="button"
          className="toolbar-btn"
          disabled={!layer}
          onClick={() =>
            layer &&
            exportLayerPng(layer, pattern, `拼豆图纸-层${layerIndex + 1}.png`)
          }
        >
          导出本层 PNG
        </button>
        <button
          type="button"
          className="toolbar-btn primary"
          onClick={() => exportAllLayersPng(pattern)}
        >
          导出所有层
        </button>
      </div>

      <div className="stats-block">
        <h3 className="stats-title">材料统计</h3>
        <ul className="stats-list">
          <li>
            <span>总拼豆数量</span>
            <strong>{stats.totalBeads}</strong>
          </li>
          <li>
            <span>零件数量（层数）</span>
            <strong>{stats.layerCount}</strong>
          </li>
          <li>
            <span>尺寸 (X×Y×Z)</span>
            <strong>
              {stats.sizeMm.x} × {stats.sizeMm.y} × {stats.sizeMm.z} mm
            </strong>
          </li>
          <li>
            <span>拼豆品牌</span>
            <strong>{stats.brand}</strong>
          </li>
          <li>
            <span>拼豆直径</span>
            <strong>{stats.diameterMm} mm</strong>
          </li>
          <li>
            <span>颜色种类</span>
            <strong>{stats.colorCount}</strong>
          </li>
        </ul>

        <h4 className="stats-subtitle">按色号准备材料</h4>
        <div className="color-table">
          {stats.colors.map((c) => (
            <div key={c.code} className="color-row">
              <span
                className="color-swatch"
                style={{ background: c.hex }}
                title={c.hex}
              />
              <span className="color-code">{c.code}</span>
              <span className="color-name">{c.name}</span>
              <strong className="color-count">{c.count}</strong>
            </div>
          ))}
        </div>
      </div>
    </aside>
  )
}

/** Bottom-right explode gap slider */
export function ExplodeSlider({ value, onChange, visible }) {
  if (!visible) return null
  return (
    <div className="explode-slider">
      <label>
        <span>展开零件 {value.toFixed(1)}</span>
        <input
          type="range"
          min={0}
          max={8}
          step={0.1}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      </label>
      <p className="explode-hint">拖动可拉开各层 · 黄色小棍为定位支撑</p>
    </div>
  )
}
