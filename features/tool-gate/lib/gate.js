/**
 * dsh-tool-gate — 通用「工具渐进披露」门控（纯逻辑层，零外部依赖，可 node 自测）
 *
 * 解决的问题：任何插件（第三方、本地开发、官方但不在默认组合里的）注册的工具，
 * schema 都是每个请求全量注入。实测本机 170 个工具 / 373,218 字符里，真正需要
 * 常驻的很少，其余大部分会话用不到。
 *
 * 决策模型（规则来源见 lib/rules.js）：
 *   - `never`  → 永不注入
 *   - `always` → 始终注入
 *   - 其余     → 渐进式：某条规则被会话内容激活后，放行该规则 match 里的全部工具
 *   - 没归入任何分组的工具 → 按 unmatchedPolicy 处理（默认**不注入**）
 *
 * 全部使用官方接口，不改提示词：
 *   - agent 作用域  tools.restrict({ deny })  同时收窄 schema / lookup / dispatch
 *   - 全局          tools.guard(fn)           执行期兜底，并给出可读的拒绝理由
 *   - agent/inbox/inserted                    用户消息进入 inbox（早于本轮 assemble）
 *   - agent/created                           新 agent：补挂 + 扫历史
 *   - tools/change                            工具增删后重算
 *
 * 时序依据：dsh-agent-loop 先 systemPrompt.assemble()（lib/index.js:907），
 * 再发 agent/pre-step（:911）。system-prompt/assemble 拿到的是已组装结果，改不动
 * 工具列表，所以判定必须发生在 assemble 之前，即 inbox 插入事件。
 *
 * 失败策略：任何一步出错都「保守放行」（保持工具可见），绝不让工具凭空消失。
 */

import { appendFileSync, mkdirSync, statSync, watch, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { homedir } from 'node:os'
import {
  DEFAULT_RULES_MD,
  activeRuleFor,
  applyGroupRule,
  applyToolMode,
  assignToolToGroup,
  defaultRulesPath,
  listGroups,
  loadRules,
  matchesAny,
  modeOfTool,
  parseRules,
  removeGroup,
  renameGroup,
  saveRules,
} from './rules.js'

/**
 * DSH 会把工作区指令、运行时快照、技能清单等作为 `<system-reminder>` 或独立段落
 * 注入到 **user 角色**的消息里。它们每轮都在，且内容里散布着「用量」「费用」
 * 「连接」「页面」这类词，若参与关键词判定会让门控形同虚设。
 */
const INJECTED_TEXT_PREFIXES = ['<system-reminder>', 'Current runtime context.', 'Time sampled while preparing']

/** 剥离成对的 `<system-reminder>…</system-reminder>` 块。 */
export function stripSystemReminder(text) {
  return String(text ?? '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '\n')
}

/**
 * 判断一条 user 消息是否**整条**都是 DSH 注入的上下文；是则不应参与判定。
 * 保守策略：宁可漏激活（模型被 guard 提示后可由用户补一句关键词），也不误激活。
 */
export function isInjectedText(text) {
  const stripped = stripSystemReminder(text)
  const trimmed = stripped.trim()
  if (trimmed.length === 0) return true
  return INJECTED_TEXT_PREFIXES.some((prefix) => trimmed.startsWith(prefix))
}

/** 从消息 content 里取出纯文本，只认 text block。 */
export function textOfContent(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  let out = ''
  for (const block of content) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      out += block.text + '\n'
    }
  }
  return out
}

/**
 * 官方自带工具 —— **自动豁免清单**。
 *
 * 这些是 `@deepseek-ai/*` 插件注册的能力（MCP 资源读取、工作区依赖查询、文件/终端/搜索、
 * 子代理、任务板、定时提醒…）。它们不属于任何第三方 server，插件层直接放行，
 * 不需要在 `rules.md` 里逐条写进 `## always`。
 *
 * 证据：`app.asar` 里 `ctx.tools.register(defineTool({ name: "…" }))` 的注册点，
 * 外加 DSH 实际暴露给模型的工具名。工具 schema 本身**不带来源字段**（`providerId` 是
 * LLM 提供商，不是工具来源），所以只能维护这份静态清单 —— 新增官方工具时需要补进来，
 * 界面上会以「系统默认」显示。
 */
export const BUILTIN_TOOLS = [
  'ask_user_question',
  'create_goal',
  'edit',
  'exit_plan_mode',
  'get_goal',
  'glob',
  'grep',
  'interrupt_agent',
  'job_kill',
  'job_list',
  'job_output',
  'list_agents',
  'list_mcp_resource_templates',
  'list_mcp_resources',
  'load_workspace_dependencies',
  'present',
  'pwsh',
  'read',
  'read_image',
  'read_mcp_resource',
  // PTC 传输工具：官方注册，但不受门控约束（见 TRANSPORT_TOOLS）
  'run_code',
  'schedule_create',
  'schedule_delete',
  'schedule_edit',
  'schedule_list',
  'schedule_update',
  'schedule_view',
  'send_message',
  'skill',
  'spawn_teammate',
  'subagent',
  'subagent_fork',
  'team_task_create',
  'team_task_get',
  'team_task_list',
  'team_task_update',
  'todo_write',
  'update_goal',
  'wait_agent',
  'web_fetch',
  'web_search',
  'workflow',
  'write',
]

/**
 * 「申请启用工具组」工具的名字。
 *
 * 为什么需要它：`ctx.tools.restrict()` **只能移除**工具，插件没有任何 API 能主动把
 * 某个组的工具塞进上下文；模型看不到未激活组的工具，也就无从判断自己需要它们。
 * 这个工具始终注入，模型可以显式申请 —— 它同时充当「有哪些能力可用」的目录。
 */
export const CONTROL_TOOL = 'enable_tool_group'

