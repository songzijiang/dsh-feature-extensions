/**
 * dsh-multi-workspace — 宿主插件入口
 *
 * 「一个工作区多个根文件夹」的宿主半边：会话建立时把附加目录登记成可写根，
 * 把文件夹清单写进系统提示，并提供 workspace_folders 工具与客户端面板端点。
 * 全部状态落在 `<harness 默认工作区>/dsh-workspace/`，不碰用户的项目目录。
 *
 * 刻意不 import 任何 `@deepseek-ai/*` 包（link 安装的插件目录没有 node_modules）。
 *
 * 失败策略：任何一步出错都只记日志，绝不影响会话、工具或界面启动。
 */

import { createMultiWorkspaceHost } from './lib/host.js'

export const name = 'multi-workspace'

/** 必需服务；缺任何一个都只跳过对应能力，不整体失败。 */
const REQUIRED_SERVICES = ['tools', 'sandboxPolicy', 'workingDirectory', 'workspaceRegistry', 'systemPrompt']

export function apply(ctx, config) {
  if (config?.enabled === false) {
    try {
      ctx?.logger?.info?.('[multi-workspace] 已在配置中禁用')
    } catch {
      /* ignore */
    }
    return
  }

  const host = createMultiWorkspaceHost(ctx, config ?? {})
  let mounted = false
  let timer = null

  const tryMount = (injected) => {
    if (mounted) return
    mounted = true
    if (timer !== null) {
      clearInterval(timer)
      timer = null
    }
    try {
      host.mount(injected)
    } catch (error) {
      try {
        ctx?.logger?.warn?.(`[multi-workspace] 挂载失败：${error?.message ?? error}`)
      } catch {
        /* ignore */
      }
    }
  }

  // 官方等待：所有服务就绪时回调。
  try {
    ctx.inject(REQUIRED_SERVICES, (injected) => tryMount(injected))
  } catch (error) {
    try {
      ctx?.logger?.warn?.(`[multi-workspace] 等待服务失败：${error?.message ?? error}`)
    } catch {
      /* ignore */
    }
  }

  // 兜底轮询：inject 回调形态与本版本不符、或服务晚于插件就绪时。
  let attempts = 0
  timer = setInterval(() => {
    attempts += 1
    if (mounted) {
      clearInterval(timer)
      timer = null
      return
    }
    try {
      const ready = REQUIRED_SERVICES.every((serviceName) => {
        try {
          return ctx.get?.(serviceName, false) !== undefined
        } catch {
          return false
        }
      })
      if (ready) tryMount(undefined)
    } catch {
      /* ignore */
    }
    if (attempts >= 40 && timer !== null) {
      clearInterval(timer)
      timer = null
      if (!mounted) {
        try {
          ctx?.logger?.warn?.('[multi-workspace] 服务始终未就绪，工具与可写根未注册')
        } catch {
          /* ignore */
        }
      }
    }
  }, 300)
  if (typeof timer?.unref === 'function') timer.unref()

  // 插件卸载时回收：路由、监听、工具、可写根
  try {
    ctx.effect(() => () => {
      if (timer !== null) {
        clearInterval(timer)
        timer = null
      }
      host.dispose()
    })
  } catch {
    /* 旧版 cordis 没有 effect 时不影响功能，只是少一次清理 */
  }
}
