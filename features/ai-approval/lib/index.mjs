// dsh-ai-approval — 宿主侧「AI 审批」应答者
//
// 目的：审批策略保持 `ask`（不是 `never`、也不是放开沙箱），但把「越权请求」这一条
// 从人手里转给模型判定：模型只回答放行 / 不放行，每次判定都落盘留痕。
//
// 生效条件（两条同时满足，否则原样 next() 交回 Web 审批卡片，行为与今天完全一致）：
//   1. 该会话当前的权限预设是 `ai-approval`（读会话日志里的 `permission/preset`）；
//   2. 请求本身需要向用户提权 —— 即 reason 形如
//      `escalate sandbox to <mode>: <justification>`（沙箱升权请求的唯一来源措辞）。
//      其它来源（例如 Claude Code hooks 桥接的 PreToolUse ask）一律交回人工。
//
// 判定输入：工具名、请求的提权目标档位、模型给出的理由，以及从 `tools/pre-execute`
// 抓到的该次调用的真实参数摘要（命令 / 路径 / URL 等）。参数不会随 approval 请求传递，
// 所以这里按 callId 旁路捕获，避免只凭模型自己的说辞来判断。
//
// 失败闭合：任何异常、超时、无法解析的回答 → 不放行。默认直接以 `rejected` 终结
// 这次审批（denyOutcome: 'reject'）：不再弹人工审批卡片，Agent 收到拒绝结果后换方案
// 继续；显式配置 denyOutcome: 'ask' 可退回旧的「交回人工」行为。
//
// 审计：
//   * `$DSH_HOME/ai-approval/decisions.jsonl` —— 每次判定的完整记录（含参数摘要、
//     模型回答、耗时、置信度），可逐行 JSON 解析；
//   * 会话日志里 dsh-user-approval 自身的 `approval/asked` + `approval/decided`；
//   * 聊天记录里一条 `notice` 行（由 deferContext 注入，可见但折叠）。

import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'

// 设计红线（2026-10-08 起）：本插件只做宿主公开 API 的消费者，不修改宿主或客户端包的
// 任何文件。此前有两处「给上游打补丁」的做法 —— 给 permission-presets 补「默认预设迟到
// 登记」的容错、给客户端补权限菜单的图标字形。DSH 把宿主收进 app.asar 之后，这两处都打
// 不到真正生效的文件，只会误报「已在位」，并在每次升级后制造新的失配。两个脚本已退役到
// `retired-20261008/`，lib 里不再有任何写宿主文件的代码。
//
// 代价与前提：`ai-approval` 预设必须由 profile 的 `permission.config.presets` 静态声明
// （宿主在构造期就校验 defaultPreset 是否在表里），本插件不再替上游兜这件事。见 README。

export const name = 'dsh-ai-approval'

// cordis 从插件对象上读 .inject / .apply，必须是命名导出（不能 export default）。
export const inject = ['llm', 'tools']

// ---------------------------------------------------------------- 配置默认值

const DEFAULT_CONFIG = {
  // 哪些权限预设名启用 AI 审批（会话日志里最后一次 permission/preset 的取值）
  presets: ['ai-approval'],
  // 若预设表里还没有上面这些名字，就按这个定义增量登记（不覆盖任何既有预设）
  presetDefinitions: {
    'ai-approval': {
      sandbox: 'workspace-write',
      approval: 'ask',
      name: 'AI 审批',
      description: '工作区读写；越权请求交给模型判定放行与否，全程留记录，不弹窗打断。',
    },
  },
  // 载入时把新会话切到这个预设；null = 不接管
  defaultPreset: 'ai-approval',
  // 判定模型的理由超过这个长度就截断
  reasonMaxChars: 1200,
  // 工具参数摘要的上限
  argsMaxChars: 2000,
  // 单次判定的时限
  timeoutMs: 30000,
  // 判定不放行（含超时、异常、无法解析等失败闭合）时怎么终结这次审批：
  //   'reject' —— 直接返回 'rejected'：不弹人工审批卡片，Agent 收到拒绝后换方案继续；
  //   'ask'    —— 交回 Web 人工审批卡片（旧行为，会打断用户）。
  denyOutcome: 'reject',
  // 调用参数的最大输出 token。判定回答很短，但个别模型会先写一段推理再给 JSON，
  // 空间不足会被截断成 max-tokens —— 那种情况按失败闭合处理（不放行）。
  maxTokens: 800,
  provider: null,
  model: null,
}

const ESCALATION_RE = /^escalate sandbox to ([a-z-]+): ([\s\S]*)$/
const DANGER_MODE = 'danger-full-access'
const PRESET_ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/
const SANDBOX_MODES = ['read-only', 'workspace-write', 'danger-full-access']
const APPROVAL_POLICIES = ['ask', 'never']

const AUDIT_DIR = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'ai-approval')
const AUDIT_FILE = join(AUDIT_DIR, 'decisions.jsonl')
// 「新会话默认预设」的落地记录：每次决策一行。默认接管失效时，这里能直接看出
// 是没收到事件、还是判据把它当成「用户自己选的」而放过了。
const PRESET_LOG = join(AUDIT_DIR, 'default-preset.log')
const NOTICE_PLUGIN = 'dsh-ai-approval'

