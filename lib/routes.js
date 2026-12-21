// dsh-feature-extensions — 设置页数据面
//
// 同源本地路由，宿主与浏览器共用：
//   GET  /api/dsh-feature-extensions/config   → 当前开关 + 功能清单 + 已挂载的宿主功能
//   POST /api/dsh-feature-extensions/config   → 改开关（{ id, enabled } 或 { enabled: {...} }）

import { messageOf, mountWebServerRoutes, readJsonBody, sendJson, verifyLocalRequest } from './http-utils.mjs'

const CONFIG_PATH = '/api/dsh-feature-extensions/config'
const MAX_BODY_BYTES = 64 * 1024

/**
 * 注册设置页数据面。
 *
 * @param ctx    根插件 ctx
 * @param deps   { store, catalog, reconcile, mountedIds, failedIds, log }
 * @returns 注销函数
 */
export function mountConfigRoutes(ctx, deps) {
  const { store, catalog, reconcile, mountedIds, failedIds, log } = deps

  const snapshot = () => ({
    ok: true,
    version: 1,
    enabled: store.snapshot(),
    features: catalog.map((feature) => ({
      id: feature.id,
      title: feature.title,
      summary: feature.summary,
      host: feature.host === true,
      client: feature.client === true,
      tail: feature.tail ?? '',
    })),
    mounted: mountedIds(),
    failed: typeof failedIds === 'function' ? failedIds() : [],
  })

  async function handler(req, res) {
    try {
      const guard = verifyLocalRequest(req, { requireJson: true })
      if (!guard.ok) {
        sendJson(res, guard.status, { ok: false, error: guard.error })
        return
      }
      const method = (req?.method ?? 'GET').toUpperCase()
      if (method === 'GET' || method === 'HEAD') {
        sendJson(res, 200, snapshot())
        return
      }
      if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
        return
      }
      const body = await readJsonBody(req, MAX_BODY_BYTES)
      if (body.error !== undefined) {
        sendJson(res, 400, { ok: false, error: body.error })
        return
      }
      const payload = body.value ?? {}
      let changed = false
      if (typeof payload.id === 'string' && typeof payload.enabled === 'boolean') {
        const resSet = store.setEnabled(payload.id, payload.enabled)
        if (!resSet.ok) {
          sendJson(res, 400, { ok: false, error: 'unknown-feature-id' })
          return
        }
        changed = resSet.changed
      } else if (payload.enabled !== null && typeof payload.enabled === 'object' && !Array.isArray(payload.enabled)) {
        const resSet = store.setMany(payload.enabled)
        if (!resSet.ok) {
          sendJson(res, 400, { ok: false, error: 'unknown-feature-id' })
          return
        }
        changed = resSet.changed
      } else {
        sendJson(res, 400, { ok: false, error: 'missing-id-or-enabled' })
        return
      }
      try {
        await reconcile()
      } catch {
        /* reconcile 内部已记录日志 */
      }
      sendJson(res, 200, { ...snapshot(), changed })
    } catch (error) {
      log?.warn?.(`设置页数据面出错：${messageOf(error)}`)
      sendJson(res, 500, { ok: false, error: 'internal-error' })
    }
  }

  return mountWebServerRoutes(ctx, [{ kind: 'exact', path: CONFIG_PATH, handler }], {
    log,
    label: '设置页数据面',
  })
}

export { CONFIG_PATH }
