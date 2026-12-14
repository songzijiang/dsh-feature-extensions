// 「本对话累计花费」的会话投影（session projection）。
//
// 为什么用投影：要按**每次请求自己的路由与时段**计价，就必须看见整个会话日志。
// 官方已有的 `tokenUsage` 投影只给四个 token 桶、不带路由；客户端能拿到的聊天
// 快照只覆盖已加载的那一页。所以这里按官方扩展点注册一个自己的投影，宿主在
// 追加事件时增量折叠，客户端用 useProjection('turnCost') 直接读。
//
// 折叠规则与 dsh-token-meter 的 tokenUsage 对齐（本项目不能 import @deepseek-ai/*，
// 所以是等价的独立实现）：
//   * `assistant/message` / `assistant/attempt` 贡献本次 attempt 的用量；
//   * 同 turn/step 的后续样本**替换**前一个（不是相加），`llm/retry-started` 清掉
//     替换槽，让重试的那次累加进来；
//   * 路由取自 `assistant/message` 的 `message.source`（provider/model），拿不到就
//     只计 token 不计价 —— 宁可不计价，也不拿别的渠道的 token 套 DeepSeek 价目表。
//
// 状态与视图 schema 用「鸭子类型」的 { parse } 对象：宿主只要求 schema 有 parse
// （投影恢复时 stateSchema.parse、出网时 viewSchema.parse），本项目没有 zod 依赖。
// 这里刻意做成宽容解析：缓存里存的旧状态缺字段就补零，绝不因为一个坏字段让整个
// 会话视图打不开。

import { isOfficial, isPeak, PRO_FOLDED_AT_MS, spendOf } from './pricing.mjs'

/** 投影 key：客户端 `useProjection('turnCost')` 用的就是它。 */
export const TURN_COST_PROJECTION_KEY = 'turnCost'

/** 状态版本：折叠口径变了就 +1（缓存层据此丢弃旧行）。 */
export const TURN_COST_STATE_VERSION = 1

const BUCKET_KEYS = ['uncachedInputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens']

const emptyBuckets = () => ({ uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })

/** 一个新会话的初始状态。 */
export function initialTurnCostState() {
  return {
    totals: emptyBuckets(),
    costCny: 0,
    pricedTokens: 0,
    unpricedTokens: 0,
    peakTokens: 0,
    offPeakTokens: 0,
    requests: 0,
    pricedRequests: 0,
    routes: [],
    last: null,
  }
}

const bucketSum = (buckets) => BUCKET_KEYS.reduce((sum, key) => sum + (buckets[key] ?? 0), 0)

const count = (value) => (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined)

/** 从一次 attempt 的用量样本里取出四个桶；形状不对返回 undefined。 */
export function bucketsOf(usage) {
  if (usage === null || typeof usage !== 'object') return undefined
  const input = count(usage.inputTokens)
  const output = count(usage.outputTokens)
  if (input === undefined || output === undefined) return undefined
  const cacheRead = usage.cacheReadTokens === undefined ? 0 : count(usage.cacheReadTokens)
  const cacheWrite = usage.cacheWriteTokens === undefined ? 0 : count(usage.cacheWriteTokens)
  if (cacheRead === undefined || cacheWrite === undefined) return undefined
  return {
    uncachedInputTokens: input,
    outputTokens: output,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
  }
}

/** 流里最后一个带 usage 的 chunk（等价于官方的 lastAssistantStreamChunk(stream,'usage')）。 */
export function lastStreamUsage(stream) {
  if (!Array.isArray(stream)) return undefined
  for (let index = stream.length - 1; index >= 0; index -= 1) {
    const chunk = stream[index]
    if (chunk === null || typeof chunk !== 'object') continue
    if (chunk.usage !== null && typeof chunk.usage === 'object') return chunk.usage
  }
  return undefined
}

/** 一次结算事件携带的用量：v2 在 event.data.usage，旧格式在流里。 */
export function usageOfEvent(event) {
  const data = event?.data
  if (data === null || typeof data !== 'object') return undefined
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return undefined
  return data.usage ?? lastStreamUsage(data.stream)
}

/** 一次结算事件的路由（`message.source` 里的 provider/model）。 */
export function routeOfEvent(event) {
  const source = event?.data?.message?.source
  if (source === null || typeof source !== 'object') return undefined
  if (typeof source.provider !== 'string' || source.provider.length === 0) return undefined
  if (typeof source.model !== 'string' || source.model.length === 0) return undefined
  return { provider: source.provider, model: source.model }
}

