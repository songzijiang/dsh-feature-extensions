// dsh-deepseek-usage — Node half（由 dsh-turn-cost + dsh-deepseek-keyusage 合并而来）
//
// 一个宿主半边里装两套互不干扰的功能：
//
//   A. 花费投影与诊断（原 dsh-turn-cost）
//      · 登记会话投影 turnCost：「本对话累计花费」胶囊的数据源，按每次请求自己的路由与
//        计价时段折叠整段会话日志（lib/projection.mjs）；
//      · 处理 0.2.x 留下的客户端包补丁：默认撤掉（新界面由 lib/client.js 这个正式客户端
//        插件渲染），legacyPatch: true 时按旧逻辑维护、缺失/过时自动补；
//      · /turn-cost 诊断命令（状态 / 价目表 / 计价时段；patch|revert 只影响旧补丁）。
//
//   B. 多 API Key 用量（原 dsh-deepseek-keyusage）
//      · 数据来源（platform.deepseek.com 网页控制台接口，非公开 API，可能随平台变更）：
//          GET /api/v0/usage/by_api_key/amount?start=<sec>&end=<sec>&tz=<offsetSec>
//          GET /api/v0/usage/by_api_key/cost?start=<sec>&end=<sec>&tz=<offsetSec>
//          Authorization: Bearer <userToken>（localStorage 里的网页登录令牌，不是 sk- API Key）
//      · 两个接口都返回 按 api_key × 模型 × 时间桶 的数据：
//          amount.series[] = { api_key:{tracking_id,name,sensitive_id,valid}, model,
//                              buckets:[{ time, usage:{REQUEST,PROMPT_CACHE_HIT_TOKEN,
//                                       PROMPT_CACHE_MISS_TOKEN,RESPONSE_TOKEN} }] }
//          cost.data[]     = { currency, series:[{ api_key, model, buckets:[{time,cost}] }] }
//      · 关键约束（实测）：start/end 必须落在时间桶边界上（默认 UTC 零点；给了 tz 则按该
//        偏移的零点对齐），否则平台返回 INVALID_PARAM。因此这里始终按「本地日零点」构造
//        窗口，并把本地时区偏移作为 tz 传下去，面板上的“今日”就是用户本地的今天。
//      · Client↔Host RPC：webServer 路由 /dsh-deepseek-usage/api（POST JSON，按 action 分发）。
//      · 时间段：preset（today/yesterday/7d/30d/month/lastMonth/lifetime）与自定义 start/end
//        （YYYY-MM-DD，本地日界，自定义区间最长 MAX_RANGE_DAYS 天）二选一，由 resolveRange
//        统一归一；lifetime = 从 LIFETIME_FLOOR 到今天的「全部」，不受自定义上限钳制。
//      · 可选按 API Key 过滤（keys: tracking_id 列表，空/缺省 = 全部）：在合并/聚合之前过滤
//        每段 series，所以 totals/keys/models/daily/timeline/异常检测都只含选中的 key；
//        availableKeys 仍从过滤前的原始 series 提取全账号元信息，filter 回显本次生效筛选。
//
//   C. 账户余额（2026-11-03 新增）
//      · GET https://api.deepseek.com/user/balance（DeepSeek 公开 API）
//          Authorization: Bearer <sk- API Key>（DEEPSEEK_API_KEY，走 DSH 凭据 / 启动环境）
//      · 返回 { is_available, balance_infos[{ currency, total_balance, granted_balance,
//        topped_up_balance }] }；面板右上余额卡显示。
//      · 注意：这份 sk- API Key 与 B 的平台网页令牌（userToken）是两套凭据，互不通用。
//
// 界面在 lib/client.js（一个 client bundle 装两套界面，package.json 的 dsh.client +
// exports["./client"]），由宿主按包清单提供给浏览器。详见 README。

import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { readJsonBody, resolveDshHome, verifyLocalRequest } from '../../../lib/http-utils.mjs'
import { BEIJING_OFFSET_MS, FLASH_PRICE, PRO_FOLDED_AT_MS, PRO_PRICE, isPeak } from './pricing.mjs'
import { TURN_COST_PROJECTION_KEY, turnCostProjectionDefinition } from './projection.mjs'

export const name = 'dsh-deepseek-usage'
// cordis 从插件对象上读 .inject / .apply，必须用命名导出（不能 export default）。
export const inject = ['webServer', 'credentials', 'tools']

const API_ROUTE = '/dsh-deepseek-usage/api'
const TOKEN_FILE = 'dsh-deepseek-usage-token'
// 合并前的旧令牌文件名：启动时若只存在旧文件就迁到新名，用户不必重配。
const LEGACY_TOKEN_FILE = 'dsh-deepseek-keyusage-token'
const PLATFORM = 'https://platform.deepseek.com'
// 账户余额走 DeepSeek **公开 API**，只认 sk- API Key；与上面用量接口要的
// platform 网页令牌（userToken）是两套凭据，互不通用。
const BALANCE_URL = 'https://api.deepseek.com/user/balance'
const BALANCE_KEY_ENV = 'DEEPSEEK_API_KEY'
const DAY_SEC = 86400
// 自定义区间的上限（语义已从「所有窗口的上限」改成「只限制手选的 start/end」）：
// preset 窗口（今天/近 7 天/…/全部）各自固定，不受它钳制。
const MAX_RANGE_DAYS = 3650
// 平台数据从 2023 年起才有（更早的窗口不报错、返回空 series）：lifetime（「全部」）从这里起扫。
const LIFETIME_FLOOR = '2023-01-01'

// platform.deepseek.com 前面有 WAF，裸 fetch 需要浏览器形态的头
const PLATFORM_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  Origin: PLATFORM,
  Referer: PLATFORM + '/usage',
}

// lifetime = 「全部」：从 LIFETIME_FLOOR 扫到今天，成功后按「最早有数据的那天」裁剪窗口。
const PRESETS = ['today', 'yesterday', '7d', '30d', 'month', 'lastMonth', 'lifetime']
// 未指定 preset / 自定义区间时的默认窗口
const DEFAULT_PRESET = 'today'

// ---------------------------------------------------------------- A. 花费半边：配置

const DEFAULT_CONFIG = {
  enabled: true,
}

/** 解析配置：非法值一律忽略并回落默认。 */
export function parseConfig(raw) {
  const config = { ...DEFAULT_CONFIG }
  if (raw === null || typeof raw !== 'object') return config
  if (typeof raw.enabled === 'boolean') config.enabled = raw.enabled
  return config
}

/** 北京时间的峰谷时段（口径唯一来源是 lib/pricing.mjs）。 */
export function beijingPeakNow(ms = Date.now()) {
  const shifted = new Date(ms + BEIJING_OFFSET_MS)
  const hhmm = `${String(shifted.getUTCHours()).padStart(2, '0')}:${String(shifted.getUTCMinutes()).padStart(2, '0')}`
  return { peak: isPeak(ms), beijingTime: hhmm }
}

const NO_TOKEN_HINT =
  '未配置 DeepSeek 平台令牌（userToken）。请在侧边栏「DeepSeek 用量」面板中输入，' +
  '或在环境变量 / DSH 凭据中设置 DEEPSEEK_PLATFORM_TOKEN。'

// ---------------------------------------------------------------- 纯函数：时间与范围

/** 本地时区相对 UTC 的偏移秒数（北京 = 28800）。 */
export function localOffsetSec(date = new Date()) {
  return -date.getTimezoneOffset() * 60
}

const pad2 = (n) => String(n).padStart(2, '0')

/** epoch 秒 → 该偏移下的 YYYY-MM-DD。 */
export function dayKeyFromSec(sec, offsetSec) {
  const d = new Date((Number(sec) + offsetSec) * 1000)
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate())
}