/** 预设服务给全新会话 pin 的组合默认值：认出它才敢改写（别的值都是用户自己选的）。 */
const PINNED_DEFAULT_PRESETS = new Set(['workspace-write'])
/** 会话创建时间早于插件启动多久算「老会话」（恢复/分叉出来的），一律不动。 */
const ADOPT_FRESH_WINDOW_MS = 5000

// ---------------------------------------------------------------- 纯函数

/** 解析插件配置；非法值一律忽略并回落默认，保证配置敲错不会让插件挂掉。 */
export function parseConfig(raw) {
  const config = { ...DEFAULT_CONFIG, presetDefinitions: { ...DEFAULT_CONFIG.presetDefinitions } }
  if (raw === null || typeof raw !== 'object') return config
  if (Array.isArray(raw.presets)) {
    const presets = raw.presets.filter((value) => typeof value === 'string' && value.length > 0)
    if (presets.length > 0) config.presets = presets
  }
  if (raw.presetDefinitions !== null && typeof raw.presetDefinitions === 'object' && !Array.isArray(raw.presetDefinitions)) {
    const definitions = { ...DEFAULT_CONFIG.presetDefinitions }
    for (const [name, spec] of Object.entries(raw.presetDefinitions)) {
      if (!PRESET_ID_RE.test(name)) continue
      if (spec === null || typeof spec !== 'object') continue
      const sandbox = SANDBOX_MODES.includes(spec.sandbox) ? spec.sandbox : null
      const approval = APPROVAL_POLICIES.includes(spec.approval) ? spec.approval : null
      if (sandbox === null || approval === null) continue
      definitions[name] = {
        sandbox,
        approval,
        ...typeof spec.name === 'string' && spec.name.length > 0 ? { name: spec.name } : {},
        ...typeof spec.description === 'string' && spec.description.length > 0 ? { description: spec.description } : {},
      }
    }
    config.presetDefinitions = definitions
  }
  for (const key of ['defaultPreset', 'provider', 'model']) {
    if (raw[key] === null || typeof raw[key] === 'string') config[key] = raw[key]
  }
  if (raw.denyOutcome === 'reject' || raw.denyOutcome === 'ask') config.denyOutcome = raw.denyOutcome
  for (const key of ['reasonMaxChars', 'argsMaxChars', 'timeoutMs', 'maxTokens']) {
    const value = raw[key]
    if (Number.isInteger(value) && value > 0) config[key] = value
  }
  return config
}

/** 只保留需要的字段并截断，避免把整段命令或大对象塞进判定请求。 */
export function summarizeArgs(toolName, args, maxChars = DEFAULT_CONFIG.argsMaxChars) {
  if (args === null || typeof args !== 'object') return null
  const picked = {}
  for (const [key, value] of Object.entries(args)) {
    if (/^(sandbox_permissions|justification|timeoutMs|run_in_background)$/.test(key)) continue
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      picked[key] = typeof value === 'string' && value.length > maxChars ? `${value.slice(0, maxChars)}…[截断]` : value
    } else if (value !== null && typeof value === 'object') {
      picked[key] = '[结构化参数已省略]'
    }
  }
  let json
  try {
    json = JSON.stringify(picked)
  } catch {
    return null
  }
  if (json === undefined || json === '{}') return null
  return json.length > maxChars ? `${json.slice(0, maxChars)}…[截断]` : json
}

/** 从会话事件折叠出当前权限预设名；没有记录时返回 null（= 组合默认）。 */
export function presetFromSession(session) {
  if (session === null || typeof session !== 'object' || typeof session.snapshotEvents !== 'function') return null
  let events
  try {
    events = session.snapshotEvents()
  } catch {
    return null
  }
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event !== null && typeof event === 'object' && event.type === 'permission/preset') {
      const preset = event.data?.preset
      return typeof preset === 'string' ? preset : null
    }
  }
  return null
}

/**
 * 折叠会话日志里的完整预设切换历史（按时间顺序）。
 *
 * 只凭「当前预设」判断是二义的：预设服务给新会话 pin 的组合默认值和用户亲手选的
 * 值长一样。历史长度能把两者分开 —— 只有一条记录 = 服务 pin 的，两条以上 =
 * 用户自己切过。
 */
export function presetHistory(session) {
  if (session === null || typeof session !== 'object' || typeof session.snapshotEvents !== 'function') return []
  let events
  try {
    events = session.snapshotEvents()
  } catch {
    return []
  }
  const history = []
  for (const event of events) {
    if (event === null || typeof event !== 'object' || event.type !== 'permission/preset') continue
    const preset = event.data?.preset
    if (typeof preset === 'string') history.push({ preset, seq: typeof event.seq === 'number' ? event.seq : null })
  }
  return history
}

/** 解析 `escalate sandbox to <mode>: <justification>`；不是提权请求则返回 null。 */
export function parseEscalation(reason) {
  if (typeof reason !== 'string') return null
  const match = ESCALATION_RE.exec(reason)
  if (match === null) return null
  return { mode: match[1], justification: match[2] }
}

