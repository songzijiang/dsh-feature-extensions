/**
 * dsh-tool-gate — 披露规则的解析与落盘（纯逻辑 + 一点文件 IO，零外部依赖）
 *
 * 规则的**唯一权威来源**是一份 markdown：默认 `~/.dsh/tool-gate/rules.md`。
 * 之所以用 md 而不是 YAML/JSON：这些规则是给人反复手改的，注释、分组、空行都很重要，
 * 顺带也能被整体读写：设置页可保存全文，手改文件也立即生效。
 *
 * 语法（大小写不敏感，中英文冒号/逗号都认）：
 *
 *   ## always                每行一个工具名（精确名）
 *   cua_driver_native__list_apps
 *
 *   ## never                 同上，优先级高于 always
 *   deepseek_key_usage
 *
 *   ## rule: notion 只读     一条「渐进式」规则
 *   match: mcp__notion__notion-search, mcp__notion__notion-fetch
 *                                这条规则管哪些工具（精确名，**不支持前缀通配**）
 *   desc: 检索、浏览 Notion 页面与数据库
 *                                一句话说明这组负责什么。会出现在 enable_tool_group 的
 *                                「可申请的组」目录里，帮模型判断该申请哪一组（可选）。
 *                                写法二选一：`desc: …` 或 `# desc: …`（后者是注释形式，
 *                                序列化时统一用它 —— 旧版解析器会当注释跳过，更安全）
 *   keywords: notion, 笔记         用户说什么时触发
 *   allow: mcp__notion__notion-search
 *                                触发后**只**放行 match 里的哪些（省略 = match 全放）
 *
 * 语义：
 *   1. 命中 `never`            → 永不注入
 *   2. 命中 `always`           → 始终注入
 *   3. 其余为渐进式：只有「某条 rule 已激活，且该工具在它的 match 内、又被它的 allow 允许」时才注入
 *   4. 不被任何段落覆盖的工具 → 按调用方的 unmatchedPolicy 处理（默认**不注入**）
 *
 * 这样「提到 notion」与「要用 notion 创建页面」可以由不同规则分别放行不同工具，
 * 也就是「用到哪个才注入哪个」。
 */

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'

/**
 * 工具名匹配 —— **只认精确名**。
 *
 * 前缀通配（`mcp__notion__*`）已移除：它会让「规则里写的」和「界面上显示的」
 * 永远对不齐（前缀声称管着一批工具，但其中某些已被显式分到别的组）。
 * 现在规则里写什么就是什么，组卡片上的清单和实际生效的工具逐字一致。
 *
 * 历史模板里的 `*` 会被当成普通字符处理，因此不会命中任何工具 —— 保守且可预期。
 */
export function matchesPattern(name, pattern) {
  if (typeof name !== 'string' || typeof pattern !== 'string') return false
  const trimmed = pattern.trim()
  return trimmed.length > 0 && name === trimmed
}

/** 任一模式命中即为真。 */
export function matchesAny(name, patterns) {
  if (!Array.isArray(patterns)) return false
  for (const pattern of patterns) {
    if (matchesPattern(name, pattern)) return true
  }
  return false
}

