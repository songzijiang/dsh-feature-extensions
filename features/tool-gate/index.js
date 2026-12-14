/**
 * dsh-tool-gate — Host 插件入口
 *
 * 通用「工具渐进披露」门控：非官方自带的插件工具默认不注入模型上下文，
 * 由一份可手改的规则文件（默认 `~/.dsh/tool-gate/rules.md`）决定：
 *   - `## always` 始终注入 / `## never` 始终不注入
 *   - `## rule: 名字` 渐进式：命中关键词后整组放行（match 里是精确工具名，**不支持前缀通配**）
 *   - 没归入任何分组的工具 → 按 `unmatchedPolicy`（默认 visible = 照旧注入）
 *
 * 规则文件有 watcher：改完立刻生效，不用重启 dsh。
 *
 * 另挂一组同源 HTTP 接口（宿主 webServer），只服务 DSH 设置页签「工具披露」：
 *   /api/tool-gate/state | rules | tool-mode | group | assign | group-delete | group-rename
 *
 * 2026-10-14：自带的 HTML 管理页（GET /tool-gate）已按要求彻底移除。
 *
 * 只做三件事：声明 manifest、声明依赖的服务、把配置交给 lib/gate.js。
 * 全部逻辑在 lib/gate.js + lib/rules.js（零外部依赖，可 `node selftest.mjs` 验证）。
 *
 * 刻意不 import 任何 `@deepseek-ai/*` 包 —— 与 dsh-ai-approval 同一条约定：
 * 本插件以 `link:` 方式装进 profile，Node 对 link 依赖按**真实路径**解析裸模块，
 * 而工作区里的插件目录没有 node_modules，一 import 就 ERR_MODULE_NOT_FOUND
 * （profile 的 node_modules 里明明有这些包也没用）。
 * 代价是配置不做 schema 校验，改由 lib/gate.js 做防御性默认值；契约见下。
 */

import { createGate } from './lib/gate.js'

export const name = 'dsh-tool-gate'

/** 依赖 Host 服务：agents（枚举/通知 agent）、tools（可见性与执行期 guard）。 */
export const inject = ['agents', 'tools']

/**
 * config 契约（写在 profile patch 的 `config:` 里；缺项走默认，非法项被忽略）：
 *
 *   enabled:          boolean  = true    总开关；false = 完全不干预
 *   sticky:           boolean  = true    命中一次后本会话保持激活
 *   diagnostics:      boolean  = true    写 ~/.dsh/tool-gate.log
 *   admin:            boolean  = true    是否挂载设置页数据面接口（/api/tool-gate/*）
 *   rulesPath:        string   = ~/.dsh/tool-gate/rules.md
 *   unmatchedPolicy:  string   = 'visible'
 *        'visible'：既不在 always/never/strict、也不属于任何规则的工具照旧注入（保守）
 *        'hidden' ：这类工具一律剔除（严格，但 DSH 升级新增的内置工具也会被拦）
 *
 * 规则本身不在这里配，全部写在 rules.md 里（见 lib/rules.js 的文件头语法说明）。
 */
export function apply(ctx, config) {
  if (config?.enabled === false) {
    ctx.logger?.info?.('[tool-gate] disabled by config; plugin tools are injected as before')
    return
  }
  const gate = createGate(ctx, config ?? {})
  let disposed = false
  let disposeAdmin = null
  try {
    ctx.effect(() => () => {
      disposed = true
      try {
        disposeAdmin?.()
      } catch {
        /* ignore */
      }
      disposeAdmin = null
    }, 'tool-gate:admin')
  } catch (error) {
    ctx.logger?.warn?.(`[tool-gate] 管理路由生命周期钩子挂载失败：${error?.message ?? error}`)
  }
  void mountAdmin(ctx, gate, config ?? {}, () => disposed, (fn) => {
    disposeAdmin = fn
  })
}

async function mountAdmin(ctx, gate, config, isDisposed, onDisposeReady) {
  if (config.admin === false) return
  try {
    const { createAdmin } = await import('./lib/admin.js')
    if (isDisposed()) return
    const log = {
      info: (message) => {
        try {
          ctx.logger?.info?.(`[tool-gate] ${message}`)
        } catch {
          /* ignore */
        }
      },
      warn: (message) => {
        try {
          ctx.logger?.warn?.(`[tool-gate] ${message}`)
        } catch {
          /* ignore */
        }
      },
    }
    const admin = createAdmin({
      ctx,
      log,
      rulesPath: gate.rulesPath(),
      listTools: () => gate.listTools(),
      readRules: () => gate.readRules(),
      writeRules: (markdown) => gate.writeRules(markdown),
      reload: () => gate.reloadRules(),
      listGroups: () => gate.listGroups(),
      saveGroup: (name, patch) => gate.saveGroup(name, patch),
      dropGroup: (name) => gate.dropGroup(name),
      renameGroupTo: (from, to) => gate.renameGroupTo(from, to),
      assignTool: (tool, group) => gate.assignTool(tool, group),
      gateRevision: () => gate.gateRevision(),
      gateInjection: () => gate.gateInjection(),
      gateSessions: () => gate.gateSessions(),
    })
    if (isDisposed()) return
    if (admin !== undefined && admin !== null && typeof admin.mount === 'function') {
      const disposeAdmin = admin.mount()
      if (typeof disposeAdmin === 'function') {
        if (isDisposed()) {
          disposeAdmin()
        } else {
          onDisposeReady(disposeAdmin)
        }
      }
    }
  } catch (error) {
    try {
      ctx.logger?.warn?.(`[tool-gate] 设置页接口未挂载：${error?.message ?? error}`)
    } catch {
      /* ignore */
    }
  }
}