/**
 * PTC 传输层工具（DSH 内部称 reserved transport name）。
 *
 * PTC（Programmatic Tool Calling）预设下模型**只能**直接调用 `run_code`，其余工具
 * 通过它内部生成的 SDK 调用。它一旦被门控剔除，整个会话就没有任何可用工具 ——
 * 2026-11-05 的 dsh-mobile 会话正是这样卡死的（`unmatchedPolicy: hidden` 下它属于
 * 「未归入任何分组」的工具，被 computeDeny 剔除、被 guard 拒绝执行）。
 *
 * 另外 `ctx.tools.restrict()` 明确拒绝 reserved transport names，把它写进 deny 会让
 * 整次 restrict 抛错。所以它既不进 deny，也不受 guard 约束。
 */
export const TRANSPORT_TOOLS = ['run_code']

/** 把一段文本包成 DSH 的 content block 数组（output.render 的契约形状）。 */
function textBlocks(text) {
  return [{ type: 'text', text: String(text ?? '') }]
}

function sessionIdOf(agent) {
  try {
    return agent?.session?.id ?? agent?.session?.header?.id ?? agent?.id ?? 'unknown'
  } catch {
    return 'unknown'
  }
}

function resolveLogPath() {
  try {
    const home = process.env.DSH_HOME ?? join(homedir(), '.dsh')
    return join(home, 'tool-gate.log')
  } catch {
    return undefined
  }
}

/**
 * Normalize one entry from either tool registry generation into the small
 * catalog record tool-gate needs. DSH 0.3's `getAll()` returns full
 * ToolDefinitions (execute, output, guidance, ...); only the model-facing
 * schema fields belong in the size estimate.
 */
function catalogEntry(entry, fromDefinition) {
  if (entry === null || entry === undefined || typeof entry !== 'object') return undefined
  const name = entry.name
  if (typeof name !== 'string' || name.length === 0) return undefined
  const description = typeof entry.description === 'string' ? entry.description : ''
  let wire = entry
  if (fromDefinition) {
    // Mirrors dsh-tools projectToolSchema(): these are the fields sent to the
    // model. Do not stringify callbacks, output schemas, or guidance text.
    wire = { name, description, parameters: entry.parameters }
    if (entry.deferLoading === true) wire.deferLoading = true
  }
  let chars = 0
  try {
    chars = JSON.stringify(wire).length
  } catch {
    // A malformed definition must still be gateable by name.
    try {
      chars = JSON.stringify({ name, description }).length
    } catch {
      chars = 0
    }
  }
  return { name, chars, description }
}

/**
 * Read the complete tool catalog across DSH registry generations.
 *
 * - DSH <= 0.2: `ctx.tools.schemas()` returned the wire-shaped schemas.
 * - DSH >= 0.3: `ctx.tools.getAll()` (no scope) returns the unscoped view of
 *   the selected root. That view is not narrowed by any agent's restrict(),
 *   so gate recalculations keep seeing tools it previously denied. Do not
 *   pass an agent here: `getAll(agent)` is the post-restriction view.
 * - Before a root is mounted, `getAll()` throws TOOL_REGISTRY_UNAVAILABLE;
 *   an empty catalog is the safe fallback until tools/change retriggers us.
 */
export function readToolCatalog(service) {
  if (service === null || service === undefined) return []
  if (typeof service.schemas === 'function') {
    try {
      const schemas = service.schemas()
      if (Array.isArray(schemas)) {
        return schemas.map(entry => catalogEntry(entry, false)).filter(Boolean)
      }
    } catch {
      // Fall through to the newer API (old implementations may not have it).
    }
  }
  if (typeof service.getAll === 'function') {
    try {
      const definitions = service.getAll()
      if (Array.isArray(definitions)) {
        return definitions.map(entry => catalogEntry(entry, true)).filter(Boolean)
      }
    } catch {
      // Root is not mounted yet; tools/change will cause a fresh read.
    }
  }
  return []
}

/**
 * 装配门控。
 * @param ctx Host 插件上下文
 * @param config 已解析的插件配置
 */