/** 按中英文逗号切列表，顺带清理空白与空项。 */
export function splitList(text) {
  return String(text ?? '')
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

/**
 * 解析 rules.md。
 * 解析不了的行一律忽略，绝不抛错 —— 用户手写的东西必须容错。
 * @returns {{ always: string[], never: string[], rules: Array<{name:string, match:string[], keywords:string[], allow:string[]}> }}
 */
export function parseRules(markdown) {
  const result = { always: [], never: [], strict: [], rules: [] }
  let section = null

  for (const rawLine of String(markdown ?? '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line.length === 0) continue

    if (line.startsWith('## ')) {
      const title = line.slice(3).trim()
      const lowered = title.toLowerCase()
      if (lowered === 'always') section = { type: 'always' }
      else if (lowered === 'never') section = { type: 'never' }
      else if (lowered === 'strict') section = { type: 'strict' }
      else if (lowered.startsWith('rule:')) {
        const name = title.slice(5).trim()
        const rule = { name: name.length > 0 ? name : `rule-${result.rules.length + 1}`, match: [], keywords: [], allow: [], desc: '' }
        result.rules.push(rule)
        section = { type: 'rule', rule }
      } else {
        section = null // 未知段落：整段跳过
      }
      continue
    }

    // 注释与一级标题（放在 ## 判断之后，否则会把 `## always` 当成注释）
    //
    // `# desc: 说明` 是用途说明的**注释写法**：旧版解析器会把它当普通注释跳过，
    // 所以即使插件代码回退到旧版本也不会把这一行误当 allow 续行（明文 `desc:` 就会）。
    // 序列化时统一写这种形式，见 serializeRuleBody。
    if (section !== null && section.type === 'rule') {
      const commented = /^#\s*desc\s*[:：]\s*(.*)$/i.exec(line)
      if (commented !== null) {
        section.rule.desc = commented[1].trim()
        continue
      }
    }
    if (line.startsWith('#')) continue
    if (section === null) continue

    if (section.type === 'always' || section.type === 'never' || section.type === 'strict') {
      for (const pattern of splitList(line)) result[section.type].push(pattern)
      continue
    }

    const matched = line.match(/^(match|keywords|allow|desc)\s*[:：]\s*(.*)$/i)
    if (matched !== null) {
      const key = matched[1].toLowerCase()
      // desc 是一句人话说明（会进 enable_tool_group 的能力目录），不做逗号切分
      if (key === 'desc') {
        section.rule.desc = matched[2].trim()
        continue
      }
      const values = splitList(matched[2])
      if (key === 'match') section.rule.match.push(...values)
      else if (key === 'keywords') section.rule.keywords.push(...values)
      else section.rule.allow.push(...values)
      continue
    }

    // 没有 key 前缀的裸行：当作 allow 的续行，方便手写一长串工具
    section.rule.allow.push(...splitList(line))
  }

  return result
}

/** 判断某个工具当前该用什么模式。 */
export function modeOfTool(name, rules) {
  if (matchesAny(name, rules.never)) return 'never'
  if (matchesAny(name, rules.always)) return 'always'
  return 'progressive'
}

/**
 * 渐进式工具是否已被激活的规则放行。
 *
 * 一个工具只会出现在一个组的 match 里（无前缀通配后这条是硬保证），
 * 所以直接一轮线性查找即可，不需要"先精确后前缀"的两轮。
 *
 * @param activeRules 已激活的规则名集合
 * @returns 命中的规则名，未命中返回 undefined
 */
export function activeRuleFor(name, rules, activeRules) {
  for (const rule of rules.rules) {
    if (!activeRules.has(rule.name)) continue
    if (!rule.match.includes(name)) continue
    if (rule.allow.length > 0 && !matchesAny(name, rule.allow)) continue
    return rule.name
  }
  return undefined
}

/** 默认规则文件内容（首次运行、或用户删掉规则文件时落盘这一份）。 */
export const DEFAULT_RULES_MD = `# 工具渐进披露规则

> 由 dsh-tool-gate 读取，决定哪些工具注入模型上下文。**改完立刻生效，不用重启。**
>
> 每个工具有三种状态：
>   始终注入   → 写进 ## always
>   始终不注入 → 写进 ## never
>   渐进式注入 → 归入某个 ## rule: 分组，靠这组的关键词触发
>
> 分组里列的是**精确工具名，不支持前缀通配**：写什么就是什么，
> 界面上显示的清单与这里逐字一致。
> **没归入任何分组的工具永不注入** —— 新工具需要手动加进合适的组。

## always
# 官方自带工具（@deepseek-ai/* 插件注册的，例如 MCP 资源读取、工作区依赖查询）
# 由插件内置清单**自动豁免**，不需要写在这里。
# 这一段只用来额外指定你想「始终注入」的第三方工具。

## never
# 确定不需要的工具写这里。

## rule: DeepSeek 用量
keywords: 用量, 费用, 花费, 账单, 额度, token 统计
match: deepseek_key_usage
`

export function defaultRulesPath() {
  const home = process.env.DSH_HOME ?? join(homedir(), '.dsh')
  return join(home, 'tool-gate', 'rules.md')
}

/**
 * 读规则文件；仅在文件不存在（ENOENT）时落盘默认模板再读，其他读异常向上抛出以防覆写用户规则。
 * @returns {{ rules: ReturnType<typeof parseRules>, markdown: string, created: boolean, path: string }}
 */
export function loadRules(path = defaultRulesPath()) {
  try {
    const markdown = readFileSync(path, 'utf8')
    return { rules: parseRules(markdown), markdown, created: false, path }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    try {
      saveRules(DEFAULT_RULES_MD, path)
      return { rules: parseRules(DEFAULT_RULES_MD), markdown: DEFAULT_RULES_MD, created: true, path }
    } catch {
      // 写不进去也不影响功能：用内置默认继续跑
      return { rules: parseRules(DEFAULT_RULES_MD), markdown: DEFAULT_RULES_MD, created: false, path }
    }
  }
}

/** 原子写规则文件（管理接口用）：同目录临时文件 + rename，失败时清理临时文件。 */
export function saveRules(markdown, path = defaultRulesPath()) {
  const temp = `${path}.tmp-${process.pid}-${randomUUID()}`
  try {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(temp, String(markdown ?? ''), 'utf8')
    renameSync(temp, path)
  } catch (error) {
    try {
      rmSync(temp, { force: true })
    } catch {
      /* ignore */
    }
    throw error
  }
}

/**
 * 在 md 里把某个工具名从 `## always` / `## never` 段落中增删（设置页改三态用）。
 * 只动这两个段落，其余内容**逐字保留**，避免把用户手写的注释/规则搅乱。
 * @param mode 'always' | 'never' | 'progressive'（progressive = 从两段里都删掉）
 */
export function applyToolMode(markdown, toolName, mode) {
  const lines = String(markdown ?? '').split(/\r?\n/)
  const out = []
  let section = null

  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith('## ')) {
      const title = trimmed.slice(3).trim().toLowerCase()
      section = title === 'always' ? 'always' : title === 'never' ? 'never' : null
      out.push(line)
      continue
    }
    // 该工具在 always/never 段里的旧条目：支持拆解同行逗号分隔列表
    if (section !== null && trimmed.length > 0 && !trimmed.startsWith('#')) {
      const items = splitList(trimmed)
      if (items.includes(toolName)) {
        const remaining = items.filter((item) => item !== toolName)
        if (remaining.length > 0) out.push(remaining.join(', '))
        continue
      }
    }
    out.push(line)
  }

  if (mode === 'progressive') return out.join('\n')

  // 找到目标段落，在其内容末尾插入（跳过注释行之后）
  const target = `## ${mode}`
  const index = out.findIndex((line) => line.trim().toLowerCase() === target)
  if (index === -1) {
    // 段落不存在：追加到末尾
    out.push('', target, toolName)
    return out.join('\n')
  }
  let insertAt = index + 1
  while (insertAt < out.length && !out[insertAt].trim().startsWith('## ')) insertAt += 1
  // 往前跳过尾部空行，让工具名紧跟段落内容
  let back = insertAt
  while (back > index + 1 && out[back - 1].trim() === '') back -= 1
  out.splice(back, 0, toolName)
  return out.join('\n')
}