const routeKeyOf = (route) => `${route.provider}\u0000${route.model}`

/** 在路由表里加/减一次请求的贡献。 */
function addRoute(routes, route, tokens, costCny, requests) {
  const key = routeKeyOf(route)
  const next = routes.map((entry) => ({ ...entry }))
  let target = next.find((entry) => routeKeyOf(entry) === key)
  if (target === undefined) {
    if (requests <= 0) return next
    next.push({ provider: route.provider, model: route.model, requests: 0, totalTokens: 0, costCny: 0 })
    target = next[next.length - 1]
  }
  target.requests += requests
  target.totalTokens += tokens
  target.costCny += costCny
  return next.filter((entry) => entry.requests > 0)
}

/**
 * 折叠一个事件。纯函数：同一批事件必然得到同一状态（价格表固定，时段取自
 * 事件自己的 time，所以回放与在线一致）。
 */
export function applyTurnCostEvent(state, event) {
  if (event === null || typeof event !== 'object') return state
  if (state === null || typeof state !== 'object') return state

  if (event.type === 'llm/retry-started') {
    const last = state.last
    if (last === null || last === undefined) return state
    if (last.turn !== event.data?.turn || last.step !== event.data?.step) return state
    return { ...state, last: null }
  }
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return state

  const buckets = bucketsOf(usageOfEvent(event))
  if (buckets === undefined) return state
  const turn = event.data?.turn
  const step = event.data?.step
  if (typeof turn !== 'number' || typeof step !== 'number') return state

  const tokens = bucketSum(buckets)
  const atMs = typeof event.time === 'number' ? event.time : Date.now()
  const route = routeOfEvent(event)
  const priced = route !== undefined && isOfficial(route.provider)
  const peak = priced ? isPeak(atMs) : false
  const costCny = priced ? spendOf(buckets, route.model, atMs).costCny : 0

  // 先把同一个 attempt 的上一次贡献扣掉（替换语义）。
  const previous = state.last !== null && state.last !== undefined && state.last.turn === turn && state.last.step === step ? state.last : null
  const totals = { ...state.totals }
  let nextCost = state.costCny
  let pricedTokens = state.pricedTokens
  let unpricedTokens = state.unpricedTokens
  let peakTokens = state.peakTokens
  let offPeakTokens = state.offPeakTokens
  let requests = state.requests
  let pricedRequests = state.pricedRequests
  let routes = state.routes ?? []
  if (previous !== null) {
    for (const key of BUCKET_KEYS) totals[key] -= previous.buckets[key] ?? 0
    nextCost -= previous.costCny
    const prevRoute =
      previous.route !== null &&
      previous.route !== undefined &&
      typeof previous.route.provider === 'string' &&
      previous.route.provider.length > 0 &&
      typeof previous.route.model === 'string' &&
      previous.route.model.length > 0
        ? previous.route
        : null
    if (previous.priced && prevRoute !== null) {
      pricedTokens -= previous.tokens
      pricedRequests -= 1
      if (previous.peak) peakTokens -= previous.tokens
      else offPeakTokens -= previous.tokens
      routes = addRoute(routes, prevRoute, -previous.tokens, -previous.costCny, -1)
    } else {
      unpricedTokens -= previous.tokens
    }
    requests -= 1
  }

  for (const key of BUCKET_KEYS) totals[key] += buckets[key]
  nextCost += costCny
  requests += 1
  if (priced) {
    pricedTokens += tokens
    pricedRequests += 1
    if (peak) peakTokens += tokens
    else offPeakTokens += tokens
    routes = addRoute(routes, route, tokens, costCny, 1)
  } else {
    unpricedTokens += tokens
  }

  return {
    totals,
    costCny: nextCost,
    pricedTokens,
    unpricedTokens,
    peakTokens,
    offPeakTokens,
    requests,
    pricedRequests,
    routes,
    last: {
      turn,
      step,
      buckets,
      tokens,
      costCny,
      priced,
      peak,
      route: route ?? null,
    },
  }
}

