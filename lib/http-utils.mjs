// dsh-feature-extensions — 共享宿主 HTTP 安全与工具底座
//
// 统一各宿主子插件的：
//   1. 本地环回校验（fail-closed）与同源 CSRF 防护
//   2. 带大小上限和超时的 JSON 请求体读取与响应输出
//   3. webServer 延迟挂载与生命周期注销

import { homedir } from 'node:os'
import { join } from 'node:path'

const NOOP = () => {}
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

export function resolveDshHome() {
  const raw = process.env.DSH_HOME
  if (typeof raw === 'string' && raw.trim() !== '') return raw.trim()
  return join(homedir(), '.dsh')
}

export function messageOf(error) {
  try {
    return error?.message ?? String(error)
  } catch {
    return 'unknown-error'
  }
}

/**
 * 严格环回地址判断（fail-closed：拿不到对端地址时一律拒绝）。
 */
export function isLoopback(req) {
  const raw = req?.socket?.remoteAddress ?? req?.connection?.remoteAddress
  if (typeof raw !== 'string' || raw.trim() === '') return false
  const addr = raw.trim().toLowerCase()
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'
}

function isLoopbackHostHeader(hostHeader) {
  if (typeof hostHeader !== 'string' || hostHeader.trim() === '') return true
  try {
    const parsed = new URL(`http://${hostHeader.trim()}`)
    return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())
  } catch {
    return false
  }
}

function isLoopbackUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())
  } catch {
    return false
  }
}

/**
 * 本地接口安全守卫：环回地址校验 + 跨站 CSRF 防护。
 * @returns {{ ok: true } | { ok: false, status: number, error: string }}
 */
export function verifyLocalRequest(req, options = {}) {
  if (!isLoopback(req)) {
    return { ok: false, status: 403, error: 'forbidden-non-loopback' }
  }
  const headers = req?.headers ?? {}
  const method = String(req?.method ?? 'GET').toUpperCase()
  const isWrite = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS'

  // Host 头必须是环回：堵住 DNS Rebinding 把外部域名解析到 127.0.0.1 的缺口。
  if (!isLoopbackHostHeader(headers.host)) {
    return { ok: false, status: 403, error: 'forbidden-host' }
  }

  const secFetchSite = typeof headers['sec-fetch-site'] === 'string' ? headers['sec-fetch-site'].toLowerCase() : ''
  if (secFetchSite !== '' && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return { ok: false, status: 403, error: 'forbidden-cross-site' }
  }

  const origin = typeof headers.origin === 'string' ? headers.origin.trim() : ''
  if (origin !== '' && origin !== 'null' && !isLoopbackUrl(origin)) {
    return { ok: false, status: 403, error: 'forbidden-origin' }
  }
  if (origin === 'null' && isWrite) {
    return { ok: false, status: 403, error: 'forbidden-null-origin' }
  }

  const referer = typeof headers.referer === 'string' ? headers.referer.trim() : ''
  if (referer !== '' && !isLoopbackUrl(referer)) {
    return { ok: false, status: 403, error: 'forbidden-referer' }
  }

  if ((method === 'POST' || method === 'PUT' || method === 'PATCH') && options.requireJson === true) {
    const contentType = typeof headers['content-type'] === 'string' ? headers['content-type'].toLowerCase() : ''
    if (!contentType.includes('application/json')) {
      return { ok: false, status: 415, error: 'unsupported-content-type' }
    }
  }

  return { ok: true }
}

export function sendJson(res, status, value) {
  try {
    const body = JSON.stringify(value)
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.end(body)
  } catch {
    try {
      res.statusCode = 500
      res.end('{"ok":false}')
    } catch {
      /* 连接可能已断 */
    }
  }
}