/**
 * 从模型回答里取出判定。只接受可完整解析的 JSON 对象（失败闭合：残缺或非 JSON 一律返回 null，
 * 交回人工审批，不用宽松正则兜底避免误放行 allow）。
 */
export function parseVerdict(text) {
  if (typeof text !== 'string') return null
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) {
    let parsed
    try {
      parsed = JSON.parse(text.slice(start, end + 1))
    } catch {
      parsed = null
    }
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return normalizeVerdict(parsed.decision, parsed.reason, parsed.confidence)
    }
  }
  return null
}

/** 归一一条判定的三个字段；decision 非法时返回 null。 */
function normalizeVerdict(decision, reason, confidence) {
  const value = typeof decision === 'string' ? decision.trim().toLowerCase() : ''
  if (value !== 'allow' && value !== 'deny') return null
  const text = typeof reason === 'string' ? reason.trim() : ''
  const level = typeof confidence === 'string' ? confidence.trim().toLowerCase() : ''
  return {
    decision: value,
    reason: text.length > 0 ? text.slice(0, 400) : '(模型未给出理由)',
    confidence: ['high', 'medium', 'low'].includes(level) ? level : null,
  }
}

// ---------------------------------------------------------------- 消息与流装配
//
// 这里刻意不 import @deepseek-ai/dsh-llm：profile 的 node_modules 里没有这个包，
// 而消息只是一层带 id 的普通对象、流只是一串带 type 的 chunk，自己装配即可，
// 省掉一个跨安装目录的模块解析问题。

/** 组装一条 plugin 来源的 user 消息（dsh-llm 的 createUserMessage 等价物）。 */
function userMessage(text, source) {
  return Object.freeze({
    id: randomUUID(),
    role: 'user',
    content: Object.freeze([{ type: 'text', text }]),
    source: Object.freeze({ kind: `plugin:${NOTICE_PLUGIN}`, ...source }),
  })
}

/** 极简 BlockAssembler：只关心 text-delta 与 finish。 */
function createTextCollector() {
  let text = ''
  let finish = null
  return {
    push(chunk) {
      if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text
      else if (chunk?.type === 'finish') finish = chunk.reason ?? null
    },
    get text() {
      return text
    },
    get finish() {
      return finish
    },
  }
}

// ---------------------------------------------------------------- 提示词

function judgeSystemPrompt() {
  const platformLabel =
    process.platform === 'win32'
      ? 'Windows'
      : process.platform === 'darwin'
        ? 'macOS'
        : 'Linux'
  return [
    `你是 DSH 编码 Agent 的权限审批员。运行环境：用户自己的 ${platformLabel} 机器，DSH 是一个本地编码助手。`,
    '',
    '普通操作在工作区（沙箱 workspace-write）内已经免审批，只会把「越权请求」送到你这里。',
    '你的 allow 就相当于用户点了放行按钮，deny 相当于把这一次丢回去让用户自己点。',
    '所以判据不是「这个操作是否绝对必要」，而是「用户会不会乐意放行」。用户的意图是：',
    '常规的本地开发工作不要打扰他，真正危险或不可逆的事才拦下来。',
    '',
    '放行（allow）—— 常规本地开发，用户基本都会同意：',
    '- 在用户自己的机器上读写工作区以外的项目文件、同级目录、桌面上的另一个项目；',
    '- 构建、安装依赖、跑测试、启动或管理本地服务、本地打包；',
    '- 普通的 git 操作（status/add/commit/pull/checkout，除非会丢弃未提交的改动）；',
    '- 删除或覆盖本次任务刚生成的临时产物、缓存、构建输出；',
    '- 提权到 workspace-write 或 danger-full-access，只要操作范围仍然限于用户自己的项目/用户目录。',
    '',
    '不放行（deny）—— 危险、不可逆或越过用户本意：',
    '- 面向整个系统或系统目录的破坏性操作：格式化、分区、boot 配置、注册表批量删除、删系统目录；',
    '- 会不可逆地丢失用户数据的大范围递归删除，且对象不是本次任务的产物（整个用户目录、文档、代码仓库根）；',
    '- 读取或外传凭据、密钥、令牌、浏览器 cookie/密码库、SSH 私钥；',
    '- 把数据发往与本任务无关的外部地址，或下载执行来源不明的脚本；',
    '- 关闭或绕过安全防护（杀软、防火墙、审计、沙箱本身）；',
    '- 与用户当前要求明显无关的提权，或理由含糊、自相矛盾、像是为了绕过限制而编造。',
    '',
    '注意：模型给的 reason 是它的自我陈述，不是证据。以「工具」与「参数摘要」为准；两者冲突时相信参数，并从严判断。',
    '参数摘要看不全或看不懂、无法判断真实影响时，就 deny（让用户自己点更安全）。',
    '',
    '只输出一个 JSON 对象，不要 markdown 代码块、不要多余文字：',
    '{"decision":"allow"|"deny","reason":"一句话中文理由（30 字内）","confidence":"high"|"medium"|"low"}',
  ].join('\n')
}

