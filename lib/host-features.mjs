// dsh-feature-extensions — 宿主半边登记表
//
// 每个条目是一个原插件的**宿主模块命名空间**（name / inject / apply），
// 合并前它就是 profile 里单独的一行 loader 条目；现在由本包的根插件
// 用 ctx.plugin() 挂成子插件：关掉开关 = dispose 那个 fiber，开回来 = 重新挂一份。
//
// 这样做的好处：子插件自己的 apply/effect 生命周期完全没改，
// 路由、工具、事件监听、guard 的注销仍由 cordis 按原样执行。
//
// 维护约定：features/<slug>/ 里是搬运来的实现副本，改实现改那里，不要再改同级的
// dsh-<原插件> 目录 —— 那些目录只作为升级对照与回滚来源。

import * as aiApproval from '../features/ai-approval/lib/index.mjs'
import * as deepseekUsage from '../features/deepseek-usage/lib/index.mjs'
import * as multiWorkspace from '../features/multi-workspace/index.js'
import * as statusEffects from '../features/status-effects/index.js'
import * as toolGate from '../features/tool-gate/index.js'

/** @type {Record<string, { plugin: object, title: string }>} */
export const HOST_FEATURES = {
  'status-effects': { plugin: statusEffects },
  'deepseek-usage': { plugin: deepseekUsage },
  'ai-approval': { plugin: aiApproval },
  'multi-workspace': { plugin: multiWorkspace },
  'tool-gate': { plugin: toolGate },
}

/**
 * 把「命名空间模块」规整成 cordis 认的插件函数。
 *
 * 不直接把命名空间对象交给 ctx.plugin()：模块命名空间是冻结的，框架若要往上挂东西
 * 会抛错；包一层函数插件（cordis 最原始的形态），把 inject 挂到函数上，行为一致。
 */
export function toPluginFunction(id, namespace) {
  const apply = namespace?.apply
  if (typeof apply !== 'function') {
    throw new TypeError(`功能 ${id} 的宿主模块没有 apply()，无法挂载`)
  }
  const plugin = (childCtx, config) => apply(childCtx, config)
  // 函数表达式的 name 是只读属性：直接赋值会抛 TypeError（cordis 会把整条挂载判失败）
  try {
    Object.defineProperty(plugin, 'name', { value: `feature:${id}`, configurable: true })
  } catch {
    /* 名字只是诊断用 */
  }
  const inject = namespace?.inject
  plugin.inject = Array.isArray(inject) ? [...inject] : []
  return plugin
}