/** epoch 秒 → 该偏移下的 YYYY-MM-DDTHH（小时桶用）。 */
export function hourKeyFromSec(sec, offsetSec) {
  const d = new Date((Number(sec) + offsetSec) * 1000)
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + 'T' + pad2(d.getUTCHours())
}

/** 偏移下的“今天” YYYY-MM-DD。 */
export function todayKey(date = new Date(), offsetSec = localOffsetSec(date)) {
  return dayKeyFromSec(Math.floor(date.getTime() / 1000), offsetSec)
}

/** 偏移下某天零点的 epoch 秒。 */
export function midnightSec(ymd, offsetSec) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''))
  if (!m) throw new Error('日期格式应为 YYYY-MM-DD：' + ymd)
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 1000 - offsetSec
}

function shiftYmd(ymd, days) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  const base = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + days * DAY_SEC * 1000
  const d = new Date(base)
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate())
}

/** lifetime 的起始日：合法 YYYY-MM-DD 且不早于 LIFETIME_FLOOR 才采用，否则退回地板。 */
function lifetimeStartOrFloor(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= LIFETIME_FLOOR
    ? value
    : LIFETIME_FLOOR
}

/**
 * 把 preset / start-end 解析成闭区间的本地日期窗口。
 * @returns {{start:string,end:string,label:string,days:number,preset:string,lifetime?:boolean}}
 */
export function resolveRange(opts = {}, now = new Date()) {
  const offsetSec = opts.offsetSec ?? localOffsetSec(now)
  const today = todayKey(now, offsetSec)
  let start
  let end
  let label

  // 不只校验格式：2026-00-01 / 2026-02-31 这类会被 Date.UTC 进位成别的日期，
  // 让 aggregate 的日循环产出一整段错乱日期、把日均费用算错几十倍。
  const okDate = (v) => {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
    const [year, month, day] = v.split('-').map(Number)
    const date = new Date(Date.UTC(year, month - 1, day))
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  }
  const custom = okDate(opts.start) && okDate(opts.end)
  // 默认窗口 = 今天；显式给了 preset 用它，给了完整自定义区间才用区间。
  const preset = PRESETS.includes(opts.preset) ? opts.preset : (custom ? null : DEFAULT_PRESET)
  if (preset === 'today') {
    start = today
    end = today
    label = '今天'
  } else if (preset === 'yesterday') {
    start = shiftYmd(today, -1)
    end = start
    label = '昨天'
  } else if (preset === '7d') {
    start = shiftYmd(today, -6)
    end = today
    label = '近 7 天'
  } else if (preset === '30d') {
    start = shiftYmd(today, -29)
    end = today
    label = '近 30 天'
  } else if (preset === 'month') {
    start = today.slice(0, 8) + '01'
    end = today
    label = '本月'
  } else if (preset === 'lastMonth') {
    const firstThisMonth = today.slice(0, 8) + '01'
    end = shiftYmd(firstThisMonth, -1)
    start = end.slice(0, 8) + '01'
    label = '上月'
  } else if (preset === 'lifetime') {
    // 「全部」：起点优先用上次扫到的最早数据日（opts.lifetimeStart，增量缓存），否则用地板。
    start = lifetimeStartOrFloor(opts.lifetimeStart)
    end = today
    label = '全部'
  } else {
    // 自定义区间（start/end 同时合法时才走这里）
    start = opts.start
    end = opts.end
    label = start + ' ~ ' + end
  }

  if (end < start) {
    const t = start
    start = end
    end = t
  }
  const days = Math.round((midnightSec(end, offsetSec) - midnightSec(start, offsetSec)) / DAY_SEC) + 1
  // lifetime 不受自定义区间上限钳制：起点由 LIFETIME_FLOOR / lifetimeStart 决定。
  if (preset !== 'lifetime' && days > MAX_RANGE_DAYS) {
    start = shiftYmd(end, -(MAX_RANGE_DAYS - 1))
  }
  return {
    start,
    end,
    label,
    days: preset === 'lifetime' ? days : Math.min(days, MAX_RANGE_DAYS),
    preset: preset || 'custom',
    ...(preset === 'lifetime' ? { lifetime: true } : {}),
  }
}

// ---------------------------------------------------------------- 纯函数：聚合

const emptyBucket = () => ({ req: 0, hit: 0, miss: 0, out: 0, cost: 0 })

function addInto(target, src) {
  target.req += src.req
  target.hit += src.hit
  target.miss += src.miss
  target.out += src.out
  target.cost += src.cost
  return target
}

const num = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''))
  return Number.isFinite(n) ? n : 0
}

export function tokenTotal(b) {
  return b.hit + b.miss + b.out
}

export function cacheHitRate(b) {
  const denom = b.hit + b.miss
  return denom > 0 ? b.hit / denom : 0
}

/** series.api_key → 稳定 id（tracking_id 优先，回退 sensitive_id / name；与 ensureKey 同口径）。 */
export function keyIdOf(apiKey) {
  return String(apiKey?.tracking_id || apiKey?.sensitive_id || apiKey?.name || 'unknown')
}

/** keys 入参归一：去重、去空；非数组 / 空数组 = 不过滤（返回空数组）。 */
export function normalizeKeyIds(value) {
  if (!Array.isArray(value)) return []
  const ids = []
  for (const item of value) {
    const id = typeof item === 'string' ? item.trim() : ''
    if (id && !ids.includes(id)) ids.push(id)
  }
  return ids
}

/**
 * 从一段原始响应里收集 key 元信息（**过滤前**调用，用于客户端多选框）。
 * amount 在 `biz_data.series`，cost 在 `biz_data.data[].series`，这里两种形态都走一遍；
 * 同一 id 只记一次，先到的 amount 元信息更全（cost 里可能只有 tracking_id）。
 */
function collectKeyMeta(json, into) {
  const biz = json?.data?.biz_data
  if (!biz) return
  const groups = Array.isArray(biz.data) ? biz.data : []
  const lists = [Array.isArray(biz.series) ? biz.series : []]
  for (const group of groups) {
    if (Array.isArray(group?.series)) lists.push(group.series)
  }
  for (const list of lists) {
    for (const item of list) {
      const id = keyIdOf(item?.api_key)
      const apiKey = item?.api_key || {}
      const meta = {
        name: String(apiKey.name || apiKey.sensitive_id || '未命名'),
        masked: String(apiKey.sensitive_id || ''),
        valid: apiKey.valid !== false,
      }
      const entry = into.get(id)
      if (!entry) {
        into.set(id, { id, ...meta })
      } else if (entry.name === '未命名' && meta.name !== '未命名') {
        // cost 响应里可能只有 tracking_id，后续从 amount 拿到名字时补上
        entry.name = meta.name
        if (!entry.masked) entry.masked = meta.masked
        if (meta.valid === false) entry.valid = false
      }
    }
  }
}

/**
 * 按 keyIds 过滤一段原始 amount/cost 响应里的 series（在合并 / aggregate **之前**）。
 * 这样 totals / keys / models / daily / timeline（含小时桶）/ 异常检测 / lifetime 的
 * 最早数据日裁剪都自动只含选中的 key。keyIds 为空时原样返回（不过滤、不拷贝）。
 * @returns {{amountJson: object, costJson: object}}
 */
export function filterUsageJson(amountJson, costJson, keyIds) {
  if (!Array.isArray(keyIds) || keyIds.length === 0) return { amountJson, costJson }
  const wanted = new Set(keyIds)
  const keep = (series) => series.filter((item) => wanted.has(keyIdOf(item?.api_key)))

  let amount = amountJson
  const amountBiz = amountJson?.data?.biz_data
  if (amountBiz && Array.isArray(amountBiz.series)) {
    amount = { ...amountJson, data: { ...amountJson.data, biz_data: { ...amountBiz, series: keep(amountBiz.series) } } }
  }

  let cost = costJson
  const costBiz = costJson?.data?.biz_data
  if (costBiz && Array.isArray(costBiz.data)) {
    cost = {
      ...costJson,
      data: {
        ...costJson.data,
        biz_data: {
          ...costBiz,
          data: costBiz.data.map((group) => (Array.isArray(group?.series) ? { ...group, series: keep(group.series) } : group)),
        },
      },
    }
  }
  return { amountJson: amount, costJson: cost }
}

