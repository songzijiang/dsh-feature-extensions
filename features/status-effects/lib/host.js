/**
 * dsh-status-effects — 宿主半边
 *
 * 职责很小：把官方会话事件流投影成「客户端该播哪种动效」，并把结果挂成一条同源
 * HTTP 路由供浏览器半边轮询。**不碰模型上下文、不改工具可见性。**
 *
 *   ctx.on('session/event', …)   turn/end（完成·失败）、tool/call（工具·提问）、tool/result（提问结算）
 *   ctx.on('session/disposed', …) 会话销毁时清掉它的待回答状态
 *   webServer.register(…)        GET  /api/status-effects/state?since=<id>
 *                                GET  /api/status-effects/config
 *                                POST /api/status-effects/config
 *
 * 为什么走宿主事件而不是客户端猜：客户端 `shell.overlay` 槽位的 props 是空对象，
 * 拿不到会话快照；而宿主这边的 session 事件是权威、精确、与渲染无关的。
 *
 * 两个写文件的地方，都可以关掉：
 *   ① 诊断日志（`~/.dsh/status-effects.log`）—— 动效是纯装饰，出问题必须一眼看出
 *      "插件是否挂上了"。`config.diagnostics: false` 可关。
 *   ② 用户设置（`~/.dsh/status-effects.json`）—— 设置页选的「哪个状态用什么效果」。
 *      它是**唯一**的用户偏好落点，优先级高于 profile patch 里的 `config.effects`。
 */

import { randomUUID } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import {
  messageOf,
  mountWebServerRoutes,
  readJsonBody,
  resolveDshHome,
  sendJson,
  verifyLocalRequest,
} from '../../../lib/http-utils.mjs'
import {
  createEventLog,
  createPendingAsks,
  isSubagentSession,
  projectEffect,
  resultCallId,
} from './event-map.js'

/** 浏览器半边轮询的状态端点。 */
export const STATE_PATH = '/api/status-effects/state'

/** 设置页读写偏好的端点。 */
export const CONFIG_PATH = '/api/status-effects/config'

/** 可选的动效；`none` = 该状态不播任何东西。顺序即设置页里的按钮顺序。 */
export const EFFECT_NAMES = Object.freeze([
  'fireworks',
  'meteor',
  'ripple',
  'halo',
  'confetti',
  'stardust',
  'bloom',
  'none',
])

/** 设置页与文档用的中文名。 */
export const EFFECT_LABELS = Object.freeze({
  fireworks: '烟花',
  meteor: '流星',
  ripple: '涟漪',
  halo: '光环',
  confetti: '彩纸',
  stardust: '星尘',
  bloom: '绽放',
  none: '无',
})

/**
 * 可配置的五个条目，顺序即设置页里的行顺序。
 * 前四个是会话状态；`click` 是浏览器半边的本地事件（鼠标左键），与宿主无关。
 */
export const STATE_KINDS = Object.freeze(['complete', 'tool', 'ask', 'error', 'click'])

/** 每个状态的出厂效果。 */
export const DEFAULT_EFFECTS = Object.freeze({
  complete: 'confetti',
  tool: 'none',
  ask: 'halo',
  error: 'stardust',
  click: 'ripple',
})

const DSH_HOME = resolveDshHome()
const MAX_LOG_BYTES = 2 * 1024 * 1024
const VALID_INTENSITIES = ['full', 'subtle', 'off']

/** 默认诊断日志；`DSH_HOME` 优先，便于测试与多 profile 共存。 */
export const DEFAULT_LOG_PATH = join(DSH_HOME, 'status-effects.log')

/** 用户偏好文件（设置页写的就是它）。 */
export const DEFAULT_SETTINGS_PATH = join(DSH_HOME, 'status-effects.json')

const NOOP = () => {}

