/**
 * Vercel Node.js Serverless Function
 * /api/tripo/*  →  https://openapi.tripo3d.com/v3/*
 */

const TRIPO_BASE = 'https://openapi.tripo3d.com/v3'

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
  // Authorization is forwarded separately, exactly once
  'authorization',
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

function readAuthorization(req) {
  const raw =
    req.headers?.authorization ??
    req.headers?.Authorization ??
    req.headers?.['Authorization']
  if (Array.isArray(raw)) return raw[0] || ''
  return typeof raw === 'string' ? raw : ''
}

function buildForwardHeaders(req) {
  const headers = {}
  for (const [key, value] of Object.entries(req.headers || {})) {
    if (value == null) continue
    if (HOP_BY_HOP.has(key.toLowerCase())) continue
    headers[key] = Array.isArray(value) ? value.join(', ') : value
  }

  // Forward the client Authorization header unchanged (keep "Bearer ")
  const authorization = readAuthorization(req)
  if (authorization) {
    headers.Authorization = authorization
  }

  if (req.headers['content-type']) {
    headers['Content-Type'] = req.headers['content-type']
  }

  const hasBearer = /^Bearer\s+\S+/.test(authorization)
  console.log('[tripo-proxy] Authorization present:', Boolean(authorization))
  console.log('[tripo-proxy] Authorization keeps Bearer prefix:', hasBearer)
  console.log('[tripo-proxy] Authorization length:', authorization.length)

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

  const targetUrl = `${TRIPO_BASE}/${path}${resolveSearch(req)}`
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