function ensureKey(map, apiKey) {
  const id = keyIdOf(apiKey)
  let entry = map.get(id)
  if (!entry) {
    entry = {
      id,
      name: String(apiKey?.name || apiKey?.sensitive_id || '未命名'),
      masked: String(apiKey?.sensitive_id || ''),
      valid: apiKey?.valid !== false,
      totals: emptyBucket(),
      models: new Map(),
      daily: new Map(),
    }
    map.set(id, entry)
  }
  return entry
}

/**
 * 把 amount/cost 两个响应体聚合成面板 payload。
 * @param amountJson by_api_key/amount 的完整响应
 * @param costJson   by_api_key/cost 的完整响应
 */
export function aggregate(amountJson, costJson, { offsetSec, start, end }) {
  const amountBiz = amountJson?.data?.biz_data ?? null
  if (!amountBiz || !Array.isArray(amountBiz.series)) {
    throw new Error('用量接口结构异常（amount）：' + JSON.stringify(amountJson).slice(0, 200))
  }
  const keys = new Map()
  const days = new Map()
  const models = new Map()
  // 平台按范围自动决定桶粒度：单天 = 3600（24 个小时桶），多天 = 86400
  const bucketSec = Number(amountBiz.bucket) || DAY_SEC
  const buckets = new Map()

  const touchDay = (ymd) => {
    let d = days.get(ymd)
    if (!d) {
      d = { date: ymd, ...emptyBucket() }
      days.set(ymd, d)
    }
    return d
  }

  const touchBucket = (time) => {
    let b = buckets.get(time)
    if (!b) {
      b = { time: Number(time), ...emptyBucket() }
      buckets.set(time, b)
    }
    return b
  }

  const inRange = (ymd) => ymd >= start && ymd <= end

  for (const series of amountBiz.series) {
    const entry = ensureKey(keys, series.api_key)
    const model = String(series.model || '未知模型')
    for (const bucket of Array.isArray(series.buckets) ? series.buckets : []) {
      const ymd = dayKeyFromSec(bucket.time, offsetSec)
      if (!inRange(ymd)) continue
      const usage = bucket.usage || {}
      const part = {
        req: num(usage.REQUEST),
        hit: num(usage.PROMPT_CACHE_HIT_TOKEN),
        miss: num(usage.PROMPT_CACHE_MISS_TOKEN),
        out: num(usage.RESPONSE_TOKEN),
        cost: 0,
      }
      addInto(entry.totals, part)
      addInto(touchDay(ymd), part)
      addInto(touchBucket(bucket.time), part)

      let kd = entry.daily.get(ymd)
      if (!kd) {
        kd = { date: ymd, ...emptyBucket() }
        entry.daily.set(ymd, kd)
      }
      addInto(kd, part)

      let md = entry.models.get(model)
      if (!md) {
        md = { model, ...emptyBucket() }
        entry.models.set(model, md)
      }
      addInto(md, part)

      let gm = models.get(model)
      if (!gm) {
        gm = { model, ...emptyBucket(), keys: 0, byKey: new Map(), daily: new Map() }
        models.set(model, gm)
      }
      addInto(gm, part)

      let gk = gm.byKey.get(entry.id)
      if (!gk) {
        gk = { id: entry.id, name: entry.name, masked: entry.masked, ...emptyBucket() }
        gm.byKey.set(entry.id, gk)
      }
      addInto(gk, part)

      let gd = gm.daily.get(ymd)
      if (!gd) {
        gd = { date: ymd, ...emptyBucket() }
        gm.daily.set(ymd, gd)
      }
      addInto(gd, part)
    }
  }

  // 费用：按 key × 模型 × 天 叠加（currency 取第一条）
  let currency = ''
  const costData = costJson?.data?.biz_data?.data
  const costGroups = Array.isArray(costData) ? costData : []
  for (const group of costGroups) {
    if (!currency && group?.currency) currency = String(group.currency)
    for (const series of Array.isArray(group?.series) ? group.series : []) {
      const entry = ensureKey(keys, series.api_key)
      const model = String(series.model || '未知模型')
      for (const bucket of Array.isArray(series.buckets) ? series.buckets : []) {
        const value = num(bucket.cost)
        if (value === 0) continue
        const ymd = dayKeyFromSec(bucket.time, offsetSec)
        if (!inRange(ymd)) continue
        entry.totals.cost += value
        touchDay(ymd).cost += value
        touchBucket(bucket.time).cost += value
        const kd = entry.daily.get(ymd)
        if (kd) kd.cost += value
        else entry.daily.set(ymd, { date: ymd, ...emptyBucket(), cost: value })
        let md = entry.models.get(model)
        if (!md) {
          md = { model, ...emptyBucket() }
          entry.models.set(model, md)
        }
        md.cost += value
        let gm = models.get(model)
        if (!gm) {
          gm = { model, ...emptyBucket(), keys: 0, byKey: new Map(), daily: new Map() }
          models.set(model, gm)
        }
        gm.cost += value
        let gk = gm.byKey.get(entry.id)
        if (!gk) {
          gk = { id: entry.id, name: entry.name, masked: entry.masked, ...emptyBucket() }
          gm.byKey.set(entry.id, gk)
        }
        gk.cost += value
        let gd = gm.daily.get(ymd)
        if (!gd) {
          gd = { date: ymd, ...emptyBucket() }
          gm.daily.set(ymd, gd)
        }
        gd.cost += value
      }
    }
  }

  // 窗口内每一天（补上没有用量的日子，方便画图）
  const dayList = []
  for (let ymd = start; ymd <= end; ymd = shiftYmd(ymd, 1)) {
    const d = days.get(ymd) || { date: ymd, ...emptyBucket() }
    dayList.push({ ...d, tokens: tokenTotal(d), cacheHitRate: cacheHitRate(d) })
  }
  const emptyDay = (date) => ({ date, ...emptyBucket(), tokens: 0, cacheHitRate: 0 })
  const rangeDays = dayList.length

  // 桶时间线：单天 = 24 个小时桶，多天 = 日桶；补齐没有用量的桶方便画图
  const startSec = midnightSec(start, offsetSec)
  const endSec = midnightSec(end, offsetSec) + DAY_SEC
  const hourly = bucketSec < DAY_SEC
  const timeline = []
  const bucketCount = Math.max(1, Math.round((endSec - startSec) / bucketSec))
  for (let i = 0; i < bucketCount; i++) {
    const time = startSec + i * bucketSec
    const b = buckets.get(time) || { time, ...emptyBucket() }
    timeline.push({
      time,
      key: hourly ? hourKeyFromSec(time, offsetSec) : dayKeyFromSec(time, offsetSec),
      label: hourly
        ? pad2(new Date((time + offsetSec) * 1000).getUTCHours()) + ':00'
        : dayKeyFromSec(time, offsetSec).slice(5),
      ...b,
      tokens: tokenTotal(b),
      cacheHitRate: cacheHitRate(b),
    })
  }

  const grand = emptyBucket()
  const keyRows = []
  for (const entry of keys.values()) {
    addInto(grand, entry.totals)
    if (tokenTotal(entry.totals) === 0 && entry.totals.cost === 0 && entry.totals.req === 0) continue
    const tokens = tokenTotal(entry.totals)
    const keyDaily = dayList.map((d) => {
      const v = entry.daily.get(d.date)
      return v ? { ...v, tokens: tokenTotal(v), cacheHitRate: cacheHitRate(v) } : emptyDay(d.date)
    })
    keyRows.push({
      id: entry.id,
      name: entry.name,
      masked: entry.masked,
      valid: entry.valid,
      ...entry.totals,
      tokens,
      cacheHitRate: cacheHitRate(entry.totals),
      avgCostPerReq: entry.totals.req > 0 ? entry.totals.cost / entry.totals.req : 0,
      costPerMTok: tokens > 0 ? entry.totals.cost / (tokens / 1e6) : 0,
      avgDailyCost: entry.totals.cost / rangeDays,
      activeDays: keyDaily.filter((d) => d.tokens > 0 || d.cost > 0).length,
      paidDays: keyDaily.filter((d) => d.cost > 0).length,
      models: Array.from(entry.models.values())
        .map((m) => ({ ...m, tokens: tokenTotal(m), cacheHitRate: cacheHitRate(m) }))
        .sort((a, b) => b.cost - a.cost || b.tokens - a.tokens),
      daily: keyDaily,
      lastActive:
        Array.from(entry.daily.entries())
          .filter(([, v]) => tokenTotal(v) > 0 || v.cost > 0 || v.req > 0)
          .map(([date]) => date)
          .sort()
          .pop() || null,
    })
  }
  keyRows.sort((a, b) => b.cost - a.cost || b.tokens - a.tokens)
  keyRows.forEach((row, i) => {
    row.rank = i + 1
  })

  // 异常检测：某 key 某天费用 > 该 key 窗口内日费用中位数的 2 倍，且绝对增量 > 1 元
  const anomalies = []
  for (const row of keyRows) {
    const costs = row.daily.map((d) => d.cost).filter((c) => c > 0)
    if (costs.length < 3) continue
    const sorted = [...costs].sort((a, b) => a - b)
    const median = sorted[Math.floor(sorted.length / 2)]
    if (median <= 0) continue
    for (const d of row.daily) {
      if (d.cost > median * 2 && d.cost - median > 1) {
        anomalies.push({
          name: row.name,
          masked: row.masked,
          date: d.date,
          cost: d.cost,
          median,
          ratio: d.cost / median,
          tokens: d.tokens,
        })
      }
    }
  }
  anomalies.sort((a, b) => b.ratio - a.ratio)

  const sortedModels = Array.from(models.values())
    .map((m) => ({
      model: m.model,
      req: m.req,
      hit: m.hit,
      miss: m.miss,
      out: m.out,
      cost: m.cost,
      tokens: tokenTotal(m),
      cacheHitRate: cacheHitRate(m),
      costPerMTok: tokenTotal(m) > 0 ? m.cost / (tokenTotal(m) / 1e6) : 0,
      keyCount: m.byKey.size,
      keys: Array.from(m.byKey.values())
        .map((k) => ({ ...k, tokens: tokenTotal(k), cacheHitRate: cacheHitRate(k) }))
        .filter((k) => k.tokens > 0 || k.cost > 0)
        .sort((a, b) => b.cost - a.cost || b.tokens - a.tokens),
      daily: dayList.map((d) => {
        const v = m.daily.get(d.date)
        return v ? { ...v, tokens: tokenTotal(v), cacheHitRate: cacheHitRate(v) } : emptyDay(d.date)
      }),
    }))
    .filter((m) => m.tokens > 0 || m.cost > 0)
    .sort((a, b) => b.cost - a.cost || b.tokens - a.tokens)

  const grandTokens = tokenTotal(grand)
  return {
    range: { start, end, days: rangeDays },
    bucketSec,
    currency: currency || 'CNY',
    totals: {
      ...grand,
      tokens: grandTokens,
      cacheHitRate: cacheHitRate(grand),
      keyCount: keyRows.length,
      modelCount: sortedModels.length,
      avgDailyCost: grand.cost / rangeDays,
      costPerMTok: grandTokens > 0 ? grand.cost / (grandTokens / 1e6) : 0,
    },
    keys: keyRows,
    daily: dayList,
    timeline,
    models: sortedModels,
    anomalies: anomalies.slice(0, 8),
  }
}