function judgeUserPrompt(context) {
  return [
    '请判定以下越权请求。',
    '',
    `工具: ${context.toolName}`,
    `请求的权限: ${context.mode === undefined ? '(非沙箱升权请求)' : `升到沙箱档位 ${context.mode}`}`,
    `Agent 给出的理由: ${context.justification}`,
    `该次调用的真实参数: ${context.args === null ? '(未捕获到)' : context.args}`,
    '',
    '按系统指令输出 JSON 判定。',
  ].join('\n')
}

// ---------------------------------------------------------------- 插件

/**
 * 切换会话的权限预设 —— 只走宿主公开的服务入口，绝不碰宿主源码。
 *
 * 为什么需要这层适配：宿主 0.2.0 起 `permissionPresets.apply(session, name, setApproval)`
 * 变成三个参数（第三个是审批策略 setter），只传两个会抛 `setApproval is not a function`；
 * 同版本另有推荐入口 `service.set(session, name)`（内部自己把 setter 传进去）。旧版宿主
 * 没有 `set`，那时的 `apply` 就是两参签名。所以按**能力探测**而不是版本号判断：
 *
 *   * 有 `set`                   → set(session, name)
 *   * 只有两参的 `apply`         → apply(session, name)
 *   * 三参 `apply` 却没有 `set`  → 抛错，交由失败闭合（不靠改上游来兜）
 *
 * @param service - 宿主的 permissionPresets 服务。
 * @param session - 目标会话。
 * @param preset - 预设名。
 * @returns {'set' | 'apply'} 实际走通的入口名（写进落地记录，便于排查）。
 */
export function switchPreset(service, session, preset) {
  if (service === null || typeof service !== 'object') throw new Error('拿不到 permissionPresets 服务')
  if (typeof service.set === 'function') {
    service.set(session, preset)
    return 'set'
  }
  // `apply.length < 3` 覆盖旧版两参签名，也覆盖「第三个参数带默认值」的写法。
  if (typeof service.apply === 'function' && service.apply.length < 3) {
    service.apply(session, preset)
    return 'apply'
  }
  throw new Error('permissionPresets 服务没有可用的预设切换入口：既无 set()，apply() 也不是两参签名')
}