/**
 * 列出所有「组」：组 = `## rule: 名字`，一类工具共享一条注入规则。
 *
 * 一个工具只属于一个组 —— `match` 里是**精确工具名**，不支持前缀通配，
 * 所以「组里写了什么」和「界面上显示什么」逐字一致，不会有两个组同时声称拥有它。
 *
 * @param tools `[{ name, chars, mode, source }]`
 */

/** 列出所有分组（组 = ## rule: 名字）。match 里是精确工具名，不支持前缀通配。 */
export function listGroups(rules, tools) {
  const known = new Set(tools.map((tool) => tool.name))

  return rules.rules.map((rule) => {
    // 无前缀通配后，成员就是「match 里逐一列出、且当前确实存在」的工具，一一对应
    const members = tools.filter((tool) => rule.match.includes(tool.name))
    const allowed = rule.allow.length === 0 ? members : members.filter((tool) => matchesAny(tool.name, rule.allow))
    return {
      name: rule.name,
      desc: rule.desc ?? '',
      match: rule.match,
      keywords: rule.keywords,
      allow: rule.allow,
      allowAll: rule.allow.length === 0,
      toolCount: members.length,
      toolChars: members.reduce((sum, tool) => sum + tool.chars, 0),
      allowedCount: allowed.length,
      allowedChars: allowed.reduce((sum, tool) => sum + tool.chars, 0),
      // 规则里列了、但当前 DSH 里不存在的工具名（工具改名或插件卸载后的残留）
      missing: rule.match.filter((name) => !known.has(name)),
      tools: members.map((tool) => tool.name).sort(),
    }
  })
}

/** 把一组 match/keywords/allow 序列化成 `## rule:` 段落的正文行。 */
function serializeRuleBody(patch) {
  const out = []
  const emit = (key, values) => {
    if (values === undefined) return
    // 空列表不输出：正文是整体重写的，缺行即等于空。写一个光秃秃的 `allow:` 只会污染文件。
    if (values.length === 0) return
    out.push(`${key}: ${values.join(', ')}`)
  }
  // desc 是一句话，不是列表：写了才输出，写了空串等于没写。
  // 用注释形式输出（`# desc:`）：旧版解析器会跳过它，不会误当 allow 续行。
  if (typeof patch.desc === 'string' && patch.desc.trim().length > 0) out.push(`# desc: ${patch.desc.trim()}`)
  emit('match', patch.match)
  emit('keywords', patch.keywords)
  emit('allow', patch.allow)
  return out
}

/**
 * 就地改写某个 `## rule:` 段落（不存在则追加）。
 * 段落里的注释行**原样保留** —— 那些注释往往是用户写给自己看的说明。
 * patch 应当是完整值（调用方先与现有值合并），避免只改关键词却把 match 写丢。
 */