// ---------------------------------------------------------------- 取数

// 平台单次用量查询的窗口上限：实测 31 天可以，61 天返回 INVALID_PARAM。
// 超过 31 天的窗口按段拉取再合并（每段仍 >1 天，保证平台给的是日桶而不是小时桶）。
const MAX_REQUEST_DAYS = 31
// 分段并发度：全量窗口有几十段（2023-01-01 起约 46 段 / 92 个请求），并发 4 实测约 2.5s，
// 也远低于平台限流阈值。手写 Promise 池，不引入依赖。
const MAX_CONCURRENT_CHUNKS = 4

/**
 * 把 [start,end] 切成不超过 maxDays 的连续小窗口。每段 >=2 天（单天窗口保留小时粒度）。
 * @param {string} start - YYYY-MM-DD
 * @param {string} end - YYYY-MM-DD
 * @param {number} [maxDays]
 * @returns {Array<{start: string, end: string, days: number}>}
 */
export function chunkDateRange(start, end, maxDays = MAX_REQUEST_DAYS) {
  const days = Math.round((midnightSec(end, 0) - midnightSec(start, 0)) / DAY_SEC) + 1
  if (!isFinite(days) || days <= 0) return []
  if (days <= maxDays) return [{ start, end, days }]
  const count = Math.ceil(days / maxDays)
  const size = Math.ceil(days / count)
  const chunks = []
  let cursor = start
  let remaining = days
  while (remaining > 0) {
    const take = Math.min(size, remaining)
    const chunkEnd = shiftYmd(cursor, take - 1)
    chunks.push({ start: cursor, end: chunkEnd, days: take })
    cursor = shiftYmd(chunkEnd, 1)
    remaining -= take
  }
  return chunks
}

/** 多段 amount 响应合并：series 直接拼接，bucket/其它元信息取第一段。 */
export function mergeAmountJson(list) {
  const first = list[0]?.data?.biz_data ?? {}
  const series = []
  for (const json of list) for (const item of json?.data?.biz_data?.series ?? []) series.push(item)
  return { data: { biz_data: { ...first, series } } }
}

/** 多段 cost 响应合并：`data` 分组直接拼接（aggregate 的 currency 取第一条）。 */
export function mergeCostJson(list) {
  const data = []
  for (const json of list) for (const group of json?.data?.biz_data?.data ?? []) data.push(group)
  return { data: { biz_data: { data } } }
}

function apiError(json, httpStatus, label) {
  const bizCode = json?.data?.biz_code
  const bizMsg = json?.data?.biz_msg || json?.msg || ''
  if (httpStatus === 401 || bizCode === 40003 || bizCode === 40002) {
    return new Error('平台令牌无效或已过期（' + label + '）：' + (bizMsg || 'HTTP ' + httpStatus) + '。请重新获取 userToken。')
  }
  return new Error('用量接口失败（' + label + '）：' + (bizMsg || 'HTTP ' + httpStatus))
}

async function fetchUsageJson(path, token, query) {
  const url = PLATFORM + '/api/v0/usage/' + path + '?' + query
  const resp = await fetch(url, {
    headers: { ...PLATFORM_HEADERS, Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(30_000),
  })
  const text = await resp.text()
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    throw new Error('用量接口返回不是 JSON（' + path + '）：' + text.slice(0, 160))
  }
  if (!resp.ok) throw apiError(json, resp.status, path)
  const bizCode = json?.data?.biz_code
  if (bizCode !== 0 && bizCode !== undefined) throw apiError(json, resp.status, path)
  return json
}

/**
 * 手写并发池：并发执行 tasks（每个是返回 Promise 的函数），最多 limit 个同时进行。
 * 任一段失败即抛错；其余已发出的请求都是只读查询，自然结束、不额外取消。
 */