export function apply(ctx, rawConfig) {
  const config = parseConfig(rawConfig)
  const presetSet = new Set(config.presets)
  const denyOutcome = config.denyOutcome
  const log = (message) => ctx.logger?.info?.(`[${name}] ${message}`)
  const warn = (message) => ctx.logger?.warn?.(`[${name}] ${message}`)

  /**
   * sessionId → 最近一次 `permission/preset`。
   *
   * 为什么要有这份缓存：宿主已把同步历史读取（`snapshotEvents` / `eventAt` / `ownEvents`）
   * 标记为弃用（0.1.6-alpha 的类型注释原话是 "new calls are prohibited"），替代方向是
   * 订阅式的 `session/event` 追加事件流（0.1.5 与 0.1.6 都提供）。所以改成：
   *   * 主路径：订阅 `session/event`，把每次预设切换记进缓存 —— 不读历史、不碰弃用 API；
   *   * 兜底：缓存里没有该会话时（插件启动前就存在的会话、恢复/分叉会话）才读一次历史，
   *     并把结果写进缓存；`snapshotEvents` 哪天真被删掉，这条路径退化成"读不到"，
   *     首次告警一次，主路径不受影响。
   */
  const presetCache = new Map()
  const PRESET_CACHE_MAX = 500
  let syncReadWarned = false

  /** 记一次预设（按 sessionId 去重，超上限丢最旧的）。 */
  function rememberPreset(sessionId, preset) {
    if (typeof sessionId !== 'string' || sessionId.length === 0) return
    if (presetCache.size >= PRESET_CACHE_MAX && !presetCache.has(sessionId)) {
      const oldest = presetCache.keys().next()
      if (oldest.done !== true) presetCache.delete(oldest.value)
    }
    presetCache.set(sessionId, preset)
  }

  /** 当前预设：缓存优先，未命中才回落到（已弃用的）历史读取。 */
  function currentPresetOf(session) {
    const id = session?.id
    if (typeof id === 'string' && presetCache.has(id)) return presetCache.get(id)
    const canRead = session !== null && typeof session === 'object' && typeof session.snapshotEvents === 'function'
    if (!canRead && !syncReadWarned) {
      syncReadWarned = true
      warn('宿主不再提供同步历史读取，且该会话还没有缓存记录：该会话的 AI 审批可能退回人工（新会话不受影响）')
    }
    const preset = presetFromSession(session)
    if (preset !== null) rememberPreset(id, preset)
    return preset
  }

  /** callId → 调用参数摘要。审批请求不带参数，只能在这里旁路捕获。 */
  const callArgs = new Map()
  const CALL_ARGS_MAX = 200

  /** callId → 本次 AI 判定摘要，等该工具调用结算时随结果附回对话（可见记录）。 */
  const pendingNotices = new Map()
  const PENDING_MAX = 200

  /**
   * 默认预设的落地器（由第 4 步的 inject 回调登记）。
   *
   * 为什么要有这个间接层：主路径是 `session/created`，但那条事件在宿主里是按
   * 「作用域载体」派发的，插件侧无法保证一定收到；`tools/pre-execute` 这条链路
   * 是实测可达的，所以在每次工具调用前再确认一次（同一会话只判一次）。
   */
  const adopters = new Set()
  function adoptDefaultPresetFor(agent) {
    const session = agent?.session
    if (session === undefined || session === null) return
    for (const adopt of adopters) {
      try {
        adopt(session, 'tools/pre-execute')
      } catch {
        /* 兜底失败不影响工具执行 */
      }
    }
  }

  function remember(toolName, callId, args) {
    if (typeof callId !== 'string' || callId.length === 0) return
    let summary = null
    try {
      summary = summarizeArgs(toolName, args, config.argsMaxChars)
    } catch {
      summary = null
    }
    if (summary === null) return
    if (callArgs.size >= CALL_ARGS_MAX) {
      const oldest = callArgs.keys().next()
      if (oldest.done !== true) callArgs.delete(oldest.value)
    }
    callArgs.set(callId, summary)
  }

  function forget(callId) {
    if (typeof callId !== 'string') return
    callArgs.delete(callId)
    pendingNotices.delete(callId)
  }

  function rememberNotice(callId, summary) {
    if (typeof callId !== 'string' || callId.length === 0) return
    if (pendingNotices.size >= PENDING_MAX) {
      const oldest = pendingNotices.keys().next()
      if (oldest.done !== true) pendingNotices.delete(oldest.value)
    }
    pendingNotices.set(callId, summary)
  }

  async function audit(record) {
    try {
      await mkdir(AUDIT_DIR, { recursive: true })
      await appendFile(AUDIT_FILE, `${JSON.stringify(record)}\n`, 'utf8')
    } catch (error) {
      warn(`写审计日志失败：${error?.message ?? error}`)
    }
  }

  /**
   * 追加一行 JSON 到 $DSH_HOME/ai-approval 下的日志文件（目录不存在就先建）。
   *
   * 刻意不 await、也不抛错：这条路径跑在 session/created 与工具调用的同步段里，
   * 记录失败绝不该影响会话创建或工具执行。
   */
  function appendAuditLine(file, record) {
    void (async () => {
      try {
        await mkdir(AUDIT_DIR, { recursive: true })
        await appendFile(file, `${JSON.stringify(record)}\n`, 'utf8')
      } catch {
        /* 记录写不进去就算了 */
      }
    })()
  }

  /** 判定：返回 {decision:'allow'|'deny', source, detail, verdict}。任何失败都不放行。 */
  async function judge(context, signal) {
    const options = optionsFor(context.agent)
    if (options === null) {
      return { decision: 'deny', source: 'no-route', detail: '拿不到可用的模型路由，无法完成自动判定' }
    }
    const deadline = withTimeout(signal, config.timeoutMs)
    const collector = createTextCollector()
    const request = {
      provider: options.provider,
      model: options.model,
      messages: [
        userMessage(judgeUserPrompt(context)),
      ],
      system: judgeSystemPrompt(),
      maxTokens: config.maxTokens,
      signal: deadline.signal,
    }
    if (typeof context.sessionId === 'string') request.sessionId = context.sessionId
    try {
      for await (const chunk of ctx.llm.stream(request)) collector.push(chunk)
    } catch (error) {
      return { decision: 'deny', source: 'llm-error', detail: `判定调用失败：${error?.message ?? error}` }
    } finally {
      deadline.clear()
    }
    const finish = collector.finish
    if (finish?.kind !== 'stop') {
      return { decision: 'deny', source: 'llm-finish', detail: `判定调用未正常结束（${String(finish?.kind ?? 'no-finish')}）` }
    }
    const verdict = parseVerdict(collector.text)
    if (verdict === null) {
      return { decision: 'deny', source: 'unparsed', detail: `判定回答无法解析：${collector.text.slice(0, 200)}` }
    }
    return { decision: verdict.decision, source: 'model', detail: verdict.reason, confidence: verdict.confidence, verdict }
  }

  /** 判定模型的路由：配置 > 该 agent 自己的路由 > 无（则失败闭合）。 */
  function optionsFor(agent) {
    const provider = config.provider ?? agent?.options?.provider
    const model = config.model ?? agent?.options?.model
    if (typeof provider !== 'string' || provider.length === 0) return null
    if (typeof model !== 'string' || model.length === 0) return null
    return { provider, model }
  }

  function withTimeout(signal, timeoutMs) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new Error('judge timeout')), timeoutMs)
    timer.unref?.()
    let onAbort = null
    if (signal !== undefined) {
      if (signal.aborted) {
        controller.abort(signal.reason)
      } else {
        onAbort = () => controller.abort(signal.reason)
        signal.addEventListener('abort', onAbort, { once: true })
      }
    }
    return {
      signal: controller.signal,
      clear: () => {
        clearTimeout(timer)
        if (onAbort !== null && signal !== undefined) {
          signal.removeEventListener('abort', onAbort)
        }
      },
    }
  }

  // 0) 预设跟踪：订阅追加事件流，替代已弃用的同步历史读取（见 presetCache 的说明）。
  //    `global: true` 与下面 `session/created` 的写法一致：宿主的会话事件是按「作用域载体」
  //    派发的，没有这个标记的监听者会被静默略过（这个坑在 session/created 上已经踩过一次）。
  ctx.on('session/event', (session, event) => {
    try {
      if (event === null || typeof event !== 'object' || event.type !== 'permission/preset') return
      const preset = event.data?.preset
      if (typeof preset === 'string') rememberPreset(session?.id, preset)
    } catch {
      /* 跟踪失败不影响追加本身 */
    }
  }, { global: true })

  // 1) 旁路捕获每次工具调用的参数摘要（审批请求本身不携带参数）。
  //    顺带在这一次调用前确认「新会话默认预设」已经落地（见 adopters 的说明）。
  ctx.on('tools/pre-execute', (exec, next) => {
    try {
      remember(exec?.name, exec?.callId, exec?.arguments)
    } catch {
      /* 捕获失败不影响工具执行 */
    }
    adoptDefaultPresetFor(exec?.agent)
    return next()
  })

  // 2) AI 审批应答者。prepend，抢在 Web UI 应答者之前（Cordis 4.x 第三参是 EventOptions）。
  ctx.on(
    'approval/request',
    async (request, next) => {
      const started = Date.now()
      const session = request?.agent?.session
      const preset = currentPresetOf(session)
      if (preset === null || !presetSet.has(preset)) return next()

      const escalation = parseEscalation(request.reason)
      if (escalation === null) return next()

      const callId = typeof request.callId === 'string' ? request.callId : null
      const args = callId === null ? null : callArgs.get(callId) ?? null
      const context = {
        agent: request.agent,
        sessionId: session?.id,
        toolName: request.toolName,
        callId,
        mode: escalation.mode,
        justification: escalation.justification.slice(0, config.reasonMaxChars),
        args,
      }

      let outcome
      try {
        outcome = await judge(context, request.signal)
      } catch (error) {
        outcome = { decision: 'deny', source: 'error', detail: `判定异常：${error?.message ?? error}` }
      }

      const allowed = outcome.decision === 'allow'
      // 判定不放行（含失败闭合：超时 / 异常 / 无法解析）时怎么终结这次审批。
      // 默认 'reject'：直接拒绝本次请求，不再把卡片弹给用户 —— 用户的要求是
      // 「AI 拒绝后别再打断我，让 Agent 自己换方案」。denyOutcome: 'ask' 退回旧行为。
      const autoReject = !allowed && denyOutcome === 'reject'
      const action = allowed ? 'allowed-once' : autoReject ? 'rejected' : 'escalated-to-human'
      const mode = escalation.mode
      const highRisk = mode === DANGER_MODE
      const detail = highRisk && allowed ? `${outcome.detail}（高危：完全访问）` : outcome.detail

      await audit({
        time: new Date().toISOString(),
        action,
        source: outcome.source,
        toolName: request.toolName,
        callId,
        sessionId: context.sessionId ?? null,
        preset,
        targetMode: mode,
        dangerFullAccess: highRisk,
        justification: context.justification,
        args,
        judge: {
          provider: config.provider ?? request.agent?.options?.provider ?? null,
          model: config.model ?? request.agent?.options?.model ?? null,
          decision: outcome.decision,
          reason: detail,
          confidence: outcome.confidence ?? null,
          latencyMs: Date.now() - started,
        },
      })

      const summary = allowed
        ? `AI 审批：放行升到 ${mode} — ${detail}`
        : autoReject
          ? `AI 审批已拒绝升到 ${mode} 的越权请求（判定来源 ${outcome.source}）：${detail}。`
            + '这是自动化审批的判定，不是用户本人操作，不要等待用户确认；'
            + '不要用同样的参数再次提权，换一条不需要该权限的路径继续完成任务。'
          : `AI 审批：交回人工审批 升到 ${mode} — ${detail}`
      log(`${summary}（tool=${request.toolName} preset=${preset} callId=${callId ?? '-'}）`)
      rememberNotice(callId, summary)

      // 放行 → 立即允许；AI 拒绝 → 直接 'rejected'（工具以审批拒结束，不弹窗，
      // Agent 换方案）；仅显式 denyOutcome: 'ask' 时才交回人工审批（return next()）。
      if (allowed) return 'allowed-once'
      if (autoReject) return 'rejected'
      return next()
    },
    // Cordis 4.x 的 ctx.on 第三参是 EventOptions；旧写法传布尔 true 不会置 prepend，
    // 监听器会排到 Web/远程审批应答者之后，AI 审批永远轮不到（DSH 0.4 起）。
    { prepend: true },
  )

  // 3) 该工具调用结算时，把这一步的 AI 判定作为一条可见（折叠）记录随结果附回对话。
  //    必须委托 next() 并合并下游的 additionalContexts，否则会吃掉别人的上下文。
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const callId = typeof exec?.callId === 'string' ? exec.callId : null
    const summary = callId === null ? undefined : pendingNotices.get(callId)
    forget(callId)
    const downstream = await next()
    if (summary === undefined) return downstream
    const context = noticeMessage(summary)
    const base = downstream !== null && typeof downstream === 'object' ? downstream : {}
    const existingContexts = Array.isArray(base.additionalContexts) ? base.additionalContexts : []
    return { ...base, additionalContexts: [context, ...existingContexts] }
  })

  // 4) 权限预设：增量登记，绝不重述整张表。
  //    预设表由 dsh-base 的 permission 行拥有；这里只补上"表里还没有"的那几项，
  //    因此升级 DSH、上游新增/修改预设都不会被本插件覆盖。
  ctx.inject(['permissionPresets', 'sessions'], (scope) => {
    const service = scope.permissionPresets
    try {
      const registeredNames = []
      const table = service?.presets
      if (table === null || typeof table !== 'object') {
        warn('拿不到预设表，未登记 AI 审批预设（本会话仍可用 /permission 已有预设）')
      } else {
        for (const name of presetSet) {
          if (Object.prototype.hasOwnProperty.call(table, name)) continue
          const spec = config.presetDefinitions[name]
          if (spec === undefined) {
            warn(`预设 ${name} 不在表里，且没有给出定义（presetDefinitions），跳过登记`)
            continue
          }
          table[name] = { ...spec }
          registeredNames.push(name)
          log(`已增量登记预设 ${name}（沙箱 ${spec.sandbox} / 审批 ${spec.approval}）`)
        }
        if (registeredNames.length > 0) {
          scope.effect?.(() => () => {
            for (const name of registeredNames) {
              try {
                delete table[name]
              } catch {
                /* ignore */
              }
            }
          })
        }
      }
    } catch (error) {
      warn(`登记预设失败：${error?.message ?? error}`)
    }

    // 让"新会话默认走 AI 审批"真正生效。
    //
    // 时机：预设服务自己的 session/created 处理器会把新会话 pin 成**它**配置的
    // defaultPreset（组合里是 workspace-write）—— 也就是本插件跑之前日志里已经有
    // permission/preset 了。所以判据不能是"没记录才写"，否则永远不生效。
    //
    // 判据（缺一不可）：
    //   * 会话是插件启动之后新建的（恢复/分叉出来的老会话不动）；
    //   * 日志里只有一条 permission/preset（= 服务 pin 的）；两条以上说明用户亲手
    //     切过预设，那是用户的意思，绝不改写；
    //   * 那条记录的值是组合默认值（workspace-write）或本插件接管的预设名。
    // ai-approval 与 workspace-write 的旋钮取值相同、推导二义，所以必须显式写进日志。
    if (typeof config.defaultPreset === 'string' && presetSet.has(config.defaultPreset)) {
      const currentDefault = config.defaultPreset
      /** 已做过决策的会话：兜底路径会反复经过这里，判过一次就不再重算。 */
      const settled = new WeakSet()
      const startedAt = Date.now()

      /** 记一行落地记录（异步写，失败不影响宿主）。 */
      const note = (session, via, decision, extra) => {
        const line = {
          time: new Date().toISOString(),
          via,
          sessionId: typeof session?.id === 'string' ? session.id : null,
          decision,
          ...extra,
        }
        appendAuditLine(PRESET_LOG, line)
        log(`默认预设[${via}] ${decision}${extra?.current === undefined ? '' : ` (当前 ${extra.current})`}`)
      }

      /**
       * 把新会话显式落到 AI 审批。`via` 只用于记录：'session/created' 是主路径，
       * 'tools/pre-execute' 是兜底路径（主路径万一没送达或时序相反时补上）。
       */
      const adoptDefaultPreset = (session, via) => {
        try {
          if (session === null || typeof session !== 'object') return
          if (settled.has(session)) return
          const createdAt = Number(session.header?.createdAt ?? Number.NaN)
          if (Number.isFinite(createdAt) && createdAt < startedAt - ADOPT_FRESH_WINDOW_MS) {
            settled.add(session)
            note(session, via, '跳过：老会话（恢复/分叉）', { createdAt })
            return
          }
          const history = presetHistory(session)
          const current = history.length === 0 ? null : history[history.length - 1].preset
          if (history.length > 1) {
            settled.add(session)
            note(session, via, '跳过：用户已手动切过预设', { current, switches: history.length })
            return
          }
          if (current === currentDefault) {
            settled.add(session)
            note(session, via, '无需改动：已经是目标预设', { current })
            return
          }
          if (current !== null && !presetSet.has(current) && !PINNED_DEFAULT_PRESETS.has(current)) {
            settled.add(session)
            note(session, via, '跳过：当前是组合里的其它预设', { current })
            return
          }
          const entry = switchPreset(service, session, currentDefault)
          settled.add(session)
          note(session, via, `已落到 ${currentDefault}`, { current, entry })
        } catch (error) {
          note(session, via, `失败：${error?.message ?? error}`, {})
          warn(`新会话套用预设 ${currentDefault} 失败：${error?.message ?? error}`)
        }
      }

      // 主路径：新会话创建。`global: true` 绕过作用域事件过滤 —— 宿主的
      // session/created 是按「作用域载体」派发的，没有这个标记的监听者会被静默略过。
      //
      // 0.2.2 起：宿主在 session/created 同步派发期间把会话标记为 announcement=dispatching，
      // 此间任何 append 都被拒绝（`session "…" cannot append before session/created completes`）。
      // 延后一个微任务，等 announce() 走完监听器循环、把 announcement 置为 complete 后再落地；
      // 兜底路径 tools/pre-execute 仍然保留，主路径失败也不会漏。
      scope.on('session/created', (session) => {
        queueMicrotask(() => adoptDefaultPreset(session, 'session/created'))
      }, { global: true })
      // 兜底路径：该会话的第一次工具调用之前再确认一次（卸载时移除）
      adopters.add(adoptDefaultPreset)
      scope.effect?.(() => () => {
        adopters.delete(adoptDefaultPreset)
      })
    }
  })

  // 5) `/ai-approval` 诊断命令：看状态与最近判定记录（记录读审计日志，不占内存）。
  ctx.inject(['commands'], (scope) => {
    const disposeCommand = scope.commands.register({
      name: 'ai-approval',
      description: '查看 AI 审批状态与最近的判定记录（审计日志见 $DSH_HOME/ai-approval/decisions.jsonl）',
      input: { hint: '[<条数>]' },
      handler: async ({ agent, rawInput }) => {
        const limit = clampCount(Number.parseInt(String(rawInput ?? '').trim(), 10))
        const preset = currentPresetOf(agent?.session)
        const activeNow = preset !== null && presetSet.has(preset)
        const recent = await readRecentDecisions(limit)
        const head = [
          `AI 审批：本会话预设 ${preset ?? '(未记录，组合默认)'} → ${activeNow ? '已启用' : '未启用'}`,
          `判定不放行时：${denyOutcome === 'reject' ? '直接拒绝本次请求（不弹人工审批，Agent 换方案继续）' : '交回人工审批卡片'}`,
          `接管的预设：${[...presetSet].join(', ')}；审计日志：${AUDIT_FILE}`,
        ]
        if (recent.length === 0) return { kind: 'success', text: [...head, '暂无判定记录。'].join('\n') }
        const rows = recent.map((record) => {
          const time = typeof record.time === 'string' ? record.time.replace('T', ' ').slice(0, 19) : '?'
          const action = record.action === 'allowed-once'
            ? '放行'
            : record.action === 'rejected'
              ? 'AI 拒绝'
              : record.action === 'escalated-to-human'
                ? '转人工'
                : '拒绝'
          const confidence = record.judge?.confidence === undefined || record.judge?.confidence === null ? '' : `/${record.judge.confidence}`
          return `${time}  ${action}  ${record.toolName} → ${record.targetMode}  ${record.judge?.reason ?? ''}${confidence}`
        })
        return { kind: 'success', text: [...head, '', `最近 ${recent.length} 条：`, ...rows].join('\n') }
      },
    })
    if (typeof disposeCommand === 'function') scope.effect?.(() => disposeCommand)
    else if (disposeCommand && typeof disposeCommand.dispose === 'function') scope.effect?.(() => () => disposeCommand.dispose())
  })

  log(`已挂载：预设 ${[...presetSet].join(' / ')}，审计日志 ${AUDIT_FILE}`)
  // 启动信号：宿主进程的 stdout 里留一行，便于确认插件确实被加载。
  console.log(`[${name}] mounted (presets: ${[...presetSet].join(', ')}; audit: ${AUDIT_FILE})`)
}

