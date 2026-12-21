/**
 * dsh-tool-gate — 设置页数据面（Host 半边，零外部依赖）
 *
 * 这个文件干什么
 * --------------
 * 给「工具渐进披露」的**设置页签**（客户端半边 lib/client.js）提供同源 HTTP 接口：
 * 读工具/分组/统计、改单个工具的三态、增删改分组、整份 rules.md 存取。
 *
 * 2026-10-14：原先还有一个自带的 HTML 管理页（GET /tool-gate，整页 HTML/CSS/JS 内联在
 * 模板字符串里），已按用户要求**彻底移除** —— 界面统一收敛到 DSH 设置页签，这里只留数据面。
 *
 * 注册的路由（全部挂在 DSH 宿主的 webServer 上，同源）
 * --------------------------------------------------
 *   GET  /api/tool-gate/state       { ok, rulesPath, markdown, tools, stats, groups, sessions }
 *   POST /api/tool-gate/rules       body { markdown } → 写盘 + 热重载 → 最新 state
 *   POST /api/tool-gate/tool-mode   body { name, mode } → 改 rules.md 的两段 → 最新 state
 *   POST /api/tool-gate/group       保存某个分组的 match / keywords / allow / desc
 *   POST /api/tool-gate/assign      把某个工具改归到指定分组
 *   POST /api/tool-gate/group-delete / group-rename
 *
 * 所有路由都做了：方法校验（405）、异常兜底（500 JSON，绝不把异常抛给 server）、
 * `cache-control: no-store`、请求体 1 MiB 上限、loopback 来源校验。
 * 路由声明的准入是 `anonymous`：新版本 DSH 宿主的默认 `required` 会要求浏览器登录
 * Cookie，而本机脚本（tool-gate-organize 技能）没有该 Cookie。所有路由在 wrap() 里
 * 都先走 verifyLocalRequest 的环回 + 同源校验，不依赖宿主 Cookie。
 *
 * 降级策略
 * --------
 * 路由是**可选能力**：拿不到 webServer 就只记一条日志（先直接取，取不到用
 * `ctx.inject(['webServer'])` 等它迟到），绝不抛错、绝不影响门控本身。
 */

import { verifyLocalRequest } from '../../../lib/http-utils.mjs'

/** 请求体上限：rules.md 撑死几十 KB，1 MiB 足够，防止有人拿大 body 打内存。 */
const MAX_BODY_BYTES = 1024 * 1024

/** 读取请求体的超时：连接半开时不至于一直挂着。 */
const BODY_TIMEOUT_MS = 30_000

/** 工具名长度上限（防呆，不是安全边界）。 */
const MAX_TOOL_NAME_LENGTH = 200

/** 分组用途说明（desc）长度上限：一句话，会常驻在 enable_tool_group 的描述里。 */
const MAX_DESC_LENGTH = 200

const STATE_ENDPOINT = '/api/tool-gate/state'
const RULES_ENDPOINT = '/api/tool-gate/rules'
const TOOL_MODE_ENDPOINT = '/api/tool-gate/tool-mode'
const GROUP_ENDPOINT = '/api/tool-gate/group'
const ASSIGN_ENDPOINT = '/api/tool-gate/assign'
const GROUP_DELETE_ENDPOINT = '/api/tool-gate/group-delete'
const GROUP_RENAME_ENDPOINT = '/api/tool-gate/group-rename'

/** 三态。progressive = 不写进 always/never，回到默认按规则判定。 */
const MODES = ['always', 'progressive', 'never']

// ---------------------------------------------------------------------------
// 内部小工具（全部防御性：这些回调由插件提供，随时可能是 undefined 或抛错）
// ---------------------------------------------------------------------------

function noop() {}

function messageOf(error) {
  if (error === null || error === undefined) return 'unknown error'
  if (typeof error === 'string') return error
  return String(error.message ?? error)
}

