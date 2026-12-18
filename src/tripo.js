/**
 * Tripo3D API helpers (China region / v3).
 * Temporary: call Tripo through the public CORS proxy because
 * Vercel Rewrite returns 502 on file upload.
 * /api/tripo/files → https://corsproxy.io/?https://openapi.tripo3d.com/v3/files
 */

const API_BASE = 'https://corsproxy.io/?https://openapi.tripo3d.com/v3'
const DEFAULT_MODEL = 'v3.1-20260211'

function sanitizeApiKey(raw) {
  let key = String(raw ?? '')
  key = key.replace(/^\uFEFF/, '')
  key = key.replace(/[\u200B-\u200D\uFEFF]/g, '')
  key = key.trim()
  if (/^bearer\s+/i.test(key)) key = key.replace(/^bearer\s+/i, '').trim()
  return key
}

function authHeaders(apiKey, extra = {}) {
  return {
    Authorization: `Bearer ${sanitizeApiKey(apiKey)}`,
    ...extra,
  }
}

async function readJson(response) {
  const text = await response.text()
  let json
  try {
    json = text ? JSON.parse(text) : {}
  } catch {
    const hint = text.slice(0, 80).replace(/\s+/g, ' ')
    throw new Error(
      `Tripo 代理返回了非 JSON（HTTP ${response.status}）。请确认已部署根目录 vercel.json。片段：${hint || '(空)'}`,
    )
  }
  if (!response.ok) {
    const msg =
      json?.message ||
      json?.data?.message ||
      json?.error ||
      `HTTP ${response.status}`
    throw new Error(`Tripo 请求失败：${msg}`)
  }
  if (typeof json.code === 'number' && json.code !== 0) {
    const msg = json.message || json.data?.message || `code ${json.code}`
    throw new Error(`Tripo 错误：${msg}`)
  }
  return json
}

/** Upload image → file_token */
export async function uploadImage(apiKey, file) {
  const form = new FormData()
  form.append('file', file, file.name || 'upload.png')

  const response = await fetch(`${API_BASE}/files`, {
    method: 'POST',
    headers: authHeaders(apiKey),
    body: form,
  })

  const json = await readJson(response)
  const token = json?.data?.file_token
  if (!token) throw new Error('上传成功但未返回 file_token')
  return token
}

/** Create image → 3D task */
export async function createImageToModelTask(apiKey, fileToken) {
  const response = await fetch(`${API_BASE}/generation/image-to-model`, {
    method: 'POST',
    headers: authHeaders(apiKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      input: fileToken,
      model: DEFAULT_MODEL,
      texture: true,
      pbr: true,
    }),
  })

  const json = await readJson(response)
  const taskId = json?.data?.task_id
  if (!taskId) throw new Error('创建任务成功但未返回 task_id')
  return taskId
}

/** Query task once */
export async function getTask(apiKey, taskId) {
  const response = await fetch(`${API_BASE}/tasks/${taskId}`, {
    method: 'GET',
    headers: authHeaders(apiKey),
  })
  const json = await readJson(response)
  return json.data
}

const FAILED = new Set(['failed', 'cancelled', 'banned', 'expired'])

/** Poll until success / failure / timeout */
export async function pollTask(apiKey, taskId, onProgress, options = {}) {
  const intervalMs = options.intervalMs ?? 2000
  const timeoutMs = options.timeoutMs ?? 5 * 60 * 1000
  const started = Date.now()

  while (Date.now() - started < timeoutMs) {
    const task = await getTask(apiKey, taskId)
    const status = task.status
    const progress = typeof task.progress === 'number' ? task.progress : 0

    onProgress?.({ status, progress, task })

    if (status === 'success') return task
    if (FAILED.has(status)) {
      const detail =
        task.error_message || task.error_code || task.message || status
      throw new Error(`生成失败：${detail}`)
    }

    await new Promise((r) => setTimeout(r, intervalMs))
  }

  throw new Error('等待超时（超过 5 分钟）。请稍后在 Tripo 控制台查看任务状态。')
}

/** Download GLB into a blob: URL (Tripo links expire quickly) */
export async function downloadModelAsObjectUrl(modelUrl) {
  const response = await fetch(modelUrl)
  if (!response.ok) {
    throw new Error(`下载模型失败（HTTP ${response.status}）`)
  }
  return URL.createObjectURL(await response.blob())
}

/**
 * Full pipeline: upload → create task → poll → blob URL
 */
export async function imageToModel(apiKey, file, onProgress) {
  const key = sanitizeApiKey(apiKey)
  if (!key) throw new Error('请先填写 Tripo3D API Key')
  if (!file) throw new Error('请先选择一张图片')

  onProgress?.({ phase: 'upload', message: '正在上传图片…', progress: 0 })
  const fileToken = await uploadImage(key, file)

  onProgress?.({ phase: 'create', message: '正在创建生成任务…', progress: 0 })
  const taskId = await createImageToModelTask(key, fileToken)

  onProgress?.({ phase: 'generate', message: '生成中…', progress: 0, taskId })

  const task = await pollTask(key, taskId, ({ status, progress }) => {
    onProgress?.({
      phase: 'generate',
      message:
        status === 'queued'
          ? '排队中…'
          : `生成中… ${Math.max(0, Math.min(100, progress))}%`,
      progress,
      status,
      taskId,
    })
  })

  const modelUrl =
    task?.output?.model_url ||
    task?.output?.pbr_model ||
    task?.output?.base_model ||
    task?.output?.model

  if (!modelUrl) throw new Error('任务成功但未返回模型下载地址')

  onProgress?.({ phase: 'download', message: '正在下载模型…', progress: 100 })

  let objectUrl
  try {
    objectUrl = await downloadModelAsObjectUrl(modelUrl)
  } catch (err) {
    console.warn('Blob download failed, using temporary model URL:', err)
    objectUrl = modelUrl
  }

  return { objectUrl, taskId, rawModelUrl: modelUrl }
}