export function readJsonBody(req, limit = 64 * 1024, timeoutMs = 15_000) {
  return new Promise((resolve) => {
    let settled = false
    let size = 0
    const chunks = []
    const removeListener = (event, fn) => {
      try {
        if (typeof req.off === 'function') req.off(event, fn)
        else if (typeof req.removeListener === 'function') req.removeListener(event, fn)
      } catch {
        /* ignore */
      }
    }
    const done = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      removeListener('data', onData)
      removeListener('end', onEnd)
      removeListener('error', onError)
      removeListener('aborted', onAborted)
      removeListener('close', onClose)
      resolve(result)
    }
    const timer = setTimeout(() => {
      done({ error: 'read-timeout' })
      try {
        req.destroy?.()
      } catch {
        /* ignore */
      }
    }, timeoutMs)
    if (typeof timer.unref === 'function') timer.unref()

    const onData = (chunk) => {
      if (settled) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8')
      size += buffer.byteLength
      if (size > limit) {
        done({ error: 'body-too-large' })
        try {
          req.destroy?.()
        } catch {
          /* ignore */
        }
        return
      }
      chunks.push(buffer)
    }
    const onEnd = () => {
      if (settled) return
      let text
      try {
        text = Buffer.concat(chunks).toString('utf8')
      } catch {
        done({ error: 'read-failed' })
        return
      }
      if (text.trim() === '') {
        done({ value: {} })
        return
      }
      try {
        const value = JSON.parse(text)
        if (value === null || typeof value !== 'object' || Array.isArray(value)) {
          done({ error: 'not-an-object' })
          return
        }
        done({ value })
      } catch {
        done({ error: 'bad-json' })
      }
    }
    const onError = () => done({ error: 'read-failed' })
    const onAborted = () => done({ error: 'read-aborted' })
    const onClose = () => {
      if (!settled && req.readableEnded !== true) done({ error: 'read-aborted' })
    }

    req.on('data', onData)
    req.on('end', onEnd)
    req.on('error', onError)
    req.on('aborted', onAborted)
    req.on('close', onClose)
  })
}

/**
 * 将一组路由注册到宿主 webServer（同步试挂 + ctx.inject 等待 + 定时重试兜底）。
 */
export function mountWebServerRoutes(ctx, routes, options = {}) {
  const { log, maxAttempts = 60, intervalMs = 300, label = 'routes' } = options
  let disposed = false
  let mounted = false
  const disposers = []

  const currentWebServer = (injected) => {
    if (injected !== null && injected !== undefined && typeof injected === 'object') {
      try {
        const nested = injected.webServer
        if (nested !== null && nested !== undefined && typeof nested.register === 'function') return nested
      } catch {
        /* ctx 代理限制 */
      }
    }
    try {
      const got = ctx?.get?.('webServer', false)
      if (got !== null && got !== undefined && typeof got.register === 'function') return got
    } catch {
      /* 服务未就绪 */
    }
    return undefined
  }

  const tryMount = (injected) => {
    if (disposed || mounted) return
    const webServer = currentWebServer(injected)
    if (webServer === undefined) return
    let registered = 0
    for (const route of routes) {
      try {
        const dispose = webServer.register(route)
        if (typeof dispose === 'function') disposers.push(dispose)
        registered += 1
        log?.info?.(`已注册 ${route.path}`)
      } catch (error) {
        log?.warn?.(`注册 ${route.path} 失败：${messageOf(error)}`)
      }
    }
    if (registered > 0 || routes.length === 0) {
      mounted = true
    }
  }

  tryMount(undefined)
  if (!mounted) {
    try {
      const injectHandle = ctx?.inject?.(['webServer'], (injected) => tryMount(injected))
      if (typeof injectHandle === 'function') disposers.push(injectHandle)
      else if (typeof injectHandle?.dispose === 'function') disposers.push(() => injectHandle.dispose())
    } catch (error) {
      log?.warn?.(`等待 webServer（${label}）失败：${messageOf(error)}`)
    }
  }

  let attempts = 0
  const timer = mounted
    ? null
    : setInterval(() => {
        attempts += 1
        if (disposed || mounted) {
          clearInterval(timer)
          return
        }
        tryMount(undefined)
        if (attempts >= maxAttempts) {
          clearInterval(timer)
          if (!mounted) log?.warn?.(`webServer 未就绪，${label} 未挂载`)
        }
      }, intervalMs)
  if (timer !== null && typeof timer.unref === 'function') timer.unref()

  return () => {
    if (disposed) return
    disposed = true
    if (timer !== null) clearInterval(timer)
    while (disposers.length > 0) {
      const dispose = disposers.pop() ?? NOOP
      try {
        dispose()
      } catch {
        /* ignore */
      }
    }
  }
}