/** 追加一行诊断日志（超过 2MB 自动截断保留后半段）；任何失败都忽略。 */
function createFileLog(enabled, filePath) {
  if (!enabled) return NOOP
  let dirReady = false
  return (level, message) => {
    try {
      if (!dirReady) {
        mkdirSync(dirname(filePath), { recursive: true })
        dirReady = true
      }
      try {
        const size = statSync(filePath).size
        if (size > MAX_LOG_BYTES) {
          const content = readFileSync(filePath, 'utf8')
          const tail = content.slice(-Math.floor(MAX_LOG_BYTES / 2))
          const cut = tail.indexOf('\n')
          writeFileSync(filePath, cut >= 0 ? tail.slice(cut + 1) : tail, 'utf8')
        }
      } catch {
        /* 首次创建文件忽略 stat 失败 */
      }
      appendFileSync(filePath, `[${new Date().toISOString()}] ${level} ${message}\n`, 'utf8')
    } catch {
      /* ignore */
    }
  }
}

/**
 * 归一化单个效果取值。三种写法都认：
 *   字符串 'fireworks'|'meteor'|'ripple'|'halo'|'none' —— 设置页与偏好文件用的形态
 *   true  —— 老 profile 配置的布尔写法：保留该状态的出厂效果
 *   false —— 等价 'none'
 * 其余（undefined、'yes'、数字…）退回 fallback。
 */
export function normalizeEffect(value, fallback) {
  if (typeof value === 'string' && EFFECT_NAMES.includes(value)) return value
  if (value === true) return fallback
  if (value === false) return 'none'
  return fallback
}

/** 归一化一整张「状态 → 效果」表。 */
export function normalizeEffects(raw) {
  const source = raw !== null && typeof raw === 'object' ? raw : {}
  const out = {}
  for (const kind of STATE_KINDS) {
    out[kind] = normalizeEffect(source[kind], DEFAULT_EFFECTS[kind])
  }
  return out
}

/** 归一化配置；非法项一律退回默认，绝不因为配置写错而抛错。 */
export function normalizeConfig(raw = {}) {
  const intensity = ['full', 'subtle', 'off'].includes(raw?.intensity) ? raw.intensity : 'full'
  const pollMs = Number(raw?.pollMs)
  return {
    enabled: raw?.enabled !== false,
    intensity,
    pollMs: Number.isFinite(pollMs) && pollMs >= 120 ? Math.min(pollMs, 2000) : 300,
    diagnostics: raw?.diagnostics !== false,
    // 小宠物（子智能体）开关：设置页里那一个按钮，写进偏好文件，重启后仍生效
    pets: raw?.pets !== false,
    logPath:
      typeof raw?.logPath === 'string' && raw.logPath.trim() !== '' ? raw.logPath : DEFAULT_LOG_PATH,
    settingsPath:
      typeof raw?.settingsPath === 'string' && raw.settingsPath.trim() !== ''
        ? raw.settingsPath
        : DEFAULT_SETTINGS_PATH,
    effects: normalizeEffects(raw?.effects),
  }
}

/**
 * 读用户偏好文件。文件不存在 / 坏掉 / 内容非法都退回 `{}`（由调用方与出厂值合并）——
 * 用户的一次手滑绝不该让动效整体消失。
 */
export function readSettingsFile(filePath, log = NOOP) {
  try {
    const text = readFileSync(filePath, 'utf8')
    const parsed = JSON.parse(text)
    if (parsed === null || typeof parsed !== 'object') return {}
    return parsed
  } catch (error) {
    if (error?.code !== 'ENOENT') log(`读取偏好文件失败（已忽略）：${messageOf(error)}`)
    return {}
  }
}

/** 原子写用户偏好文件；失败清理临时文件并返回错误信息（调用方据此告诉设置页）。 */
export function writeSettingsFile(filePath, settings) {
  const temp = `${filePath}.tmp-${process.pid}-${randomUUID()}`
  try {
    mkdirSync(dirname(filePath), { recursive: true })
    writeFileSync(temp, `${JSON.stringify(settings, null, 2)}\n`, 'utf8')
    renameSync(temp, filePath)
    return undefined
  } catch (error) {
    try {
      rmSync(temp, { force: true })
    } catch {
      /* ignore */
    }
    return messageOf(error)
  }
}