export function applyGroupRule(markdown, name, patch) {
  const lines = String(markdown ?? '').split(/\r?\n/)
  const want = String(name).trim().toLowerCase()
  let start = -1
  let end = -1

  for (let index = 0; index < lines.length; index++) {
    const trimmed = lines[index].trim()
    if (!trimmed.startsWith('## ')) continue
    const title = trimmed.slice(3).trim().toLowerCase()
    if (start === -1) {
      // 与 parseRules 一致：`## rule:名字` / `## rule: 名字` 都算同一段。
      if (title.startsWith('rule:') && title.slice(5).trim() === want) start = index
      continue
    }
    end = index
    break
  }

  if (start === -1) {
    const body = [`## rule: ${String(name).trim()}`, ...serializeRuleBody(patch)]
    return [...lines, '', ...body].join('\n')
  }
  if (end === -1) end = lines.length

  // 段落里的注释行原样保留 —— 但 `# desc:` 是**当前 desc 的旧副本**：patch 里既然带了 desc，
  // serializeRuleBody 会重新输出一行，这里必须先滤掉。否则每保存一次就多攒一行重复说明。
  const comments = lines
    .slice(start + 1, end)
    .filter((line) => line.trim().startsWith('#'))
    .filter((line) => !/^#\s*desc\s*[:：]/i.test(line.trim()))
  const next = [...lines.slice(0, start + 1), ...comments, ...serializeRuleBody(patch), ...lines.slice(end)]
  return next.join('\n')
}

/**
 * 把某个工具归到指定组：写进该组的 match，并从其它组的 match 里删掉 —— 保证唯一归属。
 *
 * 2026-10-14：归组 = 「按需注入」，所以先把该工具从 `## always` / `## never` 段里摘掉
 * （复用 applyToolMode 的 progressive 分支）。否则 modeOfTool 会先返回 always/never，
 * 界面显示的和分组无关 —— 这正是「给内置工具选按需却没反应」的根因。
 *
 * 目标组不存在则新建一个 `## rule:` 段（新组只有这一条 match、没有关键词，
 * 需要另外填 keywords 才会被触发）。
 */
export function assignToolToGroup(markdown, tool, groupName) {
  const name = String(groupName ?? '').trim()
  const target = String(tool ?? '').trim()
  if (name.length === 0 || target.length === 0) return String(markdown ?? '')

  const base = applyToolMode(String(markdown ?? ''), target, 'progressive')
  const parsed = parseRules(base)
  let next = base
  let exists = false

  for (const rule of parsed.rules) {
    const isTarget = rule.name === name
    if (isTarget) exists = true
    const nextMatch = isTarget ? [...rule.match.filter((item) => item !== target), target] : rule.match.filter((item) => item !== target)
    const unchanged = nextMatch.length === rule.match.length && nextMatch.every((item, index) => item === rule.match[index])
    if (unchanged) continue
    next = applyGroupRule(next, rule.name, { match: nextMatch, keywords: rule.keywords, allow: rule.allow, desc: rule.desc })
  }

  if (!exists) next = applyGroupRule(next, name, { match: [target], keywords: [], allow: [], desc: '' })
  return next
}

/** 定位一个 `## rule: 名字` 段落的行区间。 */
function findRuleSection(lines, name) {
  const want = String(name).trim().toLowerCase()
  let start = -1
  let end = -1
  for (let index = 0; index < lines.length; index++) {
    const trimmed = lines[index].trim()
    if (!trimmed.startsWith('## ')) continue
    const title = trimmed.slice(3).trim().toLowerCase()
    if (start === -1) {
      if (title.startsWith('rule:') && title.slice(5).trim() === want) start = index
      continue
    }
    end = index
    break
  }
  if (start !== -1 && end === -1) end = lines.length
  return { start, end }
}

/** 删除一个分组（整段移除）。只动 `## rule:`，不碰 always / never / strict。 */
export function removeGroup(markdown, name) {
  const lines = String(markdown ?? '').split(/\r?\n/)
  const { start, end } = findRuleSection(lines, name)
  if (start === -1) return String(markdown ?? '')
  // 顺带吃掉段落前紧邻的空行，免得留下一坨双空行
  let from = start
  while (from > 0 && lines[from - 1].trim() === '') from -= 1
  return [...lines.slice(0, from), ...lines.slice(end)].join('\n')
}

/** 重命名一个分组（只改段落标题，组内规则原样保留）。 */
export function renameGroup(markdown, from, to) {
  const target = String(to ?? '').trim()
  if (target.length === 0) return String(markdown ?? '')
  const lines = String(markdown ?? '').split(/\r?\n/)
  const { start } = findRuleSection(lines, from)
  if (start === -1) return String(markdown ?? '')
  const next = [...lines]
  next[start] = `## rule: ${target}`
  return next.join('\n')
}