async function runPool(tasks, limit) {
  const count = Math.max(1, Math.min(limit, tasks.length))
  let cursor = 0
  const workers = []
  for (let i = 0; i < count; i++) {
    workers.push(
      (async () => {
        while (cursor < tasks.length) {
          const task = tasks[cursor++]
          await task()
        }
      })(),
    )
  }
  await Promise.all(workers)
}

/**
 * 拉一个窗口并聚合。
 * @param keyIds - 可选 key id 列表：非空时只保留这些 key 的 series（过滤在合并/aggregate 之前）。
 * @returns {{data: object, availableKeys: Array<{id: string, name: string, masked: string, valid: boolean}>, stats: {chunks: number, requests: number, elapsedMs: number}}}
 */
async function fetchWindow(token, offsetSec, start, end, keyIds = []) {
  const chunks = chunkDateRange(start, end)
  // 按分段下标回填，合并顺序与分段顺序一致（aggregate 按日期遍历，顺序只影响可读性）
  const amountList = new Array(chunks.length)
  const costList = new Array(chunks.length)
  // 全账号 key 元信息（过滤前收集，客户端用它渲染多选框；同一 id 只记一次）
  const availableMap = new Map()
  const startedAt = Date.now()
  await runPool(
    chunks.map((chunk, index) => async () => {
      const query =
        'start=' + midnightSec(chunk.start, offsetSec) +
        '&end=' + (midnightSec(chunk.end, offsetSec) + DAY_SEC) +
        '&tz=' + offsetSec
      const [amountJson, costJson] = await Promise.all([
        fetchUsageJson('by_api_key/amount', token, query),
        fetchUsageJson('by_api_key/cost', token, query),
      ])
      collectKeyMeta(amountJson, availableMap)
      collectKeyMeta(costJson, availableMap)
      const filtered = filterUsageJson(amountJson, costJson, keyIds)
      amountList[index] = filtered.amountJson
      costList[index] = filtered.costJson
    }),
    MAX_CONCURRENT_CHUNKS,
  )
  const elapsedMs = Date.now() - startedAt
  // 单段直接用原始响应（保留平台给的桶粒度）；多段合并 series 后用完整区间聚合。
  const amountJson = chunks.length === 1 ? amountList[0] : mergeAmountJson(amountList)
  const costJson = chunks.length === 1 ? costList[0] : mergeCostJson(costList)
  const data = aggregate(amountJson, costJson, { offsetSec, start, end })
  const availableKeys = Array.from(availableMap.values()).sort((a, b) =>
    String(a.name).localeCompare(String(b.name), 'zh-CN'),
  )
  return { data, availableKeys, stats: { chunks: chunks.length, requests: chunks.length * 2, elapsedMs } }
}

// ---------------------------------------------------------------- key 目录（全账号）

// 下拉里的 Key 候选不该随窗口缩水：只选「今天」时，昨天用过、今天没用的 key 也得能看到
// 并勾选。用量接口没有「列出所有 key」的端点，只能从 series 里收集，所以扫一遍全生命周期
// （只打 amount，省一半请求），进程内缓存，避免每次开下拉都重扫。
const KEY_CATALOG_TTL_MS = 10 * 60 * 1000
let keyCatalogCache = { at: 0, payload: null, gen: 0 }
let keyCatalogInFlight = null
let tokenGeneration = 0

function invalidateTokenCaches() {
  tokenGeneration += 1
  keyCatalogCache = { at: 0, payload: null, gen: tokenGeneration }
  keyCatalogInFlight = null
  lifetimeStartHint = null
}

/**
 * 扫 [LIFETIME_FLOOR, end] 收集全账号 key 元信息（name / masked / valid）。
 * 只统计「出现过」的 key：平台接口没有独立 key 列表，停用超过数据期的 key 拿不到。
 * @returns {{keys: Array<{id:string,name:string,masked:string,valid:boolean}>, stats: {chunks:number, requests:number, elapsedMs:number}}}
 */
export async function listAccountKeys(token, opts = {}) {
  if (!token) throw new Error(NO_TOKEN_HINT)
  const now = opts.now ? new Date(opts.now) : new Date()
  const offsetSec = opts.offsetSec ?? localOffsetSec(now)
  const end = typeof opts.end === 'string' && opts.end.trim() ? opts.end.trim() : todayKey(now, offsetSec)
  const chunks = chunkDateRange(LIFETIME_FLOOR, end)
  const map = new Map()
  const startedAt = Date.now()
  await runPool(
    chunks.map((chunk) => async () => {
      const query =
        'start=' + midnightSec(chunk.start, offsetSec) +
        '&end=' + (midnightSec(chunk.end, offsetSec) + DAY_SEC) +
        '&tz=' + offsetSec
      const amountJson = await fetchUsageJson('by_api_key/amount', token, query)
      collectKeyMeta(amountJson, map)
    }),
    MAX_CONCURRENT_CHUNKS,
  )
  const keys = Array.from(map.values()).sort((a, b) =>
    String(a.name).localeCompare(String(b.name), 'zh-CN'),
  )
  return { keys, stats: { chunks: chunks.length, requests: chunks.length, elapsedMs: Date.now() - startedAt } }
}

/** 读 key 目录：命中 10 分钟缓存直接回；否则（并发只跑一次）重扫并写回缓存。 */
async function readKeyCatalog(token) {
  const gen = tokenGeneration
  if (keyCatalogCache.payload && keyCatalogCache.gen === gen && Date.now() - keyCatalogCache.at < KEY_CATALOG_TTL_MS) {
    return { ...keyCatalogCache.payload, cached: true }
  }
  if (!keyCatalogInFlight || keyCatalogInFlight.gen !== gen) {
    const promise = listAccountKeys(token, { offsetSec: localOffsetSec() })
      .then((result) => {
        if (tokenGeneration === gen) {
          keyCatalogCache = { at: Date.now(), payload: result, gen }
        }
        return result
      })
      .finally(() => {
        if (keyCatalogInFlight?.promise === promise) keyCatalogInFlight = null
      })
    keyCatalogInFlight = { gen, promise }
  }
  return { ...(await keyCatalogInFlight.promise), cached: false }
}

// lifetime 的增量起点：上一次 lifetime 扫出「最早有数据的那天」后记在这里。
// 只在进程内存里（不写文件、不持久化）：下次 lifetime 从这里起拉，省掉前面几年空窗口的
// 请求与流量。数据只会往后长，从 hint 起拉不会漏掉更早的数据（历史数据不会变早）。
let lifetimeStartHint = null

/** 聚合结果里最早有数据（tokens / cost / req 任一 > 0）的日期；整段无数据返回 null。 */
export function earliestDataDate(data) {
  for (const day of data?.daily ?? []) {
    if (day.tokens > 0 || day.cost > 0 || day.req > 0) return day.date
  }
  return null
}

/**
 * lifetime 专用：把已经聚合的整段结果裁到 [actualStart, end]，并重算与天数有关的均值。
 * aggregate 已经按整段窗口补齐了空白天，所以这里只需按日期过滤 + 换分母。
 * @param data - aggregate 的返回值（原地修改）
 * @param range - resolveRange 的返回值（原地修改）
 * @param actualStart - 最早有数据的日期 YYYY-MM-DD
 * @returns 裁剪后的天数（含头含尾）
 */
export function trimReportToStart(data, range, actualStart) {
  const days = Math.round((midnightSec(range.end, 0) - midnightSec(actualStart, 0)) / DAY_SEC) + 1
  range.start = actualStart
  range.days = days
  data.range.start = actualStart
  data.range.days = days
  data.daily = data.daily.filter((day) => day.date >= actualStart)
  // 日桶的 key 是 YYYY-MM-DD、小时桶的 key 是 YYYY-MM-DDTHH，前缀比较都成立。
  data.timeline = data.timeline.filter((bucket) => bucket.key >= actualStart)
  for (const key of data.keys) {
    key.daily = key.daily.filter((day) => day.date >= actualStart)
    key.activeDays = key.daily.filter((day) => day.tokens > 0 || day.cost > 0).length
    key.paidDays = key.daily.filter((day) => day.cost > 0).length
    key.avgDailyCost = key.cost / days
  }
  for (const model of data.models) {
    model.daily = model.daily.filter((day) => day.date >= actualStart)
  }
  data.totals.avgDailyCost = data.totals.cost / days
  return days
}