/**
 * 装配宿主半边。
 *
 * @param ctx cordis 宿主上下文
 * @param rawConfig profile patch 里的 config
 * @returns {{ mount: () => (() => void), handleSessionEvent: Function, handleSessionDisposed: Function, state: Function }}
 */
export function createEffectsHost(ctx, rawConfig = {}) {
  const config = normalizeConfig(rawConfig)
  const fileLog = createFileLog(config.diagnostics, config.logPath)
  const log = {
    info: (message) => {
      fileLog('info', message)
      try {
        ctx?.logger?.info?.(`[status-effects] ${message}`)
      } catch {
        /* ignore */
      }
    },
    warn: (message) => {
      fileLog('warn', message)
      try {
        ctx?.logger?.warn?.(`[status-effects] ${message}`)
      } catch {
        /* ignore */
      }
    },
  }

  const eventLog = createEventLog()
  const pending = createPendingAsks()
  let disposed = false
  let pulls = 0

  // 偏好文件优先于 profile 里的 config.effects：设置页写的就是它，重启后仍然生效。
  const fileSettings = readSettingsFile(config.settingsPath, (message) => log.warn(message))
  const fileEffects =
    fileSettings.effects !== null && typeof fileSettings.effects === 'object' ? fileSettings.effects : {}
  const mergedEffects = {}
  for (const kind of STATE_KINDS) {
    mergedEffects[kind] = normalizeEffect(fileEffects[kind], config.effects[kind])
  }
  config.effects = mergedEffects
  if (typeof fileSettings.pets === 'boolean') config.pets = fileSettings.pets
  if (typeof fileSettings.intensity === 'string' && VALID_INTENSITIES.includes(fileSettings.intensity)) {
    config.intensity = fileSettings.intensity
  }
  log.info(
    `effects complete=${config.effects.complete} tool=${config.effects.tool} ` +
      `ask=${config.effects.ask} error=${config.effects.error} click=${config.effects.click} ` +
      `intensity=${config.intensity} pets=${config.pets}`,
  )

  /** `ctx.on('session/event', …)` 的回调。任何异常都吞掉 —— 动效永远不该影响会话。 */
  function handleSessionEvent(session, event) {
    if (disposed || !config.enabled) return
    try {
      if (isSubagentSession(session)) return
      const sessionId = session?.id

      // tool/result 只用于结算「等待回答」，自身不产生动效（工具结果每轮都有，刷屏）。
      if (event?.type === 'tool/result') {
        pending.settle(sessionId, resultCallId(event))
        return
      }

      // 轮次结束（无论什么原因，含用户自己按停）都不该再留着「等待回答」。
      if (event?.type === 'turn/end') pending.clear(sessionId)

      const effect = projectEffect(event)
      if (effect === undefined) return

      if (effect.kind === 'ask') {
        pending.start(sessionId, effect.callId, effect.name, Date.now())
      }

      eventLog.push(effect.kind, {
        ...(effect.reason === undefined ? {} : { reason: effect.reason }),
        ...(effect.name === undefined ? {} : { name: effect.name }),
      })
    } catch (error) {
      log.warn(`投影会话事件失败（已忽略）：${messageOf(error)}`)
    }
  }

  /**
   * 正在跑的子智能体：key = **runId**，value = { runId, id, provider, local, at }。
   *
   * 数据源是官方的 `subagent/start` / `subagent/end`（载荷 `{ runId, provider, id, local }`）。
   * 为什么不用其它看起来更顺手的信号：
   *   - `agent/created|disposed`：主 agent 也会触发，得再查 `agent.session.header.origin`；
   *   - `turn/end`：**一个子代理可以跑多轮**（continuable 形态），拿它减计数会提前把宠物收走；
   *   - `session/disposed`：与 `subagent/end` 的先后顺序随形态相反，不能当唯一判据。
   * 而且 `subagent/*` 还能覆盖进程外子代理（ACP 等）——它们根本没有本地子会话。
   *
   * key 必须是 `runId` 而不是 `id`：同一个子会话被冷恢复时会开一个新的 run（新 runId），
   * 拿 id 计数会把两次运行算成一次。
   */
  const subagents = new Map()

  /** 对账节流：state 端点每 300ms 被轮询一次，不需要每次都读会话表。 */
  let lastReconcileAt = 0
  const RECONCILE_MS = 5000

  function trackSubagent(info) {
    const runId = info?.runId
    if (runId === undefined || runId === null) return
    const key = String(runId)
    if (subagents.has(key)) return
    subagents.set(key, {
      runId: key,
      // 界面的宠物 key 用 session id：冷恢复（新 runId）时宠物原地保留，不会"换一只"
      id: info.id === undefined || info.id === null ? key : String(info.id),
      provider: typeof info.provider === 'string' ? info.provider : '',
      local: info.local !== false,
      at: Date.now(),
    })
    log.info(`子智能体开始：${key}（当前 ${subagents.size} 个）`)
  }

  function untrackSubagent(info) {
    const runId = info?.runId
    if (runId === undefined || runId === null) return
    const key = String(runId)
    const hit = subagents.get(key)
    if (hit === undefined) return
    subagents.delete(key)
    const reason = typeof info.stopReason === 'string' ? `（${info.stopReason}）` : ''
    log.info(`子智能体结束：${key}${reason}（还剩 ${subagents.size} 个）`)
  }

  /** `ctx.on('subagent/start', …)` 的回调。 */
  function handleSubagentStart(info) {
    if (disposed) return
    try {
      trackSubagent(info)
    } catch (error) {
      log.warn(`记录子智能体失败（已忽略）：${messageOf(error)}`)
    }
  }

  /** `ctx.on('subagent/end', …)` 的回调。 */
  function handleSubagentEnd(info) {
    if (disposed) return
    try {
      untrackSubagent(info)
    } catch (error) {
      log.warn(`清理子智能体失败（已忽略）：${messageOf(error)}`)
    }
  }

  /**
   * 用宿主内存里的会话表对账（`ctx.sessions.list()`）。
   *
   * 兜两种情况：插件挂得比子代理晚（漏了 start）、或事件丢了（漏了 end）。
   * **只对本地子会话（`local !== false`）生效**：进程外子代理（ACP 等）在本机没有子会话，
   * 会话表里看不到它们，误删会把在跑的宠物抹掉。
   */
  function reconcileSubagents() {
    lastReconcileAt = Date.now()
    try {
      const list = ctx?.get?.('sessions')?.list?.()
      if (!Array.isArray(list)) return
      const live = new Set()
      for (const session of list) {
        if (!isSubagentSession(session)) continue
        const id = session?.header?.id ?? session?.id
        if (id !== undefined && id !== null) live.add(String(id))
      }
      for (const [runId, item] of [...subagents]) {
        if (item.local !== false && !live.has(item.id)) {
          subagents.delete(runId)
          log.info(`对账：子智能体 ${runId} 的会话已不在，收回宠物（还剩 ${subagents.size} 个）`)
        }
      }
      for (const id of live) {
        // 会话在、但我们没记（漏了 start）：补一条，等 subagent/end 或下次对账收尾
        let known = false
        for (const item of subagents.values()) {
          if (item.id === id) {
            known = true
            break
          }
        }
        if (!known) trackSubagent({ runId: `reconciled:${id}`, id, provider: 'unknown', local: true })
      }
    } catch (error) {
      log.warn(`子智能体对账失败（已忽略）：${messageOf(error)}`)
    }
  }

  /** `ctx.on('session/disposed', …)` 的回调。 */
  function handleSessionDisposed(session) {
    if (disposed) return
    try {
      pending.clear(session?.id)
    } catch (error) {
      log.warn(`清理会话状态失败（已忽略）：${messageOf(error)}`)
    }
    // 兜底：`subagent/end` 没按时来（2026-10-14 实测本机常常不来，50s 内都没到），
    // 会话销毁时必须把宠物收走 —— 这条路径是**实际生效**的那条，所以要有日志。
    try {
      const raw = session?.header?.id ?? session?.id
      if (raw === undefined || raw === null) return
      const id = String(raw)
      let removed = 0
      for (const [runId, item] of [...subagents]) {
        if (item.id === id) {
          subagents.delete(runId)
          removed += 1
        }
      }
      if (removed > 0) log.info(`会话销毁收回 ${removed} 只宠物（还剩 ${subagents.size} 个）`)
    } catch {
      /* ignore */
    }
  }

  /** 当前快照（路由与自测共用）。 */
  function state(since = 0) {
    const ask = pending.current()
    // 顺手对账（节流）：客户端每 300ms 拉一次，不必次次读会话表
    if (!disposed && Date.now() - lastReconcileAt > RECONCILE_MS) reconcileSubagents()
    return {
      ok: true,
      revision: eventLog.revision(),
      events: eventLog.since(since),
      ask: ask === undefined ? null : { name: ask.name, at: ask.at },
      // 一个 id = 界面上一只小宠物（去重：同一子会话冷恢复会换 runId，但仍是同一只宠物）
      subagents: [...new Set([...subagents.values()].map((item) => item.id))],
      config: {
        // 浏览器半边用 enabled 一起掐掉本地事件（鼠标点击）：profile 里 enabled:false
        // 的语义是"完全不播"，不能只关会话事件、留下点击特效还在闪。
        enabled: config.enabled,
        intensity: config.intensity,
        pollMs: config.pollMs,
        // 小宠物（子智能体）开关：false 时浏览器半边把这些 id 当作空集合
        pets: config.pets,
        effects: config.effects,
      },
    }
  }

  function stateHandler(req, res) {
    const guard = verifyLocalRequest(req)
    if (!guard.ok) {
      sendJson(res, guard.status, { ok: false, error: guard.error })
      return
    }
    const method = String(req?.method ?? 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
      return
    }
    let since = 0
    try {
      const url = new URL(req?.url ?? STATE_PATH, 'http://127.0.0.1')
      const raw = Number(url.searchParams.get('since'))
      since = Number.isFinite(raw) && raw > 0 ? raw : 0
    } catch {
      since = 0
    }
    sendJson(res, 200, state(since))
    pulls += 1
    if (pulls === 1) log.info('客户端首次拉取状态端点（说明浏览器半边已挂载）')
  }

  /** 设置页读它渲染按钮组。 */
  function configGetHandler(req, res) {
    const guard = verifyLocalRequest(req)
    if (!guard.ok) {
      sendJson(res, guard.status, { ok: false, error: guard.error })
      return
    }
    sendJson(res, 200, {
      ok: true,
      effects: config.effects,
      intensity: config.intensity,
      pets: config.pets,
      defaults: DEFAULT_EFFECTS,
      names: EFFECT_NAMES,
      labels: EFFECT_LABELS,
      kinds: STATE_KINDS,
    })
  }

  /**
   * 设置页保存：**点一下立即生效**（写偏好文件 + 更新内存），不需要"保存"按钮。
   * 只接受已知状态上的已知效果名；其余忽略并回传当前值，让界面自己对齐。
   */
  async function configPostHandler(req, res) {
    const guard = verifyLocalRequest(req, { requireJson: true })
    if (!guard.ok) {
      sendJson(res, guard.status, { ok: false, error: guard.error })
      return
    }
    const parsed = await readJsonBody(req, 64 * 1024)
    if (parsed.error !== undefined) {
      sendJson(res, 400, { ok: false, error: parsed.error })
      return
    }
    const body = parsed.value ?? {}
    const incoming =
      body?.effects !== null && typeof body?.effects === 'object' ? body.effects : {}
    const nextEffects = { ...config.effects }
    let nextIntensity = config.intensity
    let nextPets = config.pets
    const changed = []
    for (const kind of STATE_KINDS) {
      const value = incoming[kind]
      if (typeof value !== 'string' || !EFFECT_NAMES.includes(value)) continue
      if (nextEffects[kind] !== value) changed.push(`${kind}=${value}`)
      nextEffects[kind] = value
    }

    if (typeof body?.intensity === 'string' && VALID_INTENSITIES.includes(body.intensity) && body.intensity !== nextIntensity) {
      nextIntensity = body.intensity
      changed.push(`intensity=${body.intensity}`)
    }

    if (typeof body?.pets === 'boolean' && body.pets !== nextPets) {
      nextPets = body.pets
      changed.push(`pets=${body.pets}`)
    }

    const failure = writeSettingsFile(config.settingsPath, {
      effects: nextEffects,
      intensity: nextIntensity,
      pets: nextPets,
      updatedAt: new Date().toISOString(),
    })
    if (failure !== undefined) {
      sendJson(res, 500, {
        ok: false,
        error: `保存失败：${failure}`,
        effects: config.effects,
        intensity: config.intensity,
        pets: config.pets,
      })
      return
    }
    config.effects = nextEffects
    config.intensity = nextIntensity
    config.pets = nextPets
    if (changed.length > 0) log.info(`设置已更新：${changed.join(' ')}`)
    sendJson(res, 200, {
      ok: true,
      effects: config.effects,
      intensity: config.intensity,
      pets: config.pets,
      saved: changed.length > 0,
    })
  }

  /** 订阅事件 + 挂路由；返回卸载函数（幂等）。 */
  function mount() {
    if (disposed) return NOOP
    log.info(
      `mount start (intensity=${config.intensity} pollMs=${config.pollMs} diagnostics=${config.diagnostics})`,
    )
    let offEvent = NOOP
    let offDisposed = NOOP
    let offSubagentStart = NOOP
    let offSubagentEnd = NOOP
    try {
      const handle = ctx?.on?.('session/event', (session, event) => handleSessionEvent(session, event), { global: true })
      if (typeof handle === 'function') offEvent = handle
    } catch (error) {
      log.warn(`订阅 session/event 失败：${messageOf(error)}`)
    }
    try {
      const handle = ctx?.on?.('session/disposed', (session) => handleSessionDisposed(session), { global: true })
      if (typeof handle === 'function') offDisposed = handle
    } catch (error) {
      log.warn(`订阅 session/disposed 失败：${messageOf(error)}`)
    }
    try {
      const handle = ctx?.on?.('subagent/start', (info) => handleSubagentStart(info))
      if (typeof handle === 'function') offSubagentStart = handle
    } catch (error) {
      log.warn(`订阅 subagent/start 失败（小宠物可能不出现）：${messageOf(error)}`)
    }
    try {
      const handle = ctx?.on?.('subagent/end', (info) => handleSubagentEnd(info))
      if (typeof handle === 'function') offSubagentEnd = handle
    } catch (error) {
      log.warn(`订阅 subagent/end 失败（宠物可能不退场）：${messageOf(error)}`)
    }
    reconcileSubagents()

    const disposeRoute = mountWebServerRoutes(
      ctx,
      [
        { kind: 'exact', path: STATE_PATH, handler: stateHandler },
        {
          kind: 'exact',
          path: CONFIG_PATH,
          handler: (req, res) => {
            const method = String(req?.method ?? 'GET').toUpperCase()
            if (method === 'POST') return configPostHandler(req, res)
            if (method === 'GET' || method === 'HEAD') return configGetHandler(req, res)
            const guard = verifyLocalRequest(req)
            if (!guard.ok) {
              sendJson(res, guard.status, { ok: false, error: guard.error })
              return undefined
            }
            sendJson(res, 405, { ok: false, error: 'method-not-allowed' })
            return undefined
          },
        },
      ],
      { log, maxAttempts: 20, intervalMs: 300, label: '动效状态端点' },
    )

    return () => {
      if (disposed) return
      disposed = true
      for (const off of [
        offEvent,
        offDisposed,
        offSubagentStart,
        offSubagentEnd,
        disposeRoute,
      ]) {
        try {
          off?.()
        } catch {
          /* 逐个回收，失败继续 */
        }
      }
    }
  }

  return {
    mount,
    handleSessionEvent,
    handleSessionDisposed,
    handleSubagentStart,
    handleSubagentEnd,
    reconcileSubagents,
    state,
    config,
  }
}
