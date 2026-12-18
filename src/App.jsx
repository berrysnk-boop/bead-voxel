import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls, useGLTF, Center, Bounds } from '@react-three/drei'
import * as THREE from 'three'
import { voxelizeObject, estimateStatsFromScene } from './voxelize.js'
import { imageToModel } from './tripo.js'
import {
  buildPatternFromVoxels,
  clonePattern,
  computeVoxelStats,
} from './pattern.js'
import { PatternScene } from './PatternScene.jsx'
import { BlueprintEditor } from './BlueprintEditor.jsx'
import {
  exportPatternPdf,
  drawSolidPreviewCanvas,
  exportSingleLayer,
} from './exportDocs.js'
import {
  IconModel,
  IconVoxel,
  IconExplode,
  IconBlueprint,
  IconKey,
  IconChevron,
} from './icons.jsx'
import './App.css'

const DEFAULT_MODEL_URL =
  'https://cdn.jsdelivr.net/gh/KhronosGroup/glTF-Sample-Models@master/2.0/Duck/glTF-Binary/Duck.glb'

const API_KEY_STORAGE = 'tripo_api_key'

function SceneContent({ url, sceneRef, viewMode, voxels }) {
  const { scene } = useGLTF(url)
  useLayoutEffect(() => {
    sceneRef.current = scene
  }, [scene, sceneRef])

  return (
    <Bounds
      key={`${viewMode}-${voxels?.count ?? 0}`}
      fit
      clip
      observe
      margin={1.4}
    >
      <Center>
        {viewMode === 'model' && <primitive object={scene} />}
        {viewMode === 'voxels' && voxels && <VoxelMesh data={voxels} />}
      </Center>
    </Bounds>
  )
}