/** 带 HTTP 状态码的错误：抛到路由外层会转成对应状态码的 JSON。 */
function httpError(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

/** 只有能确定是「非 loopback」时才拒绝；地址未知时放行（说明：DSH 只监听 127.0.0.1）。 */
function isLoopback(req) {
  let address
  try {
    address = req?.socket?.remoteAddress ?? req?.connection?.remoteAddress
  } catch {
    return true
  }
  if (typeof address !== 'string' || address.length === 0) return true
  const normalized = address.startsWith('::ffff:') ? address.slice(7) : address
  if (normalized === '::1' || normalized === '::ffff:127.0.0.1') return true
  if (normalized === 'localhost') return true
  if (normalized.startsWith('127.')) return true
  return false
}

function baseHeaders(extra) {
  return Object.assign({ 'cache-control': 'no-store, no-cache, must-revalidate' }, extra ?? {})
}

function sendJson(res, status, payload) {
  let body
  try {
    body = JSON.stringify(payload === undefined ? {} : payload)
  } catch (error) {
    body = JSON.stringify({ ok: false, error: `响应序列化失败：${messageOf(error)}` })
  }
  const buffer = Buffer.from(body, 'utf8')
  try {
    res.writeHead(
      status,
      baseHeaders({ 'content-type': 'application/json; charset=utf-8', 'content-length': String(buffer.byteLength) }),
    )
  } catch {
    /* 头已经发出去了（例如 handler 里先写了响应），尽力而为 */
  }
  try {
    res.end(buffer)
  } catch {
    /* 连接已断开 */
  }
}

/** 方法校验；不匹配时回 405 并返回 false。 */
function requireMethod(req, res, method) {
  const actual = String(req?.method ?? 'GET').toUpperCase()
  if (actual === method) return true
  try {
    res.setHeader?.('allow', method)
  } catch {
    /* ignore */
  }
  sendJson(res, 405, { ok: false, error: `只支持 ${method}，收到 ${actual}` })
  return false
}

/** 从 Node 流里读完整请求体（带上限与超时）。 */
function readRawBody(req) {
  return new Promise((resolve, reject) => {
    if (typeof req?.on !== 'function') {
      reject(httpError(400, '无法读取请求体：req 不是可读流'))
      return
    }
    let size = 0
    let done = false
    let timer = null
    const chunks = []

    function cleanup() {
      try {
        req.off?.('data', onData)
        req.off?.('end', onEnd)
        req.off?.('error', onError)
      } catch {
        /* ignore */
      }
    }

    function settle(error, value) {
      if (done) return
      done = true
      if (timer !== null) clearTimeout(timer)
      cleanup()
      if (error !== null && error !== undefined) reject(error)
      else resolve(value)
    }

    function onData(chunk) {
      if (done) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8')
      size += buffer.byteLength
      if (size > MAX_BODY_BYTES) {
        settle(httpError(413, `请求体超过上限 ${MAX_BODY_BYTES} 字节`))
        try {
          req.destroy?.()
        } catch {
          /* ignore */
        }
        return
      }
      chunks.push(buffer)
    }

    function onEnd() {
      settle(null, Buffer.concat(chunks).toString('utf8'))
    }

    function onError(error) {
      settle(httpError(400, `读取请求体失败：${messageOf(error)}`))
    }

    timer = setTimeout(() => settle(httpError(408, '读取请求体超时')), BODY_TIMEOUT_MS)
    req.on('data', onData)
    req.on('end', onEnd)
    req.on('error', onError)
  })
}

/** 读 JSON 请求体。兼容宿主已经预解析（req.body 为对象）的情况。 */
async function readJsonBody(req) {
  const pre = req?.body
  if (pre !== null && pre !== undefined && typeof pre === 'object' && !Buffer.isBuffer(pre)) return pre
  if (typeof pre === 'string') {
    const text = pre.trim()
    if (text.length === 0) return {}
  }
  const raw = typeof pre === 'string' ? pre : await readRawBody(req)
  const trimmed = String(raw ?? '').trim()
  if (trimmed.length === 0) return {}
  try {
    const parsed = JSON.parse(trimmed)
    if (parsed === null || typeof parsed !== 'object') throw new Error('not an object')
    return parsed
  } catch (error) {
    throw httpError(400, `请求体不是合法 JSON 对象：${messageOf(error)}`)
  }
}

// ---------------------------------------------------------------------------
// rules.md 的纯文本编辑：只动 `## always` / `## never` 两段的独立行
// ---------------------------------------------------------------------------

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*$/

/** 拆行，并记住原来的换行风格（CRLF 文件写回去仍是 CRLF）。 */
function splitLines(markdown) {
  const text = String(markdown ?? '')
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  return { lines: text.split(/\r?\n/), eol }
}

/**
 * 列出所有标题段：[{ level, title, start(标题行), end(独占) }]。
 * end = 下一个 level <= 自己的标题行；没有就是文件末尾。
 */
function sectionRanges(lines) {
  const heads = []
  for (let index = 0; index < lines.length; index += 1) {
    const match = HEADING_RE.exec(lines[index])
    if (match !== null) heads.push({ level: match[1].length, title: match[2].trim(), start: index, end: lines.length })
  }
  for (let index = 0; index < heads.length; index += 1) {
    for (let next = index + 1; next < heads.length; next += 1) {
      if (heads[next].level <= heads[index].level) {
        heads[index].end = heads[next].start
        break
      }
    }
  }
  return heads
}

/** `## always` / `## never` 段（严格匹配二级标题，与 rules.js 解析器保持一致）。 */
function modeSections(lines, mode) {
  const wanted = mode === 'always' ? 'always' : 'never'
  return sectionRanges(lines).filter(
    (section) => section.level === 2 && section.title.toLowerCase() === wanted,
  )
}

/** 从一行里移除目标工具名（支持同行中英文逗号分隔与可选列表前缀）。 */
function removeToolFromLine(line, name) {
  const raw = String(line ?? '')
  const trimmed = raw.trim()
  if (trimmed.length === 0 || trimmed.startsWith('#')) return { matched: false, line: raw }
  const bullet = /^(\s*(?:[-*+]\s+)?)(.+)$/.exec(raw)
  const prefix = bullet !== null ? bullet[1] : ''
  const body = bullet !== null ? bullet[2] : trimmed
  const items = body
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  if (!items.includes(name)) return { matched: false, line: raw }
  const remaining = items.filter((item) => item !== name)
  if (remaining.length === 0) return { matched: true, line: null }
  return { matched: true, line: `${prefix}${remaining.join(', ')}` }
}

/** 在段尾（跳过末尾空行）插入一行纯工具名（与 rules.js 解析格式严格一致）。 */
function insertIntoSection(lines, section, name) {
  let at = section.end
  while (at > section.start + 1 && lines[at - 1].trim() === '') at -= 1
  lines.splice(at, 0, name)
}

/** 文件末尾补一个 `## always` / `## never` 段（文件里本来没有时）。 */
function appendSection(lines, mode, name) {
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop()
  if (lines.length > 0) lines.push('')
  lines.push(`## ${mode}`)
  lines.push(name)
  lines.push('')
}

/**
 * 把某个工具的三态写进 rules.md 文本：先从**所有** always/never 段删掉它的条目（支持同行逗号拆解），
 * 再按 mode 决定是否写进目标段。其余内容（注释、别的段、空行风格）一律原样保留。
 *
 * @returns {{ markdown: string, changed: boolean }}
 */
export function applyToolModeToMarkdown(markdown, name, mode) {
  if (!MODES.includes(mode)) throw httpError(400, `mode 必须是 ${MODES.join(' / ')}`)
  const source = String(markdown ?? '')
  const { lines, eol } = splitLines(source)

  // 1) 删除：从后往前，避免下标漂移
  const editable = [...modeSections(lines, 'always'), ...modeSections(lines, 'never')].sort(
    (left, right) => right.start - left.start,
  )
  let removed = 0
  for (const section of editable) {
    for (let index = section.end - 1; index > section.start; index -= 1) {
      const edited = removeToolFromLine(lines[index], name)
      if (!edited.matched) continue
      if (edited.line === null) lines.splice(index, 1)
      else lines[index] = edited.line
      removed += 1
    }
  }

  // 2) progressive：只移除，不写入
  if (mode !== 'progressive') {
    const after = modeSections(lines, mode)
    if (after.length > 0) {
      // 仅插入首个目标段（避免同名多段时 splice 下标偏移与重复写入）
      insertIntoSection(lines, after[0], name)
    } else {
      appendSection(lines, mode, name)
    }
  }

  const next = lines.join(eol)
  return { markdown: next, changed: next !== source, removed }
}

// ---------------------------------------------------------------------------
// createAdmin
// ---------------------------------------------------------------------------

/**
 * 建一个设置页数据面实例。
 *
 * @param {{
 *   ctx?: any,
 *   log?: { info?: Function, warn?: Function },
 *   rulesPath?: string,
 *   listTools?: () => Array<{ name: string, chars: number, mode: string, source: string }>,
 *   readRules?: () => ({ markdown: string } | string),
 *   writeRules?: (markdown: string) => ({ ok: boolean, error?: string } | void),
 *   reload?: () => void,
 * }} deps
 * @returns {{ mount: () => (() => void), handlers: object, paths: object, buildState: Function, applyToolModeToMarkdown: Function }}
 */
export function createAdmin(deps = {}) {
  const {
    ctx,
    log,
    rulesPath,
    listTools,
    readRules,
    writeRules,
    reload,
    listGroups,
    saveGroup,
    dropGroup,
    renameGroupTo,
    assignTool,
    gateRevision,
    gateInjection,
    gateSessions,
  } = deps ?? {}

  const warn = (message) => {
    try {
      log?.warn?.(`[tool-gate/admin] ${message}`)
    } catch {
      /* 日志本身出问题不能影响功能 */
    }
  }
  const info = (message) => {
    try {
      log?.info?.(`[tool-gate/admin] ${message}`)
    } catch {
      /* ignore */
    }
  }

  // ---- 插件回调的安全包装：全都要兜住，且不能让 undefined 打穿界面 ----

  function safeListTools() {
    try {
      if (typeof listTools !== 'function') return []
      const raw = listTools()
      if (!Array.isArray(raw)) return []
      const out = []
      for (const item of raw) {
        if (item === null || typeof item !== 'object') continue
        const name = typeof item.name === 'string' ? item.name : ''
        if (name.length === 0) continue
        const chars = Number.isFinite(item.chars) ? Math.max(0, Math.round(item.chars)) : 0
        const mode = MODES.includes(item.mode) ? item.mode : 'progressive'
        const source = typeof item.source === 'string' ? item.source : ''
        // 归属信息要带到界面上（「全部工具」的分组下拉靠它显示当前组）
        const group = typeof item.group === 'string' && item.group.length > 0 ? item.group : null
        // 工具说明：界面悬停/列表里展示「这工具是干嘛的」
        const description = typeof item.description === 'string' ? item.description : ''
        out.push({ name, chars, mode, source, group, explicit: item.explicit === true, description })
      }
      return out
    } catch (error) {
      warn(`listTools() 失败：${messageOf(error)}`)
      return []
    }
  }

  /**
   * 读规则全文。除了文本，还回报「这次读是否成功」——tool-mode 要靠它判断能不能安全改写：
   * 读失败（回调抛错、返回值不认识）时若照样用空字符串重建 rules.md，会把用户的规则清空。
   */
  function readRulesSafe() {
    try {
      if (typeof readRules !== 'function') return { markdown: '', ok: false, error: '插件未提供 readRules' }
      const result = readRules()
      if (typeof result === 'string') return { markdown: result, ok: true }
      if (result !== null && typeof result === 'object' && typeof result.markdown === 'string') {
        return { markdown: result.markdown, ok: true }
      }
      return { markdown: '', ok: false, error: 'readRules() 返回值无法识别（既不是字符串也没有 markdown 字段）' }
    } catch (error) {
      warn(`readRules() 失败：${messageOf(error)}`)
      return { markdown: '', ok: false, error: messageOf(error) }
    }
  }

  /**
   * 落盘 + 热重载。写成功但 reload 失败时会如实回报 reloadError（内容已经写进文件，
   * 不该谎报失败，也不该假装一切都好）。
   */
  function doWrite(markdown) {
    if (typeof writeRules !== 'function') return { ok: false, error: '插件未提供 writeRules，无法写入' }
    let result
    try {
      result = writeRules(markdown)
    } catch (error) {
      return { ok: false, error: `写入失败：${messageOf(error)}` }
    }
    if (result !== null && typeof result === 'object' && result.ok === false) {
      const detail = typeof result.error === 'string' && result.error.length > 0 ? result.error : '写入失败'
      return { ok: false, error: detail }
    }
    let reloadError = ''
    try {
      if (typeof reload === 'function') reload()
    } catch (error) {
      reloadError = messageOf(error)
      warn(`reload() 失败：${reloadError}`)
    }
    return { ok: true, reloadError }
  }

  /** 汇总设置页需要的全部状态。读失败也返回 ok:true（附空数据），让页面能给出可读提示。 */
  function buildState() {
    const tools = safeListTools()
    const rules = readRulesSafe()
    const markdown = rules.markdown
    const byMode = {
      always: { tools: 0, chars: 0 },
      progressive: { tools: 0, chars: 0 },
      never: { tools: 0, chars: 0 },
    }
    let totalChars = 0
    for (const tool of tools) {
      byMode[tool.mode].tools += 1
      byMode[tool.mode].chars += tool.chars
      totalChars += tool.chars
    }
    const payload = {
      ok: true,
      rulesPath: typeof rulesPath === 'string' && rulesPath.length > 0 ? 'rules.md' : '',
      markdown,
      tools,
      stats: {
        total: tools.length,
        totalChars,
        alwaysTools: byMode.always.tools,
        alwaysChars: byMode.always.chars,
        progressiveTools: byMode.progressive.tools,
        progressiveChars: byMode.progressive.chars,
        neverTools: byMode.never.tools,
        neverChars: byMode.never.chars,
        alwaysShare: totalChars > 0 ? byMode.always.chars / totalChars : 0,
        byMode,
      },
    }
    // 读失败时如实告知：此时设置页的 markdown 编辑框是空的，用户若直接保存会覆盖原文件。
    if (!rules.ok) payload.readError = rules.error ?? '未知错误'

    // 组视图：一类工具一条注入规则（## rule: 名字）。插件没提供就省略，设置页据此降级。
    if (typeof listGroups === 'function') {
      try {
        payload.groups = listGroups()
      } catch (error) {
        payload.groupsError = messageOf(error)
      }
    }
    // 供「注入事件」特效轮询：每次 gate 重算都会带上新的 revision
    if (typeof gateRevision === 'function') {
      try {
        payload.revision = gateRevision()
      } catch {
        /* ignore */
      }
    }
    if (typeof gateInjection === 'function') {
      try {
        payload.injection = gateInjection()
      } catch {
        /* ignore */
      }
    }
    // 每个会话当前实际注入了哪些工具（对话页状态栏的图标用）
    if (typeof gateSessions === 'function') {
      try {
        payload.sessions = gateSessions()
      } catch {
        /* ignore */
      }
    }
    return payload
  }

  // ---- 路由 handler（标准 Node (req, res)） ----

  function handleState(req, res) {
    if (!requireMethod(req, res, 'GET')) return
    sendJson(res, 200, buildState())
  }

  async function handleSaveRules(req, res) {
    if (!requireMethod(req, res, 'POST')) return
    const body = await readJsonBody(req)
    const markdown = body.markdown
    if (typeof markdown !== 'string') throw httpError(400, '缺少 markdown 字段（应为字符串）')

    const written = doWrite(markdown)
    if (!written.ok) {
      sendJson(res, 200, { ok: false, error: written.error })
      return
    }
    const payload = buildState()
    if (written.reloadError) payload.reloadError = written.reloadError
    payload.changed = true
    sendJson(res, 200, payload)
  }

  async function handleToolMode(req, res) {
    if (!requireMethod(req, res, 'POST')) return
    const body = await readJsonBody(req)
    const name = body.name
    const mode = body.mode
    if (typeof name !== 'string' || name.trim().length === 0) throw httpError(400, '缺少 name 字段（应为非空字符串）')
    // 只允许「单个工具名」形态：换行会污染段落结构，`#` 开头会写出新标题。
    if (/[\r\n]/.test(name)) throw httpError(400, 'name 不能包含换行')
    if (name !== name.trim()) throw httpError(400, 'name 首尾不能有空白')
    if (name.startsWith('#')) throw httpError(400, 'name 不能以 # 开头')
    if (name.length > MAX_TOOL_NAME_LENGTH) throw httpError(400, `name 过长（上限 ${MAX_TOOL_NAME_LENGTH} 字符）`)
    if (!MODES.includes(mode)) throw httpError(400, `mode 必须是 ${MODES.join(' / ')} 之一`)

    // 读不到当前内容就**不能**改：否则等于拿一段凭空重建的最小 markdown 覆盖掉用户的规则。
    const current = readRulesSafe()
    if (!current.ok) {
      throw httpError(500, `读不到当前规则文件，为避免覆盖已中止修改：${current.error ?? '未知错误'}`)
    }
    const edited = applyToolModeToMarkdown(current.markdown, name, mode)
    if (!edited.changed) {
      const payload = buildState()
      payload.changed = false
      sendJson(res, 200, payload)
      return
    }
    const written = doWrite(edited.markdown)
    if (!written.ok) {
      sendJson(res, 200, { ok: false, error: written.error })
      return
    }
    const payload = buildState()
    payload.changed = true
    if (written.reloadError) payload.reloadError = written.reloadError
    sendJson(res, 200, payload)
  }

  /**
   * 保存某一「组」的注入规则。
   * 组 = rules.md 里的 `## rule: 名字` 段落（一类工具共享一条注入规则）。
   * 前端可以直接传字符串数组，也可以传一行用逗号分隔的文本。
   */
  async function handleSaveGroup(req, res) {
    if (!requireMethod(req, res, 'POST')) return
    if (typeof saveGroup !== 'function') throw httpError(501, '插件未提供 saveGroup，无法按组保存')
    const body = await readJsonBody(req)

    const name = body.name
    if (typeof name !== 'string' || name.trim().length === 0) throw httpError(400, '缺少 name 字段（应为非空字符串）')
    if (/[\r\n]/.test(name)) throw httpError(400, 'name 不能包含换行')
    if (name.startsWith('#')) throw httpError(400, 'name 不能以 # 开头')
    if (name.length > MAX_TOOL_NAME_LENGTH) throw httpError(400, `name 过长（上限 ${MAX_TOOL_NAME_LENGTH} 字符）`)

    const normalize = (value, field) => {
      if (value === undefined || value === null) return undefined
      let list = value
      if (typeof list === 'string') {
        list = list.split(/[,\n，]/).map((part) => part.trim()).filter((part) => part.length > 0)
      }
      if (!Array.isArray(list)) throw httpError(400, `${field} 应为字符串数组`)
      const out = []
      for (const item of list) {
        if (typeof item !== 'string') throw httpError(400, `${field} 的元素应为字符串`)
        if (/[\r\n]/.test(item)) throw httpError(400, `${field} 的元素不能包含换行`)
        const trimmed = item.trim()
        if (trimmed.length > 0) out.push(trimmed)
      }
      return out
    }

    // desc 是一句话说明（进 enable_tool_group 的能力目录），不是列表
    let desc
    if (body.desc !== undefined && body.desc !== null) {
      if (typeof body.desc !== 'string') throw httpError(400, 'desc 应为字符串')
      if (/[\r\n]/.test(body.desc)) throw httpError(400, 'desc 不能包含换行')
      if (body.desc.length > MAX_DESC_LENGTH) throw httpError(400, `desc 过长（上限 ${MAX_DESC_LENGTH} 字符）`)
      desc = body.desc.trim()
    }

    let result
    try {
      result = saveGroup(name, {
        match: normalize(body.match, 'match'),
        keywords: normalize(body.keywords, 'keywords'),
        allow: normalize(body.allow, 'allow'),
        desc,
      })
    } catch (error) {
      sendJson(res, 200, { ok: false, error: messageOf(error) })
      return
    }
    if (result === null || result === undefined || result.ok !== true) {
      sendJson(res, 200, { ok: false, error: result?.error ?? '保存失败' })
      return
    }
    const payload = buildState()
    payload.changed = result.changed !== false
    sendJson(res, 200, payload)
  }

  /** 把某个工具改归到指定组（「全部工具」列表里的分组下拉）。 */
  async function handleAssign(req, res) {
    if (!requireMethod(req, res, 'POST')) return
    if (typeof assignTool !== 'function') throw httpError(501, '插件未提供 assignTool，无法改分组')
    const body = await readJsonBody(req)
    const tool = body.tool
    const group = body.group
    if (typeof tool !== 'string' || tool.trim().length === 0) throw httpError(400, '缺少 tool 字段（应为非空字符串）')
    if (typeof group !== 'string' || group.trim().length === 0) throw httpError(400, '缺少 group 字段（应为非空字符串）')
    if (/[\r\n]/.test(tool) || /[\r\n]/.test(group)) throw httpError(400, 'tool / group 不能包含换行')
    if (tool.length > MAX_TOOL_NAME_LENGTH || group.length > MAX_TOOL_NAME_LENGTH) {
      throw httpError(400, `tool / group 过长（上限 ${MAX_TOOL_NAME_LENGTH} 字符）`)
    }
    let result
    try {
      result = assignTool(tool.trim(), group.trim())
    } catch (error) {
      sendJson(res, 200, { ok: false, error: messageOf(error) })
      return
    }
    if (result === null || result === undefined || result.ok !== true) {
      sendJson(res, 200, { ok: false, error: result?.error ?? '改分组失败' })
      return
    }
    const payload = buildState()
    payload.changed = result.changed !== false
    sendJson(res, 200, payload)
  }

  /** 删除一个分组。 */
  async function handleGroupDelete(req, res) {
    if (!requireMethod(req, res, 'POST')) return
    if (typeof dropGroup !== 'function') throw httpError(501, '插件未提供 dropGroup，无法删除分组')
    const body = await readJsonBody(req)
    const name = body.name
    if (typeof name !== 'string' || name.trim().length === 0) throw httpError(400, '缺少 name 字段（应为非空字符串）')
    if (/[\r\n]/.test(name)) throw httpError(400, 'name 不能包含换行')
    const result = dropGroup(name.trim())
    if (result === null || result === undefined || result.ok !== true) {
      sendJson(res, 200, { ok: false, error: result?.error ?? '删除分组失败' })
      return
    }
    const payload = buildState()
    payload.changed = result.changed !== false
    sendJson(res, 200, payload)
  }

  /** 重命名一个分组。 */
  async function handleGroupRename(req, res) {
    if (!requireMethod(req, res, 'POST')) return
    if (typeof renameGroupTo !== 'function') throw httpError(501, '插件未提供 renameGroupTo，无法重命名分组')
    const body = await readJsonBody(req)
    const from = body.from
    const to = body.to
    if (typeof from !== 'string' || from.trim().length === 0) throw httpError(400, '缺少 from 字段（应为非空字符串）')
    if (typeof to !== 'string' || to.trim().length === 0) throw httpError(400, '缺少 to 字段（应为非空字符串）')
    if (/[\r\n]/.test(from) || /[\r\n]/.test(to)) throw httpError(400, 'from / to 不能包含换行')
    const result = renameGroupTo(from.trim(), to.trim())
    if (result === null || result === undefined || result.ok !== true) {
      sendJson(res, 200, { ok: false, error: result?.error ?? '重命名分组失败' })
      return
    }
    const payload = buildState()
    payload.changed = result.changed !== false
    sendJson(res, 200, payload)
  }

  const handlers = {
    [STATE_ENDPOINT]: handleState,
    [RULES_ENDPOINT]: handleSaveRules,
    [TOOL_MODE_ENDPOINT]: handleToolMode,
    [GROUP_ENDPOINT]: handleSaveGroup,
    [ASSIGN_ENDPOINT]: handleAssign,
    [GROUP_DELETE_ENDPOINT]: handleGroupDelete,
    [GROUP_RENAME_ENDPOINT]: handleGroupRename,
  }
  const paths = {
    state: STATE_ENDPOINT,
    rules: RULES_ENDPOINT,
    toolMode: TOOL_MODE_ENDPOINT,
    group: GROUP_ENDPOINT,
    assign: ASSIGN_ENDPOINT,
    groupDelete: GROUP_DELETE_ENDPOINT,
    groupRename: GROUP_RENAME_ENDPOINT,
  }

  // ---- 注册到宿主 webServer ----

  let disposed = false

  /**
   * 取 webServer 服务。两种形态都要认：
   *   - `ctx.get('webServer')` 直接返回服务本体（有 register）
   *   - `ctx.inject(['webServer'], (injected) => …)` 回调给的是**载荷** `{ webServer }`
   * 两种都拿不到就返回 undefined（调用方据此走迟到补挂或降级）。
   */
  function currentWebServer(injected) {
    if (injected !== null && injected !== undefined && typeof injected === 'object') {
      if (typeof injected.register === 'function') return injected
      const nested = injected.webServer
      if (nested !== null && nested !== undefined && typeof nested.register === 'function') return nested
    }
    try {
      const got = ctx?.get?.('webServer', false)
      if (got !== null && got !== undefined && typeof got.register === 'function') return got
    } catch (error) {
      warn(`读取 webServer 服务失败：${messageOf(error)}`)
    }
    return undefined
  }

  function wrap(path, handler) {
    return (req, res) => {
      const guard = verifyLocalRequest(req, { requireJson: String(req?.method ?? '').toUpperCase() === 'POST' })
      if (!guard.ok) {
        sendJson(res, guard.status, { ok: false, error: guard.error })
        return undefined
      }
      // 返回 promise：宿主若 await handler，异常兜底也会在响应写完之后才结束。
      return Promise.resolve()
        .then(() => handler(req, res))
        .catch((error) => {
          const status = Number.isInteger(error?.status) ? error.status : 500
          if (status >= 500) warn(`路由 ${path} 处理失败：${messageOf(error)}`)
          sendJson(res, status, { ok: false, error: messageOf(error) })
        })
    }
  }

  /** 注册四条路由；一条都没注册成功时返回 undefined（让调用方走 inject 迟到补挂）。 */
  function registerAll(webServer) {
    if (disposed || webServer === undefined) return undefined
    const disposers = []
    for (const [path, handler] of Object.entries(handlers)) {
      try {
        // auth: 'anonymous' 只跳过宿主的 Cookie 准入；wrap() 里的 verifyLocalRequest
        // 仍然限制来源为环回地址并检查 Host/Origin/Referer/Sec-Fetch-Site 与 JSON 类型。
        const dispose = webServer.register({ kind: 'exact', path, auth: 'anonymous', handler: wrap(path, handler) })
        disposers.push(typeof dispose === 'function' ? dispose : noop)
      } catch (error) {
        warn(`注册路由 ${path} 失败：${messageOf(error)}`)
      }
    }
    if (disposers.length === 0) return undefined
    info(`已注册管理路由 ${Object.keys(handlers).join(' , ')}（规则文件 ${rulesPath ?? '未知'}）`)
    return () => {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          /* 逐个回收，失败继续 */
        }
      }
    }
  }

  /**
   * 挂载。拿不到 webServer 时静默降级：只记日志、返回空操作，绝不抛错。
   * @returns {() => void} 注销函数（可能为空操作）
   */
  function mount() {
    if (disposed) return noop
    let dispose = registerAll(currentWebServer())
    if (dispose === undefined && typeof ctx?.inject === 'function') {
      let lateDispose
      try {
        ctx.inject(['webServer'], (injected) => {
          lateDispose = registerAll(currentWebServer(injected))
        })
      } catch (error) {
        warn(`等待 webServer 服务失败：${messageOf(error)}`)
      }
      return () => {
        disposed = true
        try {
          lateDispose?.()
        } catch {
          /* ignore */
        }
      }
    }
    if (dispose === undefined) {
      warn('拿不到 webServer 服务，设置页接口不可用（门控本身不受影响）')
      return noop
    }
    return () => {
      disposed = true
      try {
        dispose?.()
      } catch (error) {
        warn(`注销管理路由失败：${messageOf(error)}`)
      }
    }
  }

  return { mount, handlers, paths, buildState, applyToolModeToMarkdown }
}
