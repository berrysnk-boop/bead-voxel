/**
 * Vercel Serverless Function: proxy Tripo China API.
 * Browser  /api/tripo/*  →  https://openapi.tripo3d.com/v3/*
 *
 * Uses the Web Standard Request API so multipart uploads stay as raw bytes.
 */

export const config = {
  runtime: 'nodejs',
  maxDuration: 60,
}

const TRIPO_ORIGIN = 'https://openapi.tripo3d.com'

function jsonError(status, message) {
  return new Response(JSON.stringify({ code: -1, message }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}

function subPathFromRequest(request) {
  const url = new URL(request.url)
  let path = url.pathname.replace(/^\/api\/tripo\/?/, '')
  if (path.endsWith('/')) path = path.slice(0, -1)
  return { path, search: url.search }
}

async function proxy(request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        Allow: 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
        'Cache-Control': 'no-store',
      },
    })
  }

  const { path, search } = subPathFromRequest(request)
  if (!path) {
    return jsonError(400, '缺少 Tripo API 路径')
  }

  const targetUrl = `${TRIPO_ORIGIN}/v3/${path}${search}`

  const headers = new Headers()
  const auth = request.headers.get('authorization')
  if (auth) headers.set('Authorization', auth)

  const contentType = request.headers.get('content-type')
  if (contentType) headers.set('Content-Type', contentType)

  const accept = request.headers.get('accept')
  headers.set('Accept', accept || 'application/json')

  const init = {
    method: request.method,
    headers,
    redirect: 'follow',
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    // Keep original bytes (JSON or multipart/form-data with boundary)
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

  const outHeaders = new Headers()
  const upstreamType = upstream.headers.get('content-type')
  if (upstreamType) outHeaders.set('Content-Type', upstreamType)
  outHeaders.set('Cache-Control', 'no-store')

  const body = await upstream.arrayBuffer()
  return new Response(body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: outHeaders,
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
export const OPTIONS = proxy