/** 读取审计日志末尾若干条；读不到就返回空数组（诊断命令不该因为日志缺失而失败）。 */
async function readRecentDecisions(limit) {
  let text
  try {
    text = await readFile(AUDIT_FILE, 'utf8')
  } catch {
    return []
  }
  const lines = text.split('\n').filter((line) => line.trim().length > 0)
  const records = []
  for (const line of lines.slice(-limit)) {
    try {
      records.push(JSON.parse(line))
    } catch {
      /* 跳过写坏的尾行 */
    }
  }
  return records.reverse()
}

function clampCount(value) {
  if (!Number.isInteger(value) || value <= 0) return 10
  return Math.min(value, 50)
}

function noticeMessage(summary) {
  return userMessage(summary, { form: 'notice', summary })
}

// 保留导出，便于本地自测与真实模型探针复用纯函数与常量。
export const internals = {
  AUDIT_FILE,
  AUDIT_DIR,
  PRESET_LOG,
  DEFAULT_CONFIG,
  PINNED_DEFAULT_PRESETS,
  judgeSystemPrompt,
  judgeUserPrompt,
  createTextCollector,
  userMessage,
  summarizeArgs,
  parseVerdict,
  parseEscalation,
  presetFromSession,
  presetHistory,
  // 预设切换适配：自测验证"新版 set / 旧版两参 apply / 两者都不可用"三条分支
  switchPreset,
}
