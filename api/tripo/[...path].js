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
  const queryPath = req.query && req.query.path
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
  const headers = req.headers || {}
  const raw = headers.authorization || headers.Authorization
  if (Array.isArray(raw)) return raw[0] || ''
  return typeof raw === 'string' ? raw : ''
}

function buildForwardHeaders(req) {
  const headers = {}
  const incoming = req.headers || {}

  for (const [key, value] of Object.entries(incoming)) {
    if (value == null) continue
    if (HOP_BY_HOP.has(key.toLowerCase())) continue
    headers[key] = Array.isArray(value) ? value.join(', ') : value
  }

  const authorization = readAuthorization(req)
  if (authorization) {
    headers.Authorization = authorization
  }

  if (incoming['content-type']) {
    headers['Content-Type'] = incoming['content-type']
  }

  const hasBearer = /^Bearer\s+\S+/.test(authorization)
  console.log('[tripo-proxy] Authorization present:', Boolean(authorization))
  console.log('[tripo-proxy] Authorization keeps Bearer prefix:', hasBearer)
  console.log('[tripo-proxy] Authorization length:', authorization.length)

  return headers
}

function sendJson(res, status, payload) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    res.status(status).json(payload)
    return
  }
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(payload))
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS')
    if (typeof res.status === 'function') res.status(204).end()
    else {
      res.statusCode = 204
      res.end()
    }
    return
  }

  const path = resolvePath(req)
  if (!path) {
    sendJson(res, 400, { code: -1, message: '缺少 Tripo API 路径' })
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
    init.body = await readRawBody(req)
  }

  let upstream
  try {
    upstream = await fetch(targetUrl, init)
  } catch (err) {
    sendJson(res, 502, {
      code: -1,
      message: `代理无法连接 Tripo：${(err && err.message) || String(err)}`,
    })
    return
  }

  if (typeof res.status === 'function') res.status(upstream.status)
  else res.statusCode = upstream.status

  upstream.headers.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key.toLowerCase())) {
      res.setHeader(key, value)
    }
  })

  const buf = Buffer.from(await upstream.arrayBuffer())
  res.end(buf)
}