/**
 * 拉取并聚合一段区间的用量。opts: { token, preset|start|end, keys, lifetimeStart, now, offsetSec, compare }
 * · keys: string[] 可选 key id 列表（空/缺失 = 不过滤），过滤在聚合之前完成；
 * · compare !== false 时，额外拉取紧邻的上一个等长窗口，做环比（lifetime 强制不拉）；
 * · preset === 'lifetime'：从 LIFETIME_FLOOR（或上次扫到的最早数据日）扫到今天，
 *   成功后按最早有数据的那天裁剪窗口，并在 data.lifetime 里给出扫描统计。
 */
export async function buildReport(opts = {}) {
  if (!opts.token) throw new Error(NO_TOKEN_HINT)
  const now = opts.now ? new Date(opts.now) : new Date()
  const offsetSec = opts.offsetSec ?? localOffsetSec(now)
  const wantsLifetime = opts.preset === 'lifetime'
  // key 过滤：空数组 / 缺失 = 不过滤（面板选「全部 key」）。
  const keyIds = normalizeKeyIds(opts.keys)
  // lifetime 的起点：显式 lifetimeStart 优先；否则用上次扫到的最早数据日（增量缓存）。
  const explicitStart = typeof opts.lifetimeStart === 'string' && opts.lifetimeStart.trim() ? opts.lifetimeStart : null
  const cachedStart = wantsLifetime && explicitStart === null && lifetimeStartHint !== null
  const range = resolveRange(
    { ...opts, offsetSec, lifetimeStart: explicitStart ?? (cachedStart ? lifetimeStartHint : undefined) },
    now,
  )
  const fetched = await fetchWindow(opts.token, offsetSec, range.start, range.end, keyIds)
  const data = fetched.data

  // 环比：紧邻的等长上一窗口（长窗口同样分段拉取，所以不再限制长度）。
  // lifetime 是「全部」，没有可比的上一窗口，强制跳过（否则要再全量扫一遍，没有意义）。
  if (opts.compare !== false && range.preset !== 'lifetime') {
    try {
      const prevEnd = shiftYmd(range.start, -1)
      const prevStart = shiftYmd(prevEnd, -(range.days - 1))
      const prev = (await fetchWindow(opts.token, offsetSec, prevStart, prevEnd, keyIds)).data
      const prevByKey = new Map(prev.keys.map((k) => [k.id, k]))
      for (const row of data.keys) {
        const p = prevByKey.get(row.id)
        row.prevCost = p ? p.cost : 0
        row.prevTokens = p ? p.tokens : 0
        row.costDelta = p && p.cost > 0 ? (row.cost - p.cost) / p.cost : null
      }
      const t = data.totals
      const pt = prev.totals
      data.comparison = {
        range: prev.range,
        totals: pt,
        costDelta: pt.cost > 0 ? (t.cost - pt.cost) / pt.cost : null,
        tokenDelta: pt.tokens > 0 ? (t.tokens - pt.tokens) / pt.tokens : null,
        reqDelta: pt.req > 0 ? (t.req - pt.req) / pt.req : null,
      }
    } catch (e) {
      data.comparison = { error: String(e && e.message ? e.message : e) }
    }
  }

  // 全账号 key 元信息与本次筛选状态：
  // · availableKeys 从过滤前的原始 series 提取（只含本窗口内有数据的 key），给客户端渲染多选框；
  // · filter.keyIds 只回显实际存在的 id（不存在的忽略），matched/total 供客户端显示「已选 N/M」；
  //   无过滤时 matched = total（全部 key 都生效）。
  const availableKeys = fetched.availableKeys
  const effectiveKeyIds = keyIds.length === 0
    ? []
    : keyIds.filter((id) => availableKeys.some((key) => key.id === id))
  data.availableKeys = availableKeys
  data.filter = {
    keyIds: effectiveKeyIds,
    matched: keyIds.length === 0 ? availableKeys.length : effectiveKeyIds.length,
    total: availableKeys.length,
  }

  if (range.preset === 'lifetime') {
    // 用「最早有数据的那天」裁掉 2023 年以来前面的空窗口；这同时是下次的增量起点。
    const actualStart = earliestDataDate(data)
    if (actualStart !== null) {
      // 防漏：只有「无 key 过滤」的全量扫描才能推进全账号增量起点。过滤后的最早数据日
      // 可能更晚，写进 hint 会让下次全量扫描从一个偏晚的日期起拉、漏掉更早的数据。
      if (keyIds.length === 0) lifetimeStartHint = actualStart
      trimReportToStart(data, range, actualStart)
    } else {
      // 整段没有数据：起点保持 LIFETIME_FLOOR，daily/timeline 清空（免得与 range 口径打架）。
      range.start = LIFETIME_FLOOR
      range.days = Math.round((midnightSec(range.end, 0) - midnightSec(LIFETIME_FLOOR, 0)) / DAY_SEC) + 1
      data.range.start = range.start
      data.range.days = range.days
      data.daily = []
      data.timeline = []
    }
    range.lifetime = true
    data.range.lifetime = true
    data.lifetime = {
      floor: LIFETIME_FLOOR,
      start: range.start,
      chunks: fetched.stats.chunks,
      requests: fetched.stats.requests,
      elapsedMs: fetched.stats.elapsedMs,
      cachedStart,
    }
  }

  return { range, data }
}

// ---------------------------------------------------------------- 令牌解析

function dshHome() {
  return resolveDshHome()
}

function savedTokenFile() {
  return join(dshHome(), TOKEN_FILE)
}

/** 合并前的令牌文件路径（只读回落用）。 */
function legacyTokenFile() {
  return join(dshHome(), LEGACY_TOKEN_FILE)
}

/**
 * 合并前令牌文件叫 dsh-deepseek-keyusage-token：若只存在旧文件就重命名成新名，
 * 内容和权限原样保留（不复制、不改写），用户不必重新粘贴令牌。
 * @returns 是否发生了迁移。
 */
function migrateLegacyTokenFile(log, warn) {
  try {
    if (!existsSync(legacyTokenFile()) || existsSync(savedTokenFile())) return false
    renameSync(legacyTokenFile(), savedTokenFile())
    log(`已把旧令牌文件 ${LEGACY_TOKEN_FILE} 迁移为 ${TOKEN_FILE}`)
    return true
  } catch (error) {
    warn(`迁移旧令牌文件失败（本次仍按旧文件读取）：${error?.message ?? error}`)
    return false
  }
}

// ---------------------------------------------------------------- C. 账户余额（公开 API）

/**
 * 余额接口返回体 → 面板用的精简结构。
 * 金额保持字符串（平台给的是 "110.00" 这类定点字符串，转 float 再转回来会丢精度/位数）。
 * `is_available` 是可选字段：缺失时返回 null（未知），不要把「没给」误判成「不可用」。
 * @param raw - `GET /user/balance` 的 JSON。
 * @returns {{isAvailable: boolean|null, balances: Array<{currency: string, total: string, granted: string, toppedUp: string}>}}
 */
export function normalizeBalanceJson(raw) {
  const infos = raw && Array.isArray(raw.balance_infos) ? raw.balance_infos : []
  return {
    isAvailable: typeof raw?.is_available === 'boolean' ? raw.is_available : null,
    balances: infos.map((info) => ({
      currency: String(info?.currency ?? ''),
      total: String(info?.total_balance ?? ''),
      granted: String(info?.granted_balance ?? ''),
      toppedUp: String(info?.topped_up_balance ?? ''),
    })),
  }
}

