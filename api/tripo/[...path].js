/**
 * Vercel Node.js Serverless Function
 * /api/tripo/*  →  https://openapi.tripo3d.com/v3/*
 */

const TRIPO_ORIGIN = 'https://openapi.tripo3d.com'

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
  'accept-encoding',
])

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function resolvePath(req) {
  const queryPath = req.query?.path
  if (Array.isArray(queryPath) && queryPath.length) {
    return queryPath.join('/')
  }
  if (typeof queryPath === 'string' && queryPath) {
    return queryPath
  }

  const rawUrl = req.url || ''
  const pathname = rawUrl.split('?')[0]
  return pathname.replace(/^\/api\/tripo\/?/, '').replace(/\/$/, '')
}

function resolveSearch(req) {
  const rawUrl = req.url || ''
  const qIndex = rawUrl.indexOf('?')
  return qIndex >= 0 ? rawUrl.slice(qIndex) : ''
}

function buildForwardHeaders(req) {
  const headers = {}
  for (const [key, value] of Object.entries(req.headers || {})) {
    if (value == null) continue
    if (HOP_BY_HOP.has(key.toLowerCase())) continue
    headers[key] = Array.isArray(value) ? value.join(', ') : value
  }

  // Explicitly keep the two headers Tripo needs
  if (req.headers.authorization) {
    headers.Authorization = req.headers.authorization
  }
  if (req.headers['content-type']) {
    headers['Content-Type'] = req.headers['content-type']
  }

  return headers
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS')
    res.status(204).end()
    return
  }

  const path = resolvePath(req)
  if (!path) {
    res.status(400).json({ code: -1, message: '缺少 Tripo API 路径' })
    return
  }

  const targetUrl = `${TRIPO_ORIGIN}/v3/${path}${resolveSearch(req)}`
  const method = req.method || 'GET'
  const headers = buildForwardHeaders(req)

  const init = {
    method,
    headers,
    redirect: 'manual',
  }

  if (method !== 'GET' && method !== 'HEAD') {
    // Read original bytes so multipart/form-data boundaries stay intact
    init.body = await readRawBody(req)
  }

  let upstream
  try {
    upstream = await fetch(targetUrl, init)
  } catch (err) {
    res.status(502).json({
      code: -1,
      message: `代理无法连接 Tripo：${err?.message || String(err)}`,
    })
    return
  }

  res.status(upstream.status)

  upstream.headers.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key.toLowerCase())) {
      res.setHeader(key, value)
    }
  })

  const buf = Buffer.from(await upstream.arrayBuffer())
  res.end(buf)
}