/** 出网视图：客户端 useProjection('turnCost') 拿到的就是这个。 */
export function turnCostView(state) {
  const totals = state?.totals ?? emptyBuckets()
  const routes = Array.isArray(state?.routes) ? state.routes : []
  return {
    uncachedInputTokens: totals.uncachedInputTokens ?? 0,
    outputTokens: totals.outputTokens ?? 0,
    cacheReadTokens: totals.cacheReadTokens ?? 0,
    cacheWriteTokens: totals.cacheWriteTokens ?? 0,
    totalTokens: bucketSum(totals),
    costCny: Math.round((state?.costCny ?? 0) * 1e6) / 1e6,
    pricedTokens: state?.pricedTokens ?? 0,
    unpricedTokens: state?.unpricedTokens ?? 0,
    peakTokens: state?.peakTokens ?? 0,
    offPeakTokens: state?.offPeakTokens ?? 0,
    requests: state?.requests ?? 0,
    pricedRequests: state?.pricedRequests ?? 0,
    routes: routes.map((entry) => ({
      provider: entry.provider,
      model: entry.model,
      requests: entry.requests,
      totalTokens: entry.totalTokens,
      costCny: Math.round(entry.costCny * 1e6) / 1e6,
    })),
    pricingFrom: PRO_FOLDED_AT_MS,
  }
}

/** 宽容解析一份持久化状态：缺字段补零，坏字段丢弃（绝不抛）。 */
export function normalizeTurnCostState(value) {
  const base = initialTurnCostState()
  if (value === null || typeof value !== 'object') return base
  const totals = value.totals !== null && typeof value.totals === 'object' ? value.totals : {}
  for (const key of BUCKET_KEYS) {
    const number = totals[key]
    base.totals[key] = typeof number === 'number' && Number.isFinite(number) && number >= 0 ? number : 0
  }
  for (const key of ['costCny', 'pricedTokens', 'unpricedTokens', 'peakTokens', 'offPeakTokens', 'requests', 'pricedRequests']) {
    const number = value[key]
    base[key] = typeof number === 'number' && Number.isFinite(number) ? number : 0
  }
  base.routes = Array.isArray(value.routes)
    ? value.routes
        .filter((entry) => entry !== null && typeof entry === 'object' && typeof entry.provider === 'string' && typeof entry.model === 'string')
        .map((entry) => ({
          provider: entry.provider,
          model: entry.model,
          requests: typeof entry.requests === 'number' ? entry.requests : 0,
          totalTokens: typeof entry.totalTokens === 'number' ? entry.totalTokens : 0,
          costCny: typeof entry.costCny === 'number' ? entry.costCny : 0,
        }))
    : []
  const rawLastRoute = value.last?.route
  const lastRoute =
    rawLastRoute !== null &&
    rawLastRoute !== undefined &&
    typeof rawLastRoute === 'object' &&
    typeof rawLastRoute.provider === 'string' &&
    rawLastRoute.provider.length > 0 &&
    typeof rawLastRoute.model === 'string' &&
    rawLastRoute.model.length > 0
      ? { provider: rawLastRoute.provider, model: rawLastRoute.model }
      : null
  const lastPriced = value.last?.priced === true && lastRoute !== null
  base.last = value.last !== null && typeof value.last === 'object' && typeof value.last.turn === 'number' && typeof value.last.step === 'number'
    ? {
        turn: value.last.turn,
        step: value.last.step,
        buckets: bucketsOf({
          inputTokens: value.last.buckets?.uncachedInputTokens,
          outputTokens: value.last.buckets?.outputTokens,
          cacheReadTokens: value.last.buckets?.cacheReadTokens,
          cacheWriteTokens: value.last.buckets?.cacheWriteTokens,
        }) ?? emptyBuckets(),
        tokens: typeof value.last.tokens === 'number' ? value.last.tokens : 0,
        costCny: typeof value.last.costCny === 'number' ? value.last.costCny : 0,
        priced: lastPriced,
        peak: lastPriced && value.last.peak === true,
        route: lastRoute,
      }
    : null
  return base
}

/** 投影定义：交给宿主的 `sessionProjections.register()`。 */
export const turnCostProjectionDefinition = {
  key: TURN_COST_PROJECTION_KEY,
  stateVersion: TURN_COST_STATE_VERSION,
  // 鸭子类型的 zod：宿主只用 .parse()。状态完全由本插件的 apply 产生，这里只做宽容归一。
  stateSchema: { parse: (value) => normalizeTurnCostState(value) },
  init: () => initialTurnCostState(),
  apply: (state, event) => applyTurnCostEvent(state, event),
  wire: {
    viewSchema: { parse: (value) => value },
    view: (state) => turnCostView(state),
  },
}
