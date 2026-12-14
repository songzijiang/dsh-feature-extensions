/**
 * dsh-feature-extensions — Host 插件入口（「DSH 功能拓展」）
 *
 * 七合一之后，profile 里只有这一行 loader 条目；七个原插件变成它的**子插件**：
 *
 *   active-sessions   仅客户端（侧边栏运行中会话区 + 顶部入口选项卡）
 *   ui-scale          仅客户端（作曲区界面缩放按钮）
 *   status-effects    宿主投影 + 客户端动效层 / 「状态动效」设置页签
 *   deepseek-usage    宿主花费投影与用量接口 + 客户端花费胶囊 / 侧边栏「面板」
 *   ai-approval       仅宿主（越权提权交给模型判定）
 *   multi-workspace   宿主可写根与工具 + 客户端文件夹入口
 *   tool-gate         宿主工具门控与规则接口 + 客户端「工具披露」设置页签
 *
 * 每个功能的启用状态存在 `$DSH_HOME/feature-extensions.json`（设置页「功能拓展」的开关），
 * 行配置 `config` 只提供出厂默认值与各功能的细项配置：
 *
 *   - id: dsh-feature-extensions
 *     config:
 *       enabled: true            # 总开关；false = 整个插件不动作（不挂子插件、不开路由）
 *       features:
 *         tool-gate:
 *           config: { sticky: true, unmatchedPolicy: visible, groups: { ... } }
 *         status-effects:
 *           config: { intensity: full }
 *
 * 失败策略：任何一个功能挂载失败都只记日志，绝不影响其它功能与会话启动
 * （单行条目的 apply 抛错会被判定成「条目未激活」，连带整个 profile 重载出问题）。
 */

import { FEATURES, FEATURE_IDS } from './lib/catalog.mjs'
import { HOST_FEATURES, toPluginFunction } from './lib/host-features.mjs'
import { messageOf } from './lib/http-utils.mjs'
import { mountConfigRoutes } from './lib/routes.js'
import { createStore } from './lib/state.js'
import { createAutoUpdater } from './lib/auto-update.mjs'

export const name = 'dsh-feature-extensions'

/** 子插件的 inject 由它们自己声明；本条目本身不依赖任何服务，永远能激活。 */
export const inject = []

const NOOP = () => {}