/**
 * 余额 API Key：DSH 凭据优先（与 llm-deepseek 的 apiKeyEnv 同一引用名），再退回启动环境。
 * 与用量接口的令牌完全不同——这里必须是 sk- 开头的官方 API Key。
 * @param ctx - 插件上下文（需要 inject 里的 credentials）。
 * @returns {Promise<{key: string, source: string} | null>}
 */
async function resolveBalanceKey(ctx) {
  try {
    const hit = await ctx.credentials.resolve(BALANCE_KEY_ENV)
    if (hit && hit.value && String(hit.value).trim()) return { key: String(hit.value).trim(), source: 'DSH 凭据' }
  } catch (error) {
    // 凭据不存在属正常情况（下面还有环境变量兜底）
  }
  const env = process.env[BALANCE_KEY_ENV]
  if (env && env.trim()) return { key: env.trim(), source: '环境变量 ' + BALANCE_KEY_ENV }
  return null
}

/**
 * 拉取账户余额。失败一律抛 Error，由路由层转成 `{ok:false,error}`。
 * @param key - sk- API Key。
 * @returns {Promise<ReturnType<typeof normalizeBalanceJson>>}
 */
async function fetchBalance(key) {
  const response = await fetch(BALANCE_URL, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
      'User-Agent': PLATFORM_HEADERS['User-Agent'],
    },
    signal: AbortSignal.timeout(15000),
  })
  const text = await response.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch (error) {
    json = null
  }
  if (!response.ok) {
    const detail = json && json.error && typeof json.error.message === 'string' ? '：' + json.error.message : ''
    throw new Error(`余额接口返回 HTTP ${response.status}${detail}`)
  }
  if (json === null || typeof json !== 'object') throw new Error('余额接口返回的不是 JSON')
  return normalizeBalanceJson(json)
}

// ---------------------------------------------------------------- 插件

const mask = (v) => {
  const s = String(v || '')
  if (s.length <= 12) return s ? '***' : ''
  return s.slice(0, 7) + '***' + s.slice(-4)
}

