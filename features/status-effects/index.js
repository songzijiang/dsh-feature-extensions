/**
 * dsh-status-effects — Host 插件入口
 *
 * 「会话状态动效」：把官方的会话事件流（完成 / 工具调用 / 向用户提问 / 失败）投影成
 * 浏览器里的全屏装饰动画。宿主半边只做投影与一条只读状态路由，渲染全在客户端
 * （lib/client.js，注册在官方 `shell.overlay` 槽位）。
 *
 * 刻意不 import 任何 `@deepseek-ai/*` 包：本插件以 link: 方式装进 profile，Node 对 link
 * 依赖按真实路径解析裸模块，而工作区目录没有 node_modules（与 dsh-tool-gate 同一条约定）。
 * 因此这里只用官方的 ctx.on / ctx.get / ctx.inject 三个通用接缝。
 *
 * 失败策略：动效是纯装饰，任何一步出错都只记日志 —— 绝不影响会话、工具与界面启动。
 */

import { createEffectsHost } from './lib/host.js'

export const name = 'dsh-status-effects'

/** 不需要任何宿主服务：事件经 ctx.on，路由经 ctx.inject(['webServer']) 迟到补挂。 */
export const inject = []

export function apply(ctx, config) {
  if (config?.enabled === false) {
    try {
      ctx?.logger?.info?.('[status-effects] disabled by config; no animation will play')
    } catch {
      /* ignore */
    }
    return
  }
  try {
    const dispose = createEffectsHost(ctx, config ?? {}).mount()
    if (typeof dispose === 'function') {
      ctx.effect(() => dispose, 'status-effects:host')
    }
  } catch (error) {
    try {
      ctx?.logger?.warn?.(`[status-effects] 挂载失败：${error?.message ?? error}`)
    } catch {
      /* ignore */
    }
  }
}
