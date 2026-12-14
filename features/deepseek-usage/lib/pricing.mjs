// DeepSeek 官方峰谷价目表与「一轮/一次请求花多少」的纯计算 —— 宿主半边的唯一来源。
//
// 客户端注入片段（lib/turn-cost.fragment.js）里有一份等价的浏览器实现：那份必须是
// 自包含的（它被内联进第三方客户端包）。两者必须一致，tools/selftest.mjs 会拿
// 片段里的数字和这里的对账，改价只改两处并被测试卡住。
//
// 口径（CNY / 百万 tokens，北京时间）：
//   * 高峰 = 工作日 09:00-12:00、14:00-18:00，其余时段（夜间、周末）半价；
//   * `deepseek-v4-pro` 自 2026-09-14 12:00（北京时间）起由 V4.1-Flash 承接，按 flash 档计费；
//   * 未在表里的型号按 flash 档（与平台口径一致）。

/** 视为「DeepSeek 官方」的 provider 取值（官方运行时路由与目录别名）。 */
export const OFFICIAL_PROVIDERS = ['deepseek', 'deepseek-official']

/** 高峰时段（分钟数，北京时间）。 */
export const PEAK_WINDOWS = [[9 * 60, 12 * 60], [14 * 60, 18 * 60]]

/** 北京是全年 UTC+8（无夏令时），固定偏移即精确。 */
export const BEIJING_OFFSET_MS = 8 * 3_600_000

/** `deepseek-v4-pro` 并入 flash 档的时点：2026-09-14 12:00 北京 = 04:00Z。 */
export const PRO_FOLDED_AT_MS = Date.UTC(2026, 8, 14, 4, 0)

/** flash 档（DeepSeek-V4.1-Flash，含它接管的退役 flash 系列 id）。 */
export const FLASH_PRICE = {
  cacheHit: { offPeak: 0.02, peak: 0.04 },
  inputMiss: { offPeak: 1, peak: 2 },
  output: { offPeak: 4, peak: 8 },
}

/** pro 档（DeepSeek-V4-Pro-0813）；2026-09-14 12:00 北京之后不再适用。 */
export const PRO_PRICE = {
  cacheHit: { offPeak: 0.15, peak: 0.3 },
  inputMiss: { offPeak: 4.5, peak: 9 },
  output: { offPeak: 13.5, peak: 27 },
}

/** 该时刻是否处于高峰计价时段（北京时间、工作日窗口内）。 */
export function isPeak(atMs) {
  const shifted = new Date(atMs + BEIJING_OFFSET_MS)
  const weekday = shifted.getUTCDay()
  if (weekday < 1 || weekday > 5) return false
  const minute = shifted.getUTCHours() * 60 + shifted.getUTCMinutes()
  return PEAK_WINDOWS.some(([from, to]) => minute >= from && minute < to)
}

/** 型号在该时刻适用的价目行。 */
export function priceFor(model, atMs) {
  if (typeof model === 'string' && model.includes('v4-pro') && atMs < PRO_FOLDED_AT_MS) return PRO_PRICE
  return FLASH_PRICE
}

/** 该 provider 是否属于 DeepSeek 官方渠道（只有官方渠道才按本表计价）。 */
export function isOfficial(provider) {
  return typeof provider === 'string' && OFFICIAL_PROVIDERS.includes(provider)
}

/** 把四个互不重叠的 token 桶折算成花费（CNY）。 */
export function spendOf(buckets, model, atMs) {
  const peak = isPeak(atMs)
  const column = peak ? 'peak' : 'offPeak'
  const price = priceFor(model, atMs)
  const costCny = (
    (buckets.uncachedInputTokens ?? 0) * price.inputMiss[column]
    + (buckets.cacheReadTokens ?? 0) * price.cacheHit[column]
    + (buckets.cacheWriteTokens ?? 0) * price.inputMiss[column]
    + (buckets.outputTokens ?? 0) * price.output[column]
  ) / 1_000_000
  return { costCny, peak, column, price }
}

/** 与客户端片段一致的金额显示（小额多留几位，避免一律 ¥0.00）。 */
export function money(value) {
  if (!(value > 0)) return '¥0'
  if (value >= 1) return `¥${value.toFixed(2)}`
  if (value >= 0.01) return `¥${value.toFixed(3)}`
  if (value >= 0.0001) return `¥${value.toFixed(4)}`
  return '<¥0.0001'
}