function VoxelMesh({ data }) {
  const meshRef = useRef()
  const { positions, colors, voxelSize, count } = data
  const cubeSize = voxelSize * 0.97

  useLayoutEffect(() => {
    const mesh = meshRef.current
    if (!mesh || count === 0) return
    const dummy = new THREE.Object3D()
    const color = new THREE.Color()
    for (let i = 0; i < count; i++) {
      dummy.position.set(
        positions[i * 3],
        positions[i * 3 + 1],
        positions[i * 3 + 2],
      )
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      color.setRGB(
        colors[i * 3],
        colors[i * 3 + 1],
        colors[i * 3 + 2],
        THREE.SRGBColorSpace,
      )
      mesh.setColorAt(i, color)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }, [positions, colors, count])

  if (count === 0) return null
  return (
    <instancedMesh key={count} ref={meshRef} args={[null, null, count]}>
      <boxGeometry args={[cubeSize, cubeSize, cubeSize]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  )
}

function App() {
  const sceneRef = useRef(null)
  const fileInputRef = useRef(null)
  const glbInputRef = useRef(null)
  const modelUrlRef = useRef(DEFAULT_MODEL_URL)
  const panelRef = useRef(null)
  const voxelsRef = useRef(null)
  const resTimerRef = useRef(null)

  const [modelUrl, setModelUrl] = useState(DEFAULT_MODEL_URL)
  const [resolution, setResolution] = useState(32)
  const [viewMode, setViewMode] = useState('model')
  const [voxels, setVoxels] = useState(null)
  const [voxelStats, setVoxelStats] = useState(null)
  const [liveStats, setLiveStats] = useState(null)
  const [processing, setProcessing] = useState(false)
  const [canSaveModel, setCanSaveModel] = useState(false)

  const [sliceAxis, setSliceAxis] = useState('y')
  const [axisConfirmed, setAxisConfirmed] = useState(false)
  const [explodeGap, setExplodeGap] = useState(2.2)
  const [explodePattern, setExplodePattern] = useState(null)
  const [maxColors, setMaxColors] = useState(0)
  const [colorBudget, setColorBudget] = useState(24)

  const [pattern, setPattern] = useState(null)
  const [patternOriginal, setPatternOriginal] = useState(null)
  const [layerIndex, setLayerIndex] = useState(0)
  const [showBlueprint, setShowBlueprint] = useState(false)

  // Which nav popover is open: model | voxels | explode | pattern | null
  const [openPanel, setOpenPanel] = useState(null)
  const [apiOpen, setApiOpen] = useState(false)
  const [apiKey, setApiKey] = useState(
    () => localStorage.getItem(API_KEY_STORAGE) || '',
  )
  const [previewUrl, setPreviewUrl] = useState(null)
  const [dragOver, setDragOver] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [genStatus, setGenStatus] = useState('')
  const [genError, setGenError] = useState('')

  useEffect(() => {
    modelUrlRef.current = modelUrl
  }, [modelUrl])

  useEffect(() => {
    voxelsRef.current = voxels
  }, [voxels])

  useEffect(() => {
    const cleaned = apiKey.trim()
    if (cleaned) localStorage.setItem(API_KEY_STORAGE, cleaned)
    else localStorage.removeItem(API_KEY_STORAGE)
  }, [apiKey])

  useEffect(() => {
    return () => {
      const url = modelUrlRef.current
      if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
      if (resTimerRef.current) clearTimeout(resTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!openPanel) return
    const onDown = (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target)) {
        setOpenPanel(null)
      }
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setOpenPanel(null)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [openPanel])

  /** Resolution slider → instant estimate + debounced accurate voxel stats */
  useEffect(() => {
    const scene = sceneRef.current
    if (!scene) return

    try {
      setLiveStats(estimateStatsFromScene(scene, resolution, voxelsRef.current))
    } catch {
      /* ignore */
    }

    if (resTimerRef.current) clearTimeout(resTimerRef.current)
    resTimerRef.current = setTimeout(() => {
      if (!sceneRef.current || processing || generating) return
      try {
        const result = voxelizeObject(sceneRef.current, resolution)
        const stats = computeVoxelStats(result)
        setLiveStats(stats)
        if (!maxColors || maxColors <= 0) {
          setColorBudget(Math.max(4, Math.min(64, stats.colorCount || 24)))
        }
      } catch (err) {
        console.error(err)
      }
    }, 280)

    return () => {
      if (resTimerRef.current) clearTimeout(resTimerRef.current)
    }
    // intentionally not depending on voxels / processing to avoid loops
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolution, modelUrl])

  const swapModel = (nextUrl, { savable = false } = {}) => {
    const prev = modelUrlRef.current
    try {
      if (prev && prev !== DEFAULT_MODEL_URL) useGLTF.clear(prev)
    } catch {
      /* ignore */
    }
    if (prev?.startsWith('blob:') && prev !== nextUrl) URL.revokeObjectURL(prev)
    setVoxels(null)
    setVoxelStats(null)
    setLiveStats(null)
    setExplodePattern(null)
    setPattern(null)
    setPatternOriginal(null)
    setAxisConfirmed(false)
    setShowBlueprint(false)
    setMaxColors(0)
    setCanSaveModel(savable)
    setViewMode('model')
    setModelUrl(nextUrl)
  }

  const togglePanel = (id, alsoView) => {
    setOpenPanel((cur) => (cur === id ? null : id))
    if (alsoView) setViewMode(alsoView)
  }

  const handleVoxelize = () => {
    if (!sceneRef.current || processing || generating) return
    setProcessing(true)
    setTimeout(() => {
      try {
        const result = voxelizeObject(sceneRef.current, resolution)
        const stats = computeVoxelStats(result)
        setVoxels(result)
        setVoxelStats(stats)
        setLiveStats(stats)
        setColorBudget(Math.max(4, Math.min(64, stats.colorCount || 24)))
        setMaxColors(0)
        setExplodePattern(null)
        setPattern(null)
        setPatternOriginal(null)
        setAxisConfirmed(false)
        setShowBlueprint(false)
        setViewMode('voxels')
        setOpenPanel(null)
      } catch (err) {
        console.error(err)
        alert('体素化失败')
      } finally {
        setProcessing(false)
      }
    }, 40)
  }

  const buildExplode = (axis, colorLimit) => {
    if (!voxels) return
    setSliceAxis(axis)
    setProcessing(true)
    setTimeout(() => {
      try {
        const limit = colorLimit > 0 ? colorLimit : 0
        const result = buildPatternFromVoxels(voxels, axis, {
          maxColors: limit,
        })
        setExplodePattern(result)
        setMaxColors(limit)
        setAxisConfirmed(true)
        setPattern(null)
        setPatternOriginal(null)
        setShowBlueprint(false)
        setExplodeGap(2.2)
        setViewMode('explode')
      } catch (err) {
        console.error(err)
        alert('生成爆炸图失败')
      } finally {
        setProcessing(false)
      }
    }, 40)
  }

  const applyColorBudget = () => {
    if (!voxels) return
    buildExplode(sliceAxis, colorBudget)
  }

  // Refresh live stats when opening voxels panel (scene may finish loading late)
  useEffect(() => {
    if (openPanel !== 'voxels' || !sceneRef.current) return
    try {
      setLiveStats(
        estimateStatsFromScene(sceneRef.current, resolution, voxelsRef.current),
      )
    } catch {
      /* ignore */
    }
  }, [openPanel, resolution])

  const handleBuildPattern = () => {
    if (!voxels || !axisConfirmed) {
      alert('请先在「爆炸」中选择轴向并生成爆炸图')
      return
    }
    setProcessing(true)
    setTimeout(() => {
      try {
        const result = buildPatternFromVoxels(voxels, sliceAxis, {
          maxColors: maxColors || 0,
        })
        setPattern(result)
        setPatternOriginal(clonePattern(result))
        setLayerIndex(0)
        setShowBlueprint(true)
        setViewMode('pattern')
        setOpenPanel(null)
      } catch (err) {
        console.error(err)
        alert('生成图纸失败')
      } finally {
        setProcessing(false)
      }
    }, 40)
  }

  const handleSaveModel = async () => {
    try {
      const res = await fetch(modelUrl)
      const blob = await res.blob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = 'bead-model.glb'
      a.click()
      URL.revokeObjectURL(a.href)
    } catch (err) {
      console.error(err)
      alert('保存模型失败')
    }
  }

  const acceptGlbFile = (file) => {
    if (!file) return
    const ok =
      /\.(glb|gltf)$/i.test(file.name) ||
      file.type === 'model/gltf-binary' ||
      file.type === 'model/gltf+json'
    if (!ok) return alert('请选择 .glb / .gltf 文件')
    const url = URL.createObjectURL(file)
    swapModel(url, { savable: true })
    setGenStatus('已加载本地模型')
    setGenError('')
  }

  const handleExportPdf = async () => {
    if (!pattern) return
    const preview = drawSolidPreviewCanvas(pattern)
    await exportPatternPdf(pattern, preview)
  }

  const acceptImageFile = (file) => {
    if (!file) return
    const ok =
      /image\/(jpeg|png|webp)/.test(file.type) ||
      /\.(jpe?g|png|webp)$/i.test(file.name)
    if (!ok) return alert('请上传 JPG / PNG / WebP')
    if (file.size > 20 * 1024 * 1024) return alert('图片不能超过 20MB')
    setGenError('')
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setPreviewUrl(URL.createObjectURL(file))
    if (fileInputRef.current) {
      const dt = new DataTransfer()
      dt.items.add(file)
      fileInputRef.current.files = dt.files
    }
  }

  const handleGenerate = async () => {
    if (generating || processing) return
    const file = fileInputRef.current?.files?.[0]
    if (!file) return alert('请先上传一张图片')
    if (!apiKey.trim()) return alert('请先在下方填写 API Key')
    setGenerating(true)
    setGenError('')
    setGenStatus('准备中…')
    try {
      const { objectUrl } = await imageToModel(apiKey, file, (info) => {
        setGenStatus(info.message || '生成中…')
      })
      swapModel(objectUrl, { savable: true })
      setGenStatus('生成完成')
      setOpenPanel('model')
    } catch (err) {
      console.error(err)
      setGenError(err.message || String(err))
      setGenStatus('')
    } finally {
      setGenerating(false)
    }
  }

  const busy = processing || generating
  const activePattern =
    viewMode === 'explode'
      ? explodePattern
      : viewMode === 'pattern'
        ? pattern
        : null

  // While tweaking resolution, prefer live preview; else committed pattern/explode
  const stats =
    openPanel === 'voxels' || (!pattern && !explodePattern)
      ? liveStats || voxelStats || pattern?.stats || explodePattern?.stats
      : pattern?.stats || explodePattern?.stats || liveStats || voxelStats

  return (
    <div className="app-shell">
      <aside className="sidebar" ref={panelRef}>
        <div className="sidebar-scroll">
          <div className="brand">
            <span className="brand-mark" />
            Bead Voxel
          </div>

          <div className="nav-section">
            <NavBtn
              active={viewMode === 'model' || openPanel === 'model'}
              label="模型"
              icon={<IconModel />}
              onClick={() => togglePanel('model', 'model')}
            />
            <NavBtn
              active={viewMode === 'voxels' || openPanel === 'voxels'}
              label="体素"
              icon={<IconVoxel />}
              onClick={() =>
                togglePanel('voxels', voxels ? 'voxels' : viewMode)
              }
            />
            <NavBtn
              active={viewMode === 'explode' || openPanel === 'explode'}
              label="爆炸"
              icon={<IconExplode />}
              onClick={() =>
                togglePanel(
                  'explode',
                  explodePattern ? 'explode' : viewMode,
                )
              }
            />
            <NavBtn
              active={viewMode === 'pattern' || openPanel === 'pattern'}
              label="图纸"
              icon={<IconBlueprint />}
              onClick={() => {
                togglePanel('pattern', pattern ? 'pattern' : viewMode)
                if (pattern) setShowBlueprint(true)
              }}
            />
          </div>

          {openPanel === 'model' && (
            <div className="pop-panel">
              <div className="side-block-title">照片转 3D</div>
              <div
                className={`dropzone sm ${dragOver ? 'dragover' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragOver(true)
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDragOver(false)
                  acceptImageFile(e.dataTransfer.files?.[0])
                }}
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  hidden
                  onChange={(e) => acceptImageFile(e.target.files?.[0])}
                />
                {previewUrl ? (
                  <img src={previewUrl} alt="" className="dropzone-preview" />
                ) : (
                  <span>上传图片</span>
                )}
              </div>
              <button
                type="button"
                className="flow-btn primary"
                disabled={busy}
                onClick={handleGenerate}
              >
                {generating ? '生成中…' : '生成模型'}
              </button>
              {canSaveModel && (
                <button
                  type="button"
                  className="flow-btn"
                  onClick={handleSaveModel}
                >
                  保存模型
                </button>
              )}
              <button
                type="button"
                className="flow-btn"
                onClick={() => glbInputRef.current?.click()}
              >
                加载本地 GLB
              </button>
              <input
                ref={glbInputRef}
                type="file"
                accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
                hidden
                onChange={(e) => acceptGlbFile(e.target.files?.[0])}
              />
              {genStatus && !generating && (
                <p className="side-status ok">{genStatus}</p>
              )}
              {genError && <p className="side-status err">{genError}</p>}
              <p className="panel-hint">API Key 在左侧栏最下方</p>
            </div>
          )}

          {openPanel === 'voxels' && (
            <div className="pop-panel">
              <div className="side-block-title">体素化</div>
              <label className="res-field">
                <span>分辨率 {resolution}</span>
                <input
                  type="range"
                  min={16}
                  max={64}
                  value={resolution}
                  disabled={busy}
                  onChange={(e) => setResolution(Number(e.target.value))}
                />
              </label>
              <p className="panel-hint">
                拖动滑块时，下方材料统计会实时更新
              </p>
              <button
                type="button"
                className="flow-btn primary"
                disabled={busy}
                onClick={handleVoxelize}
              >
                开始体素化
              </button>
              {voxels && (
                <button
                  type="button"
                  className="flow-btn"
                  onClick={() => {
                    setViewMode('voxels')
                    setOpenPanel(null)
                  }}
                >
                  查看体素模型
                </button>
              )}
            </div>
          )}

          {openPanel === 'explode' && (
            <div className="pop-panel">
              <div className="side-block-title">爆炸图 · 选择轴向</div>
              {!voxels && <p className="panel-hint">请先完成体素化</p>}
              <div className="axis-choices compact">
                {['x', 'y', 'z'].map((ax) => (
                  <button
                    key={ax}
                    type="button"
                    className={`axis-btn ${sliceAxis === ax ? 'active' : ''}`}
                    disabled={!voxels || busy}
                    onClick={() => setSliceAxis(ax)}
                  >
                    {ax.toUpperCase()}
                  </button>
                ))}
              </div>
              <label className="res-field">
                <span>整体豆子颜色数量 {colorBudget}</span>
                <input
                  type="range"
                  min={4}
                  max={64}
                  value={colorBudget || 24}
                  disabled={!voxels || busy}
                  onChange={(e) => {
                    const n = Number(e.target.value)
                    setColorBudget(n)
                    setMaxColors(n)
                  }}
                />
              </label>
              <p className="panel-hint">
                备选：降低颜色数可合并取色杂色。首次可不限色，调滑块后点「应用颜色数」
              </p>
              <button
                type="button"
                className="flow-btn primary"
                disabled={!voxels || busy}
                onClick={() => {
                  setMaxColors(0)
                  buildExplode(sliceAxis, 0)
                  setOpenPanel(null)
                }}
              >
                生成爆炸图
              </button>
              <button
                type="button"
                className="flow-btn"
                disabled={!voxels || busy}
                onClick={() => {
                  applyColorBudget()
                  setOpenPanel(null)
                }}
              >
                应用颜色数并生成
              </button>
              {axisConfirmed && (
                <p className="axis-tag">
                  当前轴：{sliceAxis.toUpperCase()}
                  {maxColors ? ` · 限色 ${maxColors}` : ''}
                </p>
              )}
              {explodePattern && (
                <button
                  type="button"
                  className="flow-btn"
                  onClick={() => {
                    setViewMode('explode')
                    setOpenPanel(null)
                  }}
                >
                  查看爆炸图
                </button>
              )}
            </div>
          )}

          {openPanel === 'pattern' && (
            <div className="pop-panel">
              <div className="side-block-title">拼豆图纸</div>
              {!axisConfirmed && (
                <p className="panel-hint">请先生成爆炸图并确认轴向</p>
              )}
              <button
                type="button"
                className="flow-btn primary"
                disabled={!axisConfirmed || busy}
                onClick={handleBuildPattern}
              >
                生成图纸
              </button>
              {pattern && (
                <>
                  <div className="export-row">
                    <button
                      type="button"
                      className="flow-btn"
                      onClick={() =>
                        exportSingleLayer(
                          pattern.layers[layerIndex],
                          pattern,
                        )
                      }
                    >
                      单张 PNG
                    </button>
                    <button
                      type="button"
                      className="flow-btn primary"
                      onClick={handleExportPdf}
                    >
                      整套 PDF
                    </button>
                  </div>
                  <button
                    type="button"
                    className="flow-btn"
                    onClick={() => {
                      setViewMode('pattern')
                      setShowBlueprint(true)
                      setOpenPanel(null)
                    }}
                  >
                    打开图纸编辑
                  </button>
                </>
              )}
            </div>
          )}

          {stats && (
            <div className="side-block stats-side">
              <div className="side-block-title">
                材料统计 · MARD
                {liveStats?.estimated &&
                  !pattern &&
                  !explodePattern &&
                  !voxelStats && (
                    <span className="stats-badge">预估</span>
                  )}
              </div>
              <ul className="stats-list">
                <li>
                  <span>总拼豆</span>
                  <strong>{stats.totalBeads}</strong>
                </li>
                <li>
                  <span>零件(层)</span>
                  <strong>
                    {pattern?.stats?.layerCount ??
                      explodePattern?.stats?.layerCount ??
                      stats.layerCount}
                  </strong>
                </li>
                <li>
                  <span>尺寸 mm</span>
                  <strong>
                    {stats.sizeMm.x}×{stats.sizeMm.y}×{stats.sizeMm.z}
                  </strong>
                </li>
                <li>
                  <span>直径</span>
                  <strong>2.6 mm</strong>
                </li>
                <li>
                  <span>颜色数</span>
                  <strong>{stats.colorCount || '—'}</strong>
                </li>
              </ul>
              {stats.colors?.length > 0 && (
                <div className="color-table compact">
                  {stats.colors.slice(0, 40).map((c) => (
                    <div key={c.code} className="color-row">
                      <span
                        className="color-swatch"
                        style={{ background: c.hex }}
                      />
                      <span className="color-code">{c.code}</span>
                      <strong className="color-count">{c.count}</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="side-block api-block api-dock">
          <button
            type="button"
            className="collapse-toggle"
            onClick={() => setApiOpen((v) => !v)}
          >
            <span className="collapse-left">
              <IconKey />
              API Key
            </span>
            <IconChevron up={apiOpen} />
          </button>
          {apiOpen && (
            <div className="api-box">
              <input
                type="password"
                className="field-input"
                placeholder="tsk_ API Key"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                disabled={generating}
              />
              <p className="panel-hint">仅中国区 Tripo Key，默认收起</p>
            </div>
          )}
        </div>
      </aside>

      <main className="stage">
        <div
          className={`viewport ${
            showBlueprint && viewMode === 'pattern' ? 'split' : ''
          }`}
        >
          <div className="viewport-3d">
            <Canvas camera={{ position: [0, 0, 4], fov: 45 }}>
              <color attach="background" args={['#12151a']} />
              <ambientLight intensity={0.75} />
              <directionalLight position={[5, 8, 5]} intensity={1.1} />
              {(viewMode === 'explode' || viewMode === 'pattern') &&
              activePattern ? (
                <PatternScene
                  pattern={activePattern}
                  mode={
                    viewMode === 'pattern' && showBlueprint
                      ? 'layer'
                      : 'explode'
                  }
                  layerIndex={layerIndex}
                  explodeGap={
                    viewMode === 'pattern' && showBlueprint ? 0 : explodeGap
                  }
                />
              ) : (
                <Suspense fallback={null} key={modelUrl}>
                  <SceneContent
                    url={modelUrl}
                    sceneRef={sceneRef}
                    viewMode={viewMode === 'voxels' ? 'voxels' : 'model'}
                    voxels={voxels}
                  />
                </Suspense>
              )}
              <OrbitControls
                makeDefault
                enablePan={false}
                enableDamping
                dampingFactor={0.08}
                minDistance={1}
                maxDistance={28}
              />
            </Canvas>

            {viewMode === 'explode' && activePattern && (
              <div className="explode-slider">
                <label>
                  <span>展开零件 {explodeGap.toFixed(1)}</span>
                  <input
                    type="range"
                    min={0}
                    max={8}
                    step={0.1}
                    value={explodeGap}
                    onChange={(e) => setExplodeGap(Number(e.target.value))}
                  />
                </label>
                <p className="explode-hint">黄色小棍 = 定位支撑</p>
              </div>
            )}
          </div>

          {viewMode === 'pattern' && pattern && showBlueprint && (
            <div className="viewport-2d">
              <BlueprintEditor
                pattern={pattern}
                layerIndex={layerIndex}
                onLayerIndex={setLayerIndex}
                onPatternChange={setPattern}
                originalPattern={patternOriginal}
                onReset={(p) => setPattern(p)}
              />
            </div>
          )}
        </div>
      </main>

      {(processing || generating) && (
        <div className="loader-overlay solid">
          {generating ? genStatus || '生成中…' : '处理中…'}
        </div>
      )}
    </div>
  )
}

function NavBtn({ active, label, icon, onClick, disabled }) {
  return (
    <button
      type="button"
      className={`nav-item ${active ? 'active' : ''}`}
      onClick={onClick}
      disabled={disabled}
      title={label}
    >
      <span className="nav-ico">{icon}</span>
      <span>{label}</span>
    </button>
  )
}

useGLTF.preload(DEFAULT_MODEL_URL)

export default App