export function createGate(ctx, config = {}) {
  const sticky = config?.sticky !== false
  const diagnostics = config?.diagnostics !== false
  // 默认保守：未归入任何分组的新工具照旧注入（与 cordis.patch.yml 及文档一致）；
  // 仅当显式配置 unmatchedPolicy: 'hidden' 时才默认拦截未归组工具。
  const strictWhenUnmanaged = config?.unmatchedPolicy === 'hidden'
  const rulesPath = typeof config?.rulesPath === 'string' && config.rulesPath.length > 0 ? config.rulesPath : defaultRulesPath()

  let loaded
  let startupReadError = null
  const injectedRules = config?.rules !== null && typeof config?.rules === 'object'
  if (injectedRules) {
    // 直接注入规则（测试、以及不想落文件的部署）；跳过文件读取
    const injected = config.rules
    loaded = {
      rules: {
        always: Array.isArray(injected.always) ? injected.always : [],
        never: Array.isArray(injected.never) ? injected.never : [],
        strict: Array.isArray(injected.strict) ? injected.strict : [],
        rules: Array.isArray(injected.rules) ? injected.rules : [],
      },
      markdown: '',
      created: false,
      path: rulesPath,
    }
  } else {
    try {
      loaded = loadRules(rulesPath)
    } catch (error) {
      startupReadError = error?.message ?? String(error)
      loaded = {
        rules: parseRules(DEFAULT_RULES_MD),
        markdown: '',
        created: false,
        path: rulesPath,
        readError: startupReadError,
      }
    }
  }
  let rules = loaded.rules
  const builtin = new Set(BUILTIN_TOOLS)
  const transport = new Set(TRANSPORT_TOOLS)
  const logPath = resolveLogPath()

  /** agent -> { active:Set<ruleName>, requested:Set<ruleName>, primedRules:Set<ruleName>, lift, signature } */
  const states = new Map()
  let syncing = false
  let disposed = false
  let controlToolDisposer = null
  /** 注入事件：供界面放特效 / 显示「本轮注入了几个工具」 */
  let revision = 0
  let lastInjection = null
  /** sessionId -> { active, count, chars, tools, at } */
  const sessions = new Map()
  /** 门控目录（schemas() / getAll() 里的工具名）快照 —— guard 只对这些工具负责。 */
  const catalogNames = new Set()

  function log(line) {
    if (!diagnostics) return
    try {
      ctx.logger?.info?.(`[tool-gate] ${line}`)
    } catch {
      /* logger 不可用不影响功能 */
    }
    if (logPath === undefined) return
    try {
      mkdirSync(dirname(logPath), { recursive: true })
      try {
        if (statSync(logPath).size > 2 * 1024 * 1024) writeFileSync(logPath, '')
      } catch {
        /* 首次写或 stat 失败都无所谓 */
      }
      appendFileSync(logPath, `${new Date().toISOString()} ${line}\n`)
    } catch {
      /* 诊断失败绝不影响门控 */
    }
  }

  /** 全局工具（不受任何 per-agent 限制影响），带 schema 体积。 */
  function globalTools() {
    const out = readToolCatalog(ctx.tools)
    // 刷新「门控目录」快照。根注册表暂不可用时（返回空）保留上一份快照，
    // 否则 guard 会因为目录为空而变成全放行。
    if (out.length > 0) {
      catalogNames.clear()
      for (const tool of out) catalogNames.add(tool.name)
    }
    return out
  }

  /** 该工具是否「受管」：被 never/always/strict 或某条规则的 match 覆盖。 */
  function isManaged(name) {
    if (matchesAny(name, rules.never)) return true
    if (matchesAny(name, rules.always)) return true
    if (matchesAny(name, rules.strict)) return true
    for (const rule of rules.rules) {
      if (matchesAny(name, rule.match)) return true
    }
    return false
  }

  /**
   * 单一工具的当前状态，供诊断与设置页。
   * 一个工具只属于一个组（精确名匹配），所以判定就是一次线性查找。
   */
  function statusOf(name) {
    const mode = modeOfTool(name, rules)
    // 控制工具（enable_tool_group）在 computeDeny 里是无条件放行的。这里也必须报成
    // 「系统默认」，否则界面会给它一个假状态（显示「已关闭」但实际照样注入）。
    if (name === CONTROL_TOOL || transport.has(name)) {
      return { mode: 'always', source: 'builtin', group: null, explicit: false }
    }
    if (mode === 'never') return { mode, source: 'rules.never', group: null, explicit: false }
    if (mode === 'always') return { mode, source: 'rules.always', group: null, explicit: false }
    // 2026-10-14：**显式归组优先于内置豁免**。官方自带工具（`@deepseek-ai/*` 注册的
    // read_mcp_resource / list_mcp_resources / list_mcp_resource_templates /
    // load_workspace_dependencies）同样可以被放进某个 `## rule:` 组里按需披露。
    // 原先 builtin 判定在规则循环之前，这些工具永远显示「系统默认」、界面上也没法归组；
    // 而 computeDeny / guard 判定用的是 isManaged（看 rule.match），两边状态会打架。
    for (const rule of rules.rules) {
      if (rule.match.includes(name)) return { mode, source: `rule:${rule.name}`, group: rule.name, explicit: true }
    }
    if (matchesAny(name, rules.strict)) return { mode, source: 'rules.strict', group: null, explicit: false }
    // 未归组、也未进 strict 的官方自带工具：插件层默认豁免，始终注入，不必写进 rules.md。
    // 真想关掉某个官方工具，把它写进 `## never` 即可（never 分支跑在最前面）。
    if (builtin.has(name)) return { mode: 'always', source: 'builtin', group: null, explicit: false }
    return { mode, source: 'unmatched', group: null, explicit: false }
  }

  /** 会话文本命中了哪些规则。 */
  function hitsRules(text) {
    const hay = String(text ?? '').toLowerCase()
    if (hay.length === 0) return []
    const out = []
    for (const rule of rules.rules) {
      for (const keyword of rule.keywords) {
        const needle = String(keyword).toLowerCase().trim()
        if (needle.length > 0 && hay.includes(needle)) {
          out.push(rule.name)
          break
        }
      }
    }
    return out
  }

  /** 一条规则实际能放行的工具：allow 为空 = match 全放，否则只放行与 allow 精确匹配的那部分。 */
  function allowedToolsOfRule(rule) {
    if (!Array.isArray(rule?.match)) return []
    if (!Array.isArray(rule.allow) || rule.allow.length === 0) return [...rule.match]
    return rule.match.filter((name) => matchesAny(name, rule.allow))
  }

  /** 待处理输入（inbox）：即将进入本轮/本步的用户消息。 */
  function pendingText(agent) {
    let out = ''
    try {
      for (const list of [agent?.inbox?.nextTurn, agent?.inbox?.nextStep]) {
        if (!Array.isArray(list)) continue
        for (const message of list) {
          const text = textOfContent(message?.content)
          if (isInjectedText(text)) continue
          out += stripSystemReminder(text) + '\n'
        }
      }
    } catch {
      /* inbox 不可读时退化为空文本 */
    }
    return out
  }

  /** 待处理输入里是否包含新一轮的用户真实消息（用于 sticky: false 下清空上轮显式申请组）。 */
  function hasUserNextTurn(agent) {
    try {
      const list = agent?.inbox?.nextTurn
      if (!Array.isArray(list)) return false
      for (const message of list) {
        const text = textOfContent(message?.content)
        if (!isInjectedText(text)) return true
      }
    } catch {
      /* ignore */
    }
    return false
  }

  /** 已进入历史的用户消息：用于会话恢复 / 首轮消息早于 attach 的情况。 */
  function historyText(agent) {
    try {
      const messages = agent?.session?.deriveMessages?.()
      if (!Array.isArray(messages)) return ''
      let out = ''
      for (const message of messages) {
        if (message?.role !== 'user') continue
        const text = textOfContent(message?.content)
        if (isInjectedText(text)) continue
        out += stripSystemReminder(text) + '\n'
      }
      return out
    } catch {
      return ''
    }
  }

  /** 计算本轮要剔除的工具。 */
  function computeDeny(state) {
    const deny = []
    for (const tool of globalTools()) {
      const name = tool.name
      // 控制工具自身必须始终可见，否则模型连申请入口都看不到；
      // PTC 传输工具同理，而且 restrict() 不接受 reserved transport names —— 把它写进
      // deny 会让整次 restrict 抛错，门控在该会话等于完全失效。
      if (name === CONTROL_TOOL || transport.has(name)) continue
      const mode = modeOfTool(name, rules)
      if (mode === 'always') continue
      if (mode === 'never') {
        deny.push(name)
        continue
      }
      if (activeRuleFor(name, rules, state.active) !== undefined) continue
      if (!isManaged(name)) {
        // 未被任何段落覆盖：默认保守放行；显式要求严格时剔除，
        // 但内置工具始终放行 —— 否则 unmatchedPolicy:'hidden' 会把 read/write 这类核心工具也拦掉。
        if (!strictWhenUnmanaged) continue
        if (builtin.has(name)) continue
      }
      deny.push(name)
    }
    deny.sort()
    return deny
  }

  function recompute(agent) {
    if (disposed || syncing) return
    const state = states.get(agent)
    if (state === undefined) return
    syncing = true
    try {
      const valid = new Set(rules.rules.map((rule) => rule.name))
      if (sticky) {
        // 粘性：命中过的规则在整个会话内保持激活。
        // 历史按**规则**记账：某条规则第一次出现时扫一遍历史。这点很关键 ——
        // provider 注册工具可能晚于本插件挂载，那之后才出现的规则若只扫 pending，
        // 就会漏掉「用户开头就说过」的情况。
        const unseen = rules.rules.filter((rule) => !state.primedRules.has(rule.name))
        if (unseen.length > 0) {
          const historyHits = new Set(hitsRules(historyText(agent)))
          for (const rule of unseen) {
            if (historyHits.has(rule.name)) state.active.add(rule.name)
            state.primedRules.add(rule.name)
          }
        }
        for (const name of hitsRules(pendingText(agent))) state.active.add(name)
        for (const name of state.requested) state.active.add(name)
      } else {
        const nextActive = new Set(hitsRules(pendingText(agent)))
        for (const name of state.requested) nextActive.add(name)
        state.active = nextActive
      }
      for (const name of [...state.active]) {
        if (!valid.has(name)) state.active.delete(name)
      }
      for (const name of [...state.requested]) {
        if (!valid.has(name)) state.requested.delete(name)
      }
      for (const name of [...state.primedRules]) {
        if (!valid.has(name)) state.primedRules.delete(name)
      }
      const deny = computeDeny(state)
      const applied = applyRestriction(agent, state, deny)
      if (applied) {
        recordInjection(agent, state, deny)
        snapshotSession(agent, state, deny)
      } else {
        // restrict 没装上：旧限制已经被释放，此刻实际是「全部可见」。
        // 状态快照也按实际放行来报，不能继续宣称新 deny 已生效。
        snapshotSession(agent, state, [])
      }
    } catch (error) {
      log(`recompute failed session=${sessionIdOf(agent)}: ${error?.message ?? error}`)
    } finally {
      syncing = false
    }
  }

  /**
   * 记录「本轮新注入了哪些工具」。
   * 只有当**新激活了规则**（active 增加）时才算一次注入事件 —— 这才是用户感知到的
   * 「用到某个能力 → 它的工具进来了」。sticky 模式下 active 只增不减，所以差集就是新增。
   */
  function recordInjection(agent, state, deny) {
    try {
      const before = state.lastActive instanceof Set ? state.lastActive : new Set()
      const added = [...state.active].filter((name) => !before.has(name))
      state.lastActive = new Set(state.active)
      if (added.length === 0) return

      const denied = new Set(deny)
      const injected = globalTools().filter((tool) => !denied.has(tool.name))
      revision += 1
      lastInjection = {
        revision,
        at: Date.now(),
        sessionId: sessionIdOf(agent),
        rules: added.sort(),
        count: injected.length,
        chars: injected.reduce((sum, tool) => sum + tool.chars, 0),
        tools: injected.map((tool) => tool.name).sort(),
      }
    } catch {
      /* 特效信号失败不影响门控 */
    }
  }

  /** 每个会话当前实际注入了哪些工具：状态栏图标要显示的就是这个。 */
  function snapshotSession(agent, state, deny) {
    try {
      const denied = new Set(deny)
      const injected = globalTools().filter((tool) => !denied.has(tool.name))
      sessions.set(sessionIdOf(agent), {
        active: [...state.active].sort(),
        count: injected.length,
        chars: injected.reduce((sum, tool) => sum + tool.chars, 0),
        tools: injected.map((tool) => tool.name).sort(),
        at: Date.now(),
      })
    } catch {
      /* ignore */
    }
  }

  function applyRestriction(agent, state, deny) {
    const scoped = agent?.ctx?.get?.('tools')
    if (scoped === undefined || scoped === null || typeof scoped.restrict !== 'function') return true

    const signature = deny.join('\n')
    if (signature === state.signature) return true

    let lift
    try {
      // 空 deny 不调用 restrict（官方实现把空过滤器视为配置错误），改为摘掉旧限制。
      lift = deny.length > 0 ? scoped.restrict({ deny }) : () => {}
    } catch (error) {
      // 保守放行：装不上限制时保持工具可见，而不是让会话失去能力。
      log(`restrict failed session=${sessionIdOf(agent)}: ${error?.message ?? error}`)
      const previous = state.lift
      state.lift = () => {}
      state.signature = null
      try {
        previous?.()
      } catch {
        /* 旧限制回收失败也不影响放行 */
      }
      return false
    }
    const previous = state.lift
    state.lift = lift
    state.signature = signature
    try {
      previous?.()
    } catch {
      /* 旧限制回收失败不影响新限制 */
    }
    log(`session=${sessionIdOf(agent)} active=[${[...state.active].sort().join(',')}] deny=${deny.length}`)
    return true
  }

  function attach(agent) {
    if (disposed || agent === null || agent === undefined || states.has(agent)) return
    const agentCtx = agent.ctx
    if (agentCtx === undefined || agentCtx === null || typeof agentCtx.get !== 'function') return
    states.set(agent, { active: new Set(), requested: new Set(), primedRules: new Set(), lift: () => {}, signature: null })
    log(`attach session=${sessionIdOf(agent)}`)
    try {
      agentCtx.effect?.(() => () => detach(agent), 'tool-gate:agent')
    } catch {
      /* 注册失败不影响已建立的门控 */
    }
    recompute(agent)
  }

  function detach(agent) {
    const state = states.get(agent)
    if (state === undefined) return
    states.delete(agent)
    sessions.delete(sessionIdOf(agent))
    try {
      state.lift?.()
    } catch {
      /* 回收失败无副作用 */
    }
  }

  // ---- 事件接线 ----
  function use(fn, label) {
    try {
      ctx.effect(fn, label)
    } catch (error) {
      log(`effect "${label}" failed: ${error?.message ?? error}`)
    }
  }

  use(() => ctx.on('agent/created', (payload) => attach(payload?.agent)), 'created')
  use(
    () =>
      ctx.on('agent/inbox/inserted', (payload) => {
        const agent = payload?.agent
        if (agent === undefined) return
        if (!sticky && hasUserNextTurn(agent)) {
          states.get(agent)?.requested?.clear()
        }
        recompute(agent)
      }),
    'inbox',
  )
  use(
    () =>
      ctx.on('tools/change', () => {
        // 即使还没有 attach 任何 agent，也要先刷新目录快照：新工具第一次被调用时
        // guard 依赖 catalogNames 判断“这个工具归门控管”，过期快照会直接放行。
        globalTools()
        for (const agent of [...states.keys()]) recompute(agent)
      }),
    'tools-change',
  )
  use(() => ctx.on('agent/disposed', (payload) => detach(payload?.agent)), 'disposed')

  // 全局 guard：执行期兜底，只在「未激活」时拒绝，并给出可读理由。
  function guard(exec) {
    try {
      const name = exec?.name
      if (typeof name !== 'string') return undefined
      // 控制工具始终放行（与 computeDeny 的豁免保持一致）
      if (name === CONTROL_TOOL) return undefined
      // ── 披露 ≠ 执行权限 ──────────────────────────────────────────────
      // 本插件只决定「工具 schema 进不进模型上下文」，不发放任何执行许可：sandbox、
      // approval 预设、tools/pre-execute 管线都不归这里管。下面两条例外只是别把工具
      // 误判成「未归组」，不改变、也不绕过任何权限判定。
      //
      // ① PTC 传输层：run_code 是 DSH 的 reserved transport（官方 restrict() 明确拒绝
      //    管理它），PTC 会话里模型只能直接调它；它被 guard 拒绝 = 整个会话没有任何
      //    可用工具。而它程序内部的每次工具调用仍逐个走官方 guarded pipeline 和本插件
      //    的 guard，披露粒度不变。
      if (transport.has(name)) return undefined
      const agent = exec?.agent
      if (agent === undefined || !states.has(agent)) return undefined
      const mode = modeOfTool(name, rules)
      if (mode === 'always') return undefined
      if (mode === 'never') {
        return `工具 "${name}" 被披露规则设为「始终不注入」。要使用它，请编辑 ${rulesPath} 的 ## never 段落。`
      }
      // ② 门控目录外的工具：目录来自工具注册表（插件 / provider / MCP 注册的
      //    工具）。DSH 内核工具与 agent preset 注册的传输层不在其中（0.2.2 起内核工具
      //    按 agent scope 注册），门控拿不到它们的注册来源、无法安全判定，按插件
      //    README 的「官方内置工具始终豁免」放行（`## never` 已在上面先行拦截）。
      //    它们本来也不在 computeDeny 的遍历范围里，restrict 也管不到它们，这里放行
      //    只是让 guard 与 computeDeny 保持一致，受管工具不会漏网。
      if (!catalogNames.has(name)) {
        globalTools()
        if (!catalogNames.has(name)) return undefined
      }
      const state = states.get(agent)
      if (activeRuleFor(name, rules, state.active) !== undefined) return undefined
      recompute(agent)
      if (activeRuleFor(name, rules, states.get(agent)?.active ?? new Set()) !== undefined) return undefined
      // 与 computeDeny 保持**完全一致**的判定：未归组时默认拒绝，但内置工具始终豁免。
      // （少了 builtin 这一句，就会出现「工具明明还在上下文里，guard 却拒绝执行」的矛盾。）
      if (!isManaged(name)) {
        if (!strictWhenUnmanaged) return undefined
        if (builtin.has(name)) return undefined
      }

      // 给出该工具所属规则的触发词示例，便于模型/用户补一句
      let hint = ''
      for (const rule of rules.rules) {
        if (!matchesAny(name, rule.match)) continue
        const samples = rule.keywords.slice(0, 3)
        if (samples.length > 0) hint = `（例如提到「${samples.join('」「')}」）`
        break
      }
      return `工具 "${name}" 属于渐进式披露：默认不注入上下文，用户表达相关需求后本轮自动放行${hint}。`
    } catch {
      return undefined
    }
  }
  use(() => {
    if (typeof ctx.tools?.guard !== 'function') return undefined
    return ctx.tools.guard(guard)
  }, 'guard')

  use(
    () => () => {
      if (disposed) return
      disposed = true
      // 热重载（patchReload: live）会销毁本实例再挂新的。watcher 不在这里停掉的话，
      // 旧实例会继续监听 rules.md，每次保存都多一条重载日志（实测 2026-11-05 重载后
      // 出现两个 watcher），并且旧闭包一直持有 rules/agents 引用。
      stopWatching()
      disposeControlTool()
      for (const agent of [...states.keys()]) detach(agent)
    },
    'teardown',
  )

  // 插件加载时已经活着的 agent（热挂载 / 重启恢复）。
  try {
    for (const agent of ctx.get?.('agents')?.list?.() ?? []) attach(agent)
  } catch (error) {
    log(`initial agent scan failed: ${error?.message ?? error}`)
  }

  /**
   * 重新读规则文件并让所有会话重算。
   * 不做同 tick 去重：连续两次写入后第二次 reload 若被吞掉，内存规则会停留在
   * 第一次的结果，与磁盘分裂；多读一次小文件远比分叉安全。
   */
  function reloadRules() {
    // 规则是直接注入的（测试/特殊部署）：没有文件可重载，保持现状
    if (injectedRules) return rules
    let nextLoaded
    try {
      nextLoaded = loadRules(rulesPath)
    } catch (error) {
      log(`规则重载读取失败（已保留内存旧规则）：${error?.message ?? String(error)}`)
      return rules
    }
    const prevDescription = controlToolDescription()
    loaded = nextLoaded
    rules = loaded.rules
    for (const agent of [...states.keys()]) recompute(agent)
    if (!disposed && controlToolDescription() !== prevDescription) {
      registerControlTools()
    }
    log(
      `rules reloaded path=${rulesPath} always=${rules.always.length} never=${rules.never.length} strict=${rules.strict.length} rules=${rules.rules.length}`,
    )
    return rules
  }

  // ── 规则文件监听 ────────────────────────────────────────────────
  // 直接编辑 rules.md（比如让 LLM 整理分组）后**立刻生效**，不用重启 DSH。
  // 监听**目录**而不是文件：编辑器保存常用「写临时文件 + rename 替换」，
  // 直接监听文件在替换后就失效了。300ms 防抖，避免一次保存触发多次重载。
  let watcher = null
  let watchTimer = null
  function startWatching() {
    if (config?.watch === false || injectedRules) return
    try {
      const dir = dirname(rulesPath)
      const base = basename(rulesPath)
      mkdirSync(dir, { recursive: true })
      watcher = watch(dir, (_event, filename) => {
        if (filename !== null && filename !== undefined && String(filename) !== base) return
        if (watchTimer !== null) clearTimeout(watchTimer)
        watchTimer = setTimeout(() => {
          watchTimer = null
          try {
            reloadRules()
          } catch (error) {
            log(`规则重载失败：${error?.message ?? String(error)}`)
          }
        }, 300)
      })
      if (typeof watcher.on === 'function') {
        watcher.on('error', (error) => log(`规则文件监听出错：${error?.message ?? String(error)}`))
      }
      log(`watching rules file dir=${dir}`)
    } catch (error) {
      log(`无法监听规则文件 ${rulesPath}：${error?.message ?? String(error)}`)
    }
  }
  startWatching()

  // ── 「申请启用工具组」工具 ──────────────────────────────────────
  // 描述里列出全部组、用途和触发词 —— 这份「能力目录」每轮都随工具一起注入，
  // 于是模型即使看不到那些工具，也知道有哪些能力可以申请。
  function controlToolDescription() {
    const lines = []
    for (const rule of rules.rules) {
      const sample = rule.keywords.slice(0, 4).join(' / ')
      const purpose = typeof rule.desc === 'string' && rule.desc.trim().length > 0 ? ` — ${rule.desc.trim()}` : ''
      lines.push(`- ${rule.name}（${allowedToolsOfRule(rule).length} 个工具）${purpose}`)
      lines.push(`  触发词：${sample.length > 0 ? sample : '（无，只能申请）'}`)
    }
    return [
      '主动申请启用一组按需披露的插件工具。',
      '',
      '这些工具默认不进上下文（节省 schema 体积）。如果你判断当前任务需要其中某一组，',
      '但用户没有说出对应的触发词，就调用本工具申请；它们会从下一轮开始可用。',
      '不确定某组里有哪些工具时，先传 inspect: true 查看清单（只查询、不启用）；',
      '申请成功时返回值里也会带上本次涉及的工具名。',
      '',
      '可申请的组：',
      ...lines,
    ].join('\n')
  }

  /** 把 enable_tool_group 的返回值渲染成模型可读文本（必须是 content block 数组，见下）。 */
  function renderGroupResult(value) {
    const result = value ?? {}
    const enabled = Array.isArray(result.enabled) ? result.enabled : []
    const failed = Array.isArray(result.failed) ? result.failed : []
    const tools = Array.isArray(result.tools) ? result.tools : []
    const lines = []
    if (typeof result.note === 'string' && result.note.length > 0) lines.push(result.note)
    if (enabled.length > 0) lines.push(`已启用：${enabled.join('、')}`)
    if (failed.length > 0) lines.push(`未找到的组：${failed.join('、')}`)
    if (tools.length > 0) lines.push(`涉及工具（${tools.length} 个）：`, ...tools.map((name) => `- ${name}`))
    return lines.length > 0 ? lines.join('\n') : '(无输出)'
  }

  function disposeControlTool() {
    const prev = controlToolDisposer
    controlToolDisposer = null
    if (prev === null || prev === undefined) return
    try {
      if (typeof prev === 'function') prev()
      else if (typeof prev.dispose === 'function') prev.dispose()
    } catch {
      /* 注销失败不影响后续重新注册或卸载 */
    }
  }

  /**
   * 注册控制工具。**手工构造 definition** —— 不 import `@deepseek-ai/dsh-tools` 的
   * `defineTool`：profile 的 node_modules 里没有这个包（link 安装的插件解析不到），
   * 而且会引入版本耦合。这里按 defineTool 的输出形状构造。
   *
   * 任何失败都只降级为「没有这个工具」，不影响门控主流程。
   */
  function registerControlTools() {
    if (disposed) return
    const service = ctx.tools
    if (typeof service?.register !== 'function') {
      log('ctx.tools.register 不可用，跳过控制工具注册')
      return
    }
    disposeControlTool()
    /** 单个工具的注册失败只降级为「没有这个工具」，不影响门控主流程。 */
    function registerOne(definition) {
      try {
        controlToolDisposer = service.register(definition) ?? null
        log(`registered control tool name=${definition.name}`)
      } catch (error) {
        log(`控制工具 ${definition.name} 注册失败：${error?.message ?? String(error)}`)
      }
    }
    const definition = {
      name: CONTROL_TOOL,
      description: controlToolDescription(),
      parameters: {
        type: 'object',
        properties: {
          groups: {
            type: 'array',
            items: { type: 'string' },
            description: '要启用的工具组名称，可以多个；inspect 时传空数组表示查看全部组',
          },
          inspect: {
            type: 'boolean',
            description: '只查询该组包含哪些工具，不启用（省略或 false = 正常申请启用）',
          },
          reason: {
            type: 'string',
            description: '为什么要用它们，一句话即可',
          },
        },
        required: ['groups'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            enabled: { type: 'array', items: { type: 'string' } },
            failed: { type: 'array', items: { type: 'string' } },
            tools: { type: 'array', items: { type: 'string' } },
            note: { type: 'string' },
          },
          required: ['enabled', 'failed', 'tools', 'note'],
          additionalProperties: false,
        },
        // output.render 必须返回 **content block 数组**：返回字符串会在下游
        // （DSH 的 tools/post-execute 钩子对 result.content 调 .some()）抛
        // 「content.some is not a function」，工具调用整个失败。
        render: (_args, value) => textBlocks(renderGroupResult(value)),
      },
      execute: async (args, exec) => {
        const agent = exec?.agent
        const state = agent === undefined ? undefined : states.get(agent)
        const inspect = args?.inspect === true
        const requested = (Array.isArray(args?.groups) ? args.groups : [])
          .map((item) => String(item ?? '').trim())
          .filter((item) => item.length > 0)
        // 仅 inspect=true 时允许传空数组查看全部组；申请启用必须显式指定组名，防绕过门控
        if (!inspect && requested.length === 0) {
          return {
            enabled: [],
            failed: [],
            tools: [],
            note: '申请启用时必须显式指定 groups 组名；若想查看当前可用组清单，请传 inspect: true。',
          }
        }
        const targets = requested.length > 0 ? requested : rules.rules.map((rule) => rule.name)
        if (!inspect && state === undefined) {
          return {
            enabled: [],
            failed: [],
            tools: [],
            note: '当前会话尚未接入工具门控，未能启用任何工具组；请确认工具披露功能已开启并重新打开会话。',
          }
        }
        const enabled = []
        const failed = []
        const tools = new Set()
        for (const name of targets) {
          const rule = rules.rules.find((item) => item.name === name)
          if (rule === undefined) {
            failed.push(name)
            continue
          }
          for (const tool of allowedToolsOfRule(rule)) tools.add(tool)
          if (inspect) continue
          if (state !== undefined) {
            state.active.add(rule.name)
            state.requested.add(rule.name)
          }
          enabled.push(rule.name)
        }
        if (!inspect && state !== undefined && agent !== undefined) recompute(agent)
        const list = [...tools].sort()
        const note = inspect
          ? `只查询、未启用。确认需要后去掉 inspect 再调用一次，工具会从下一轮开始可用。`
          : `已申请 ${enabled.length} 个组 / ${list.length} 个工具，从下一轮开始可用。`
        log(
          `control tool session=${agent === undefined ? '?' : sessionIdOf(agent)} ` +
            `${inspect ? 'inspect' : 'enable'} enabled=[${enabled.join(',')}] failed=[${failed.join(',')}] tools=${list.length}`,
        )
        return { enabled, failed, tools: list, note }
      },
    }
    registerOne(definition)
  }
  registerControlTools()

  /** 停止监听（插件卸载时用）。 */
  function stopWatching() {
    if (watchTimer !== null) {
      clearTimeout(watchTimer)
      watchTimer = null
    }
    if (watcher !== null) {
      try {
        watcher.close()
      } catch {
        /* 关不掉也不影响主流程 */
      }
      watcher = null
    }
  }

  /** 所有工具及其当前披露状态（设置页用）。 */
  function listTools() {
    return globalTools()
      .map((tool) => {
        const status = statusOf(tool.name)
        return {
          name: tool.name,
          chars: tool.chars,
          mode: status.mode,
          source: status.source,
          group: status.group,
          explicit: status.explicit,
          description: tool.description ?? '',
        }
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  /** 组视图：一类工具一条注入规则（设置页按组编辑用）。 */
  function groupsForUi() {
    return listGroups(rules, listTools())
  }

  /**
   * 保存一个分组。分组不存在时**新建**（这就是「+ 新建分组」的入口）；
   * 已存在时只覆盖传进来的字段，没传的沿用现值。
   */
  function saveGroup(name, patch) {
    const group = typeof name === 'string' ? name.trim() : ''
    if (group.length === 0) return { ok: false, error: '缺少分组名' }
    const blocked = rulesWriteBlocked()
    if (blocked !== null) return blocked
    const existing = rules.rules.find((item) => item.name === group)
    const merged = {
      match: Array.isArray(patch?.match) ? patch.match : (existing?.match ?? []),
      keywords: Array.isArray(patch?.keywords) ? patch.keywords : (existing?.keywords ?? []),
      allow: Array.isArray(patch?.allow) ? patch.allow : (existing?.allow ?? []),
      // desc 没传就沿用现值：界面上的分组编辑不带这个字段，不能因此把用途说明抹掉
      desc: typeof patch?.desc === 'string' ? patch.desc : (existing?.desc ?? ''),
    }
    if (merged.match.length === 0) return { ok: false, error: '分组至少要有一个 match 模式，否则它管不到任何工具' }
    const current = readMarkdownSafe()
    const next = applyGroupRule(current, group, merged)
    if (next === current) return { ok: true, changed: false }
    saveRules(next, rulesPath)
    reloadRules()
    return { ok: true, changed: true }
  }

  /** 删除一个分组（整段移除；工具会回到「未归属」= 永不注入）。 */
  function dropGroup(name) {
    const group = typeof name === 'string' ? name.trim() : ''
    if (group.length === 0) return { ok: false, error: '缺少分组名' }
    const blocked = rulesWriteBlocked()
    if (blocked !== null) return blocked
    const current = readMarkdownSafe()
    const next = removeGroup(current, group)
    if (next === current) return { ok: false, error: `找不到分组「${group}」` }
    saveRules(next, rulesPath)
    reloadRules()
    return { ok: true, changed: true }
  }

  /** 重命名一个分组。 */
  function renameGroupTo(from, to) {
    const source = typeof from === 'string' ? from.trim() : ''
    const target = typeof to === 'string' ? to.trim() : ''
    if (source.length === 0 || target.length === 0) return { ok: false, error: '缺少分组名' }
    if (source === target) return { ok: true, changed: false }
    if (rules.rules.some((item) => item.name === target)) return { ok: false, error: `已存在同名分组「${target}」` }
    const blocked = rulesWriteBlocked()
    if (blocked !== null) return blocked
    const current = readMarkdownSafe()
    const next = renameGroup(current, source, target)
    if (next === current) return { ok: false, error: `找不到分组「${source}」` }
    saveRules(next, rulesPath)
    reloadRules()
    return { ok: true, changed: true }
  }

  /**
   * 把某个工具改归到指定组（设置页「全部工具」里的分组下拉）。
   * 写的是该组 match 里的**显式条目**，activeRuleFor 会优先采纳它。
   */
  function assignTool(tool, group) {
    const target = typeof tool === 'string' ? tool.trim() : ''
    const name = typeof group === 'string' ? group.trim() : ''
    if (target.length === 0) return { ok: false, error: '缺少 tool' }
    if (name.length === 0) return { ok: false, error: '缺少 group' }
    const blocked = rulesWriteBlocked()
    if (blocked !== null) return blocked
    const current = readMarkdownSafe()
    const next = assignToolToGroup(current, target, name)
    if (next === current) return { ok: true, changed: false }
    saveRules(next, rulesPath)
    reloadRules()
    return { ok: true, changed: true }
  }
  // 诊断：未被任何规则覆盖、也不在内置白名单里的工具 —— 通常是新装的插件。
  const unmanaged = globalTools()
    .map((tool) => tool.name)
    .filter((name) => !isManaged(name) && !builtin.has(name))
    .sort()

  if (startupReadError !== null) {
    log(`启动读取规则文件失败（已保留原文件未覆写）：${startupReadError}`)
  }
  log(
    `mounted rules=${rulesPath}${loaded.created ? ' (已生成默认规则)' : ''} ` +
      `always=${rules.always.length} never=${rules.never.length} strict=${rules.strict.length} rules=${rules.rules.length} ` +
      `sticky=${sticky} unmatchedPolicy=${strictWhenUnmanaged ? 'hidden' : 'visible'}`,
  )
  if (unmanaged.length > 0) log(`unmanaged tools=[${unmanaged.join(',')}]`)

  return {
    attach,
    detach,
    recompute,
    reloadRules,
    listTools,
    listGroups: groupsForUi,
    saveGroup,
    stopWatching,
    dropGroup,
    renameGroupTo,
    assignTool,
    gateRevision: () => revision,
    gateInjection: () => lastInjection,
    gateSessions: () => Object.fromEntries(sessions),
    rules: () => rules,
    rulesPath: () => rulesPath,
    readRules: () => {
      if (loaded.readError !== undefined) throw new Error(loaded.readError)
      return { markdown: loaded.markdown }
    },
    writeRules: (markdown) => {
      const blocked = rulesWriteBlocked()
      if (blocked !== null) return blocked
      saveRules(markdown, rulesPath)
      reloadRules()
      return { ok: true }
    },
    unmanaged: () => unmanaged.slice(),
    snapshot() {
      return [...states.entries()].map(([agent, state]) => ({
        session: sessionIdOf(agent),
        active: [...state.active].sort(),
        deny: state.signature,
      }))
    },
  }

  function readMarkdownSafe() {
    try {
      return loaded.markdown
    } catch {
      return ''
    }
  }

  /**
   * 启动时规则文件读了但失败（权限/占用等非 ENOENT 错误）→ loaded.markdown 是空串。
   * 此时任何“读出来改一改再写回”的操作都会把用户原有规则清空；与 admin 的
   * tool-mode 路由一样，全部拒绝写入，等下一次成功重载再说。
   */
  function rulesWriteBlocked() {
    if (loaded.readError === undefined) return null
    return { ok: false, error: `规则文件读取失败，已中止写入以免覆盖原文件：${loaded.readError}` }
  }
}
