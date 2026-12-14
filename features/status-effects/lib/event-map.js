/**
 * dsh-status-effects — 会话事件 → 动效事件（纯逻辑，无 DSH 依赖，可单测）
 *
 * 输入是官方 `ctx.on('session/event', (session, event) => …)` 的载荷，输出是
 * 「客户端该播哪种动效」。事件词汇照抄本机已验证的用法
 * （plugins/desktop/dsh-select-tools/lib/dsh-activity.js，与 dsh-pet 的
 * src/event-projection.ts 同源）：
 *
 *   turn/end  data.reason.kind = completed | error | max-tokens | interrupted | blocked | aborted
 *   tool/call data.callId / data.name
 *   tool/result data.message.toolCallId（或 data.callId）
 *
 * 只做三件事的映射，不做节流、不碰 DOM、不读时间 —— 便于自测。
 */

/** 向用户提问的工具名（精确匹配）。 */
export const ASK_TOOLS = Object.freeze(['ask_user_question'])

/** 提问类工具的前缀（精确名之外再兜一层，MCP/第三方提问工具也能认出来）。 */
export const ASK_PREFIXES = Object.freeze(['ask_user'])

/** 视作「失败」的轮次结束原因；其余（aborted / interrupted）按用户自己停处理，保持安静。 */
export const FAILURE_REASONS = Object.freeze(['error', 'max-tokens', 'blocked'])

/**
 * 子代理（subagent）会话不参与动效。
 *
 * 子代理跑起来会密集地调工具、结束轮次，若一并播放，"工具光轨""完成烟花"会被
 * 子代理刷屏 —— 而用户眼前看的是主会话。dsh-pet / dsh-select-tools 同样这么过滤。
 */
export function isSubagentSession(session) {
  return session?.header?.origin === 'subagent'
}

/** 工具名是否属于「向用户提问」。 */
export function isAskTool(name) {
  const compact = String(name ?? '').trim()
  if (compact === '') return false
  if (ASK_TOOLS.includes(compact)) return true
  const lower = compact.toLowerCase()
  return ASK_PREFIXES.some((prefix) => lower.startsWith(prefix))
}

/** 从 tool/result 载荷里取它对应的 callId（官方两种形态都认）。 */
export function resultCallId(event) {
  const message = event?.data?.message ?? {}
  const raw = message.toolCallId ?? event?.data?.callId ?? ''
  const callId = String(raw ?? '')
  return callId === '' ? undefined : callId
}

/**
 * 投影一条官方会话事件。
 *
 * @returns {{kind: 'complete'|'error'|'tool'|'ask', reason?: string, name?: string, callId?: string}|undefined}
 *   无法理解的事件（或刻意保持安静的事件）返回 undefined。
 */
export function projectEffect(event) {
  switch (event?.type) {
    case 'turn/end': {
      const reason = String(event?.data?.reason?.kind ?? '')
      if (reason === 'completed') return { kind: 'complete' }
      if (FAILURE_REASONS.includes(reason)) return { kind: 'error', reason }
      // aborted（用户按了停止）/ interrupted / 未知：安静收场，不报完成也不报失败。
      return undefined
    }
    case 'tool/call': {
      const name = String(event?.data?.name ?? '')
      const callId = String(event?.data?.callId ?? '')
      const detail = callId === '' ? {} : { callId }
      if (isAskTool(name)) return { kind: 'ask', name, ...detail }
      return { kind: 'tool', name, ...detail }
    }
    default:
      return undefined
  }
}

/** 只保留最近 N 条事件，避免长时间运行后无界增长。 */
export const MAX_EVENTS = 40

/**
 * 「等用户回答」的最长保鲜期。
 *
 * 正常路径由 tool/result 结算；但若结果事件丢了、或 callId 对不上，状态会滞留 ——
 * 表现是那圈呼吸光环一直亮着、永不消失。超过这个时长的待回答一律视为失效。
 */
export const MAX_ASK_AGE_MS = 5 * 60 * 1000

/**
 * 事件表：单调递增的 id + 环形裁剪。
 *
 * 客户端按 `id > since` 拉增量，因此 id 必须只增不减；裁剪只影响"落后太多的客户端"
 * （它拿到的增量会变少，但不会再重放旧动画 —— 丢帧好过刷屏）。
 */
export function createEventLog({ max = MAX_EVENTS, now = () => Date.now() } = {}) {
  let nextId = 0
  let events = []
  return {
    /** 追加一条动效事件，返回它本身（含 id 与 at）。 */
    push(kind, extra = {}) {
      nextId += 1
      const entry = { id: nextId, kind, at: now(), ...extra }
      events.push(entry)
      if (events.length > max) events = events.slice(events.length - max)
      return entry
    },
    /** 客户端拉增量：只要 id 大于 since 的。 */
    since(lastId) {
      const floor = Number.isFinite(lastId) ? Number(lastId) : 0
      return events.filter((entry) => entry.id > floor)
    },
    /** 历史最大 id —— 客户端刷新后用它对齐基线，不重放旧动画。 */
    revision() {
      return nextId
    },
    clear() {
      events = []
    },
  }
}

/**
 * 「正在等用户回答」的待办表（按会话）。
 *
 * 提问类工具调用进、对应的 tool/result 或轮次结束出。宿主把当前是否有待回答暴露给
 * 客户端，客户端据此显示/收起柔和光环 —— 这才是"提问状态"本身，而不只是一次性闪烁。
 */
export function createPendingAsks() {
  /** @type {Map<string, {callId: string, name: string, at: number}>} */
  const bySession = new Map()
  return {
    /** 提问工具开始调用。 */
    start(sessionId, callId, name, at) {
      const key = String(sessionId ?? '')
      if (key === '') return
      bySession.set(key, { callId: String(callId ?? ''), name: String(name ?? ''), at })
    },
    /** 某个 callId 的提问有结果了。 */
    settle(sessionId, callId) {
      const key = String(sessionId ?? '')
      const current = bySession.get(key)
      if (current === undefined) return
      if (callId !== undefined && current.callId !== '' && current.callId !== callId) return
      bySession.delete(key)
    },
    /** 整轮结束/会话销毁：清掉该会话的待回答。 */
    clear(sessionId) {
      bySession.delete(String(sessionId ?? ''))
    },
    /** 当前是否有待回答；多个会话同时等待时取最近开始的那个。顺带清掉过期残留。 */
    current(now = Date.now()) {
      let newest
      for (const [key, value] of bySession.entries()) {
        if (now - value.at > MAX_ASK_AGE_MS) {
          bySession.delete(key) // 结果事件丢了也不至于让光环永远亮着
          continue
        }
        if (newest === undefined || value.at >= newest.at) newest = value
      }
      return newest
    },
    size() {
      return bySession.size
    },
  }
}
