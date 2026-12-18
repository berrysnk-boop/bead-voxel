/**
 * Vercel Serverless Function
 * /api/tripo/*  →  https://openapi.tripo3d.com/v3/*
 *
 * - Forwards HTTP method and headers (including Authorization)
 * - Maps catch-all path params onto the Tripo URL
 * - Returns Tripo's status, headers, and body unchanged
 */

export const config = {
  runtime: 'nodejs',
  maxDuration: 60,
}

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

function jsonError(status, message) {
  return new Response(JSON.stringify({ code: -1, message }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

/** Resolve [...path] from the request URL, e.g. files / generation/image-to-model / tasks/:id */
function resolveTripoPath(request) {
  const url = new URL(request.url)
  let path = url.pathname.replace(/^\/api\/tripo\/?/, '')
  if (path.endsWith('/')) path = path.slice(0, -1)
  return { path, search: url.search }
}

function forwardRequestHeaders(request) {
  const headers = new Headers()
  request.headers.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key.toLowerCase())) {
      headers.set(key, value)
    }
  })
  // Ensure Authorization is present even if a runtime lowercases oddly
  const auth = request.headers.get('authorization')
  if (auth) headers.set('Authorization', auth)
  return headers
}

function forwardResponseHeaders(upstream) {
  const headers = new Headers()
  upstream.headers.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key.toLowerCase())) {
      headers.set(key, value)
    }
  })
  return headers
}

async function proxy(request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { Allow: 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS' },
    })
  }

  const { path, search } = resolveTripoPath(request)
  if (!path) {
    return jsonError(400, '缺少 Tripo API 路径')
  }

  const targetUrl = `${TRIPO_ORIGIN}/v3/${path}${search}`
  const init = {
    method: request.method,
    headers: forwardRequestHeaders(request),
    redirect: 'manual',
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = Buffer.from(await request.arrayBuffer())
  }

  let upstream
  try {
    upstream = await fetch(targetUrl, init)
  } catch (err) {
    return jsonError(
      502,
      `代理无法连接 Tripo：${err?.message || String(err)}`,
    )
  }

  const body = await upstream.arrayBuffer()
  return new Response(body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: forwardResponseHeaders(upstream),
  })
}

export default {
  fetch: proxy,
}

export const GET = proxy
export const POST = proxy
export const PUT = proxy
export const PATCH = proxy
export const DELETE = proxy
export const HEAD = proxy
export const OPTIONS = proxy