export function apply(ctx, rawConfig) {
  const config = parseConfig(rawConfig)
  const log = (message) => ctx.logger?.info?.(`[${name}] ${message}`)
  const warn = (message) => ctx.logger?.warn?.(`[${name}] ${message}`)

  if (!config.enabled) {
    return
  }

  let manualToken = null
  let manualTokenSaved = false

  try {
    migrateLegacyTokenFile(log, warn)
    const tokenPath = existsSync(savedTokenFile()) ? savedTokenFile() : existsSync(legacyTokenFile()) ? legacyTokenFile() : null
    if (tokenPath !== null) {
      const saved = readFileSync(tokenPath, 'utf8').trim()
      if (saved) {
        manualToken = saved
        manualTokenSaved = true
      }
    }
  } catch (e) {
    warn(`读取本地令牌失败：${e?.message || e}`)
  }

  const msg = (e) => (e && e.message ? e.message : String(e))

  /** 令牌优先级：手动保存 > 环境变量 > DSH 凭据。 */
  async function resolveToken() {
    if (manualToken) return { token: manualToken, source: manualTokenSaved ? '本地已保存' : '当前会话' }
    const env = process.env.DEEPSEEK_PLATFORM_TOKEN
    if (env && env.trim()) return { token: env.trim(), source: '环境变量' }
    try {
      const hit = await ctx.credentials.resolve('DEEPSEEK_PLATFORM_TOKEN')
      if (hit && hit.value) return { token: String(hit.value).trim(), source: 'DSH 凭据' }
    } catch {
      /* 凭据不存在属正常情况 */
    }
    return null
  }

  async function statusPayload() {
    const found = await resolveToken()
    return {
      ok: true,
      hasToken: !!found,
      source: found ? found.source : null,
      canClear: manualTokenSaved,
      tokenHint: found ? mask(found.token) : null,
      localTime: new Date().toString(),
      offsetSec: localOffsetSec(),
    }
  }

  // 模型工具：让 agent 也能直接查用量
  try {
    const disposeTool = ctx.tools.register({
      name: 'deepseek_key_usage',
      description:
        '查询 DeepSeek 账号下每个 API Key 的用量（token 与费用，按 key/模型/日拆分）。数据来自 platform.deepseek.com 用量接口，需先在面板或环境变量/凭据中配置 DEEPSEEK_PLATFORM_TOKEN。时间段支持 preset（today / yesterday / 7d / 30d / month / lastMonth / lifetime）或自定义 start+end；可选 keys（tracking_id 列表）过滤；若配置了 DEEPSEEK_API_KEY 将附带账户余额 balance。',
      parameters: {
        type: 'object',
        properties: {
          preset: {
            type: 'string',
            enum: PRESETS,
            description: 'today / yesterday / 7d / 30d / month / lastMonth / lifetime（全部，自 2023-01-01 起），默认 today（今天）',
          },
          start: { type: 'string', description: '自定义起始日 YYYY-MM-DD（与 end 同时给才生效）' },
          end: { type: 'string', description: '自定义结束日 YYYY-MM-DD' },
          keys: {
            type: 'array',
            items: { type: 'string' },
            description: '可选：只统计这些 API Key（tracking_id 列表，可先用返回的 availableKeys 查 id；空/缺省 = 全部 key）',
          },
        },
      },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
      },
      async execute(args) {
        const found = await resolveToken()
        if (!found) return { ok: false, error: NO_TOKEN_HINT }
        try {
          const { range, data } = await buildReport({
            token: found.token,
            preset: args?.preset,
            start: args?.start,
            end: args?.end,
            keys: Array.isArray(args?.keys) ? args.keys : undefined,
          })
          // 余额与用量是两条独立链路（不同凭据、不同端点）。这里复用面板余额卡那套
          // resolveBalanceKey / fetchBalance（只查 DSH 凭据与启动环境，不读任何凭据文件）；
          // 拿不到就不带 balance 字段，不影响用量结果。
          let balance = null
          try {
            const keyFound = await resolveBalanceKey(ctx)
            if (keyFound) {
              const raw = await fetchBalance(keyFound.key)
              balance = { available: raw.isAvailable, balances: raw.balances, source: keyFound.source }
            }
          } catch (error) {
            balance = null
          }
          return {
            ok: true,
            range,
            currency: data.currency,
            bucketSec: data.bucketSec,
            totals: data.totals,
            comparison: data.comparison || null,
            keys: data.keys.map((k) => ({
              name: k.name,
              masked: k.masked,
              valid: k.valid,
              tokens: k.tokens,
              cacheHitRate: k.cacheHitRate,
              cost: k.cost,
              req: k.req,
              avgCostPerReq: k.avgCostPerReq,
              costPerMTok: k.costPerMTok,
              avgDailyCost: k.avgDailyCost,
              prevCost: k.prevCost,
              costDelta: k.costDelta,
              models: k.models.map((m) => ({ model: m.model, tokens: m.tokens, cost: m.cost })),
            })),
            models: data.models.map((m) => ({
              model: m.model,
              tokens: m.tokens,
              cost: m.cost,
              cacheHitRate: m.cacheHitRate,
              costPerMTok: m.costPerMTok,
              keyCount: m.keyCount,
            })),
            anomalies: data.anomalies,
            availableKeys: data.availableKeys,
            filter: data.filter,
            tokenSource: found.source,
            ...(data.lifetime ? { lifetime: data.lifetime } : {}),
            ...(balance ? { balance } : {}),
          }
        } catch (e) {
          return { ok: false, error: msg(e) }
        }
      },
    })
    if (typeof disposeTool === 'function') ctx.effect(() => disposeTool)
    else if (disposeTool && typeof disposeTool.dispose === 'function') ctx.effect(() => () => disposeTool.dispose())
  } catch (e) {
    console.error(`[${name}] 工具注册失败`, msg(e))
  }

  // ------------------------------------------------------------ HTTP 路由

  function json(res, status, body) {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    })
    res.end(JSON.stringify(body))
  }

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: API_ROUTE,
      handler: async (req, res) => {
        try {
          const guard = verifyLocalRequest(req, { requireJson: true })
          if (!guard.ok) return json(res, guard.status, { ok: false, error: guard.error })
          if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method-not-allowed' })
          const parsedBody = await readJsonBody(req, 1024 * 1024)
          if (parsedBody.error !== undefined) {
            const status =
              parsedBody.error === 'body-too-large'
                ? 413
                : parsedBody.error === 'read-timeout'
                  ? 408
                  : 400
            return json(res, status, { ok: false, error: parsedBody.error })
          }
          const body = parsedBody.value ?? {}
          const action = typeof body.action === 'string' ? body.action : ''

          if (action === 'get-status') return json(res, 200, await statusPayload())

          if (action === 'get-balance') {
            const found = await resolveBalanceKey(ctx)
            if (!found) {
              return json(res, 200, {
                ok: false,
                needKey: true,
                error:
                  `未配置 ${BALANCE_KEY_ENV}：账户余额需使用 sk- 开头的 DeepSeek API Key，与平台网页令牌为两套独立凭据。`,
              })
            }
            try {
              const data = await fetchBalance(found.key)
              return json(res, 200, { ok: true, data, keySource: found.source, fetchedAt: Date.now() })
            } catch (e) {
              return json(res, 200, { ok: false, error: msg(e), keySource: found.source })
            }
          }

          if (action === 'set-token') {
            const token = typeof body.token === 'string' ? body.token.trim().replace(/^Bearer\s+/i, '') : ''
            if (!token) return json(res, 200, { ok: false, error: '令牌为空' })
            manualToken = token
            manualTokenSaved = true
            invalidateTokenCaches()
            const target = savedTokenFile()
            const temp = `${target}.tmp-${process.pid}-${randomUUID()}`
            try {
              mkdirSync(dirname(target), { recursive: true })
              writeFileSync(temp, token, { encoding: 'utf8', mode: 0o600 })
              renameSync(temp, target)
            } catch (e) {
              try {
                rmSync(temp, { force: true })
              } catch {
                /* ignore */
              }
              manualTokenSaved = false
              return json(res, 200, { ok: false, error: '令牌已生效但写入本地失败：' + msg(e) })
            }
            return json(res, 200, { ok: true })
          }

          if (action === 'clear-token') {
            manualToken = null
            manualTokenSaved = false
            try {
              rmSync(savedTokenFile(), { force: true })
            } catch (e) {
              warn(`清除令牌失败：${msg(e)}`)
            }
            invalidateTokenCaches()
            return json(res, 200, { ok: true })
          }

          if (action === 'list-keys') {
            const found = await resolveToken()
            if (!found) return json(res, 200, { ok: false, error: NO_TOKEN_HINT, needToken: true })
            try {
              const catalog = await readKeyCatalog(found.token)
              return json(res, 200, { ok: true, ...catalog, tokenSource: found.source })
            } catch (e) {
              return json(res, 200, { ok: false, error: msg(e), tokenSource: found.source })
            }
          }

          if (action === 'fetch-usage') {
            const found = await resolveToken()
            if (!found) return json(res, 200, { ok: false, error: NO_TOKEN_HINT, needToken: true })
            try {
              const { range, data } = await buildReport({
                token: found.token,
                preset: typeof body.preset === 'string' ? body.preset : undefined,
                start: typeof body.start === 'string' ? body.start : undefined,
                end: typeof body.end === 'string' ? body.end : undefined,
                // 面板「API Key 多选」：tracking_id 列表，空数组/缺失 = 不过滤
                keys: Array.isArray(body.keys) ? body.keys : undefined,
                compare: body.compare !== false,
              })
              return json(res, 200, { ok: true, range, data, tokenSource: found.source })
            } catch (e) {
              return json(res, 200, { ok: false, error: msg(e), tokenSource: found.source })
            }
          }

          return json(res, 400, { ok: false, error: '未知 action：' + action })
        } catch (e) {
          json(res, 500, { ok: false, error: msg(e) })
        }
      },
    }),
  )

  // ------------------------------------------------------------ A. 花费半边

  ctx.inject(['sessionProjections'], (scope) => {
    try {
      const dispose = scope.sessionProjections.register(turnCostProjectionDefinition)
      if (typeof dispose === 'function') scope.effect?.(() => dispose)
      log(`已登记会话投影 ${TURN_COST_PROJECTION_KEY}`)
    } catch (error) {
      // 反复开关功能时若宿主不允许重复登记同一投影 key，视为已就绪
      if (!/already|exist|duplicate/i.test(String(error?.message ?? ''))) {
        warn(`登记会话投影 ${TURN_COST_PROJECTION_KEY} 失败：${error?.message ?? error}`)
      }
    }
  })

  ctx.inject(['commands'], (scope) => {
    const disposeCommand = scope.commands.register({
      name: 'turn-cost',
      description: '查看 DeepSeek 费用估算状态与当前峰谷计价口径',
      handler: () => {
        const period = beijingPeakNow()
        const rows = [
          '费用与用量入口：',
          '  本轮花费 → 助手回复操作栏',
          '  本会话累计 → 输入框工具栏右侧',
          '  多 Key 用量与余额 → 侧边栏「DeepSeek 用量」面板',
          `当前计价时段：${period.beijingTime}（北京时间）→ ${period.peak ? '高峰时段' : '优惠时段（半价）'}`,
          `Flash 档（CNY / 百万 token，优惠 / 高峰）：命中 ${FLASH_PRICE.cacheHit.offPeak} / ${FLASH_PRICE.cacheHit.peak}，未命中 ${FLASH_PRICE.inputMiss.offPeak} / ${FLASH_PRICE.inputMiss.peak}，输出 ${FLASH_PRICE.output.offPeak} / ${FLASH_PRICE.output.peak}`,
          `Pro 档（${new Date(PRO_FOLDED_AT_MS).toISOString().slice(0, 16)}Z 前历史记录）：命中 ${PRO_PRICE.cacheHit.offPeak} / ${PRO_PRICE.cacheHit.peak}，未命中 ${PRO_PRICE.inputMiss.offPeak} / ${PRO_PRICE.inputMiss.peak}，输出 ${PRO_PRICE.output.offPeak} / ${PRO_PRICE.output.peak}`,
          '仅针对 DeepSeek 官方渠道轮次计价，非官方渠道仅统计 token 数。',
        ]
        return { kind: 'success', text: rows.join('\n') }
      },
    })
    if (typeof disposeCommand === 'function') scope.effect?.(() => disposeCommand)
    else if (disposeCommand && typeof disposeCommand.dispose === 'function') scope.effect?.(() => () => disposeCommand.dispose())
  })

  ctx.effect(() => () => {
    log('已卸载')
  }, name)
}

// 自测入口（纯函数）。
export const internals = {
  DEFAULT_CONFIG,
  beijingPeakNow,
  turnCostProjectionDefinition,
  API_ROUTE,
  MAX_REQUEST_DAYS,
  MAX_CONCURRENT_CHUNKS,
  MAX_RANGE_DAYS,
  LIFETIME_FLOOR,
  PRESETS,
  aggregate,
  chunkDateRange,
  mergeAmountJson,
  mergeCostJson,
  keyIdOf,
  normalizeKeyIds,
  filterUsageJson,
  resolveRange,
  earliestDataDate,
  trimReportToStart,
  localOffsetSec,
  todayKey,
  midnightSec,
  savedTokenFile,
  legacyTokenFile,
  migrateLegacyTokenFile,
  BALANCE_URL,
  BALANCE_KEY_ENV,
  normalizeBalanceJson,
}