export function apply(ctx, config) {
  if (config?.enabled === false) {
    logInfo(ctx, '总开关关闭：不挂载任何功能')
    return
  }

  const log = {
    info: (message) => logInfo(ctx, message),
    warn: (message) => logWarn(ctx, message),
  }

  // ------------------------------------------------------------ 自动更新（npm registry 安装时生效）
  // 定时让 DSH 插件管理器检查并安装新的稳定兼容版；link:/本地路径、Git 安装会自动跳过。
  // 失败只记日志，绝不影响七个功能本身。
  try {
    const autoUpdater = createAutoUpdater({ name, ctx, log, config })
    ctx.effect(() => {
      autoUpdater.start()
      return () => autoUpdater.stop()
    }, 'feature-extensions: auto update')
  } catch (error) {
    log.warn(`自动更新器未启动：${messageOf(error)}`)
  }

  // ------------------------------------------------------------ 开关仓库

  const defaults = {}
  for (const feature of FEATURES) {
    const entry = featureEntry(config, feature.id)
    defaults[feature.id] = entry !== undefined && typeof entry.enabled === 'boolean' ? entry.enabled : true
  }
  let store
  try {
    store = createStore(FEATURE_IDS, defaults)
  } catch (error) {
    log.warn(`读取开关状态失败，全部按默认开启处理：${messageOf(error)}`)
    store = createStore(FEATURE_IDS, Object.fromEntries(FEATURE_IDS.map((id) => [id, true])))
  }

  // ------------------------------------------------------------ 子插件挂载

  /** id → { fiber, pending }；pending 串行化「先卸载再挂载」，避免同一个功能两份并存。 */
  const slots = new Map()
  /** 累计挂载失败次数，设置页据此提示「已开启但没起来」。 */
  const failures = new Map()

  /** 该功能的细项配置（行配置里的 features.<id>.config，缺省 {}）。 */
  const configOf = (id) => {
    const entry = featureEntry(config, id)
    if (entry === undefined) return {}
    if (entry.config !== null && typeof entry.config === 'object') return entry.config
    // 允许直接写 `features: { 'tool-gate': { sticky: true } }` 这种简写
    const { enabled: _enabled, ...rest } = entry
    return rest
  }

  const mountFeature = (id) => {
    const registered = HOST_FEATURES[id]
    if (registered === undefined) return undefined
    const plugin = toPluginFunction(id, registered.plugin)
    const fiber = ctx.plugin(plugin, configOf(id))
    log.info(`已挂载宿主功能 ${id}`)
    return fiber
  }

  const safeDispose = (fiber) => {
    try {
      const result = fiber?.dispose?.()
      if (result !== null && typeof result === 'object' && typeof result.then === 'function') {
        return result.catch((error) => log.warn(`卸载失败：${messageOf(error)}`))
      }
    } catch (error) {
      log.warn(`卸载失败：${messageOf(error)}`)
    }
    return Promise.resolve()
  }

  const setDesired = (id, desired) => {
    const current = slots.get(id) ?? { fiber: undefined, pending: Promise.resolve() }
    slots.set(id, current)
    if (desired) {
      current.pending = current.pending
        .then(() => {
          // 排队期间开关可能又变了：执行前再确认一次
          if (slots.get(id) !== current || current.fiber !== undefined || !store.isEnabled(id)) return undefined
          try {
            current.fiber = mountFeature(id)
            failures.delete(id)
          } catch (error) {
            failures.set(id, messageOf(error))
            log.warn(`挂载 ${id} 失败：${messageOf(error)}`)
          }
          return undefined
        })
        .catch((error) => log.warn(`挂载队列出错（${id}）：${messageOf(error)}`))
    } else {
      const fiber = current.fiber
      current.fiber = undefined
      if (fiber !== undefined) {
        current.pending = current.pending.then(() => safeDispose(fiber)).catch(NOOP)
        log.info(`已卸载宿主功能 ${id}`)
      }
    }
  }

  /** 把宿主侧挂载状态对齐到开关表；返回的 Promise 在这次对齐的挂/卸都落地后 resolve。 */
  const reconcile = () => {
    for (const feature of FEATURES) {
      if (feature.host !== true) continue
      if (HOST_FEATURES[feature.id] === undefined) continue
      setDesired(feature.id, store.isEnabled(feature.id))
    }
    // 设置页要在回包里报告「现在挂着哪些」，所以等排队中的挂/卸执行完再回包。
    return Promise.all([...slots.values()].map((slot) => slot.pending)).catch((error) => {
      log.warn(`对齐挂载状态出错：${messageOf(error)}`)
    })
  }

  const mountedIds = () => {
    const ids = []
    for (const [id, slot] of slots) if (slot.fiber !== undefined) ids.push(id)
    return ids
  }

  const failedIds = () => [...failures.keys()]

  // ------------------------------------------------------------ 启动

  reconcile()
  for (const feature of FEATURES) {
    if (feature.host !== true) continue
    log.info(`功能 ${feature.id}（${feature.title}）：${store.isEnabled(feature.id) ? '开' : '关'}`)
  }

  // ------------------------------------------------------------ 设置页数据面

  let disposeRoutes = NOOP
  try {
    disposeRoutes = mountConfigRoutes(ctx, {
      store,
      catalog: FEATURES,
      reconcile,
      mountedIds,
      failedIds,
      log,
    })
  } catch (error) {
    log.warn(`设置页数据面未挂载：${messageOf(error)}`)
  }

  // ------------------------------------------------------------ 卸载

  try {
    ctx.effect(() => () => {
      try {
        disposeRoutes()
      } catch {
        /* ignore */
      }
      for (const [id, slot] of slots) {
        try {
          slot.pending.then(() => safeDispose(slot.fiber))
        } catch (error) {
          log.warn(`卸载 ${id} 失败：${messageOf(error)}`)
        }
      }
      slots.clear()
    }, 'feature-extensions:lifecycle')
  } catch (error) {
    log.warn(`生命周期钩子挂载失败（功能仍可用，退出时可能少一次清理）：${messageOf(error)}`)
  }
}

// ---------------------------------------------------------------- 小工具

function featureEntry(config, id) {
  const features = config?.features
  if (features === null || typeof features !== 'object') return undefined
  const entry = features[id]
  if (entry === null || typeof entry !== 'object') return undefined
  return entry
}

function logInfo(ctx, message) {
  try {
    ctx?.logger?.info?.(`[feature-extensions] ${message}`)
  } catch {
    /* ignore */
  }
}

function logWarn(ctx, message) {
  try {
    ctx?.logger?.warn?.(`[feature-extensions] ${message}`)
  } catch {
    /* ignore */
  }
}
