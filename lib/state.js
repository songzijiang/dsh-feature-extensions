// dsh-feature-extensions — 持久化状态
//
// 七合一之后，「哪个功能开着」必须有一份**运行时**的真相：
//
//   * profile patch 里的行配置（config）只给出厂默认值与各功能的细项配置，
//     用户不该为了关掉一个功能去改 YAML；
//   * 设置页「功能拓展」里的开关写这里，宿主与客户端两边都读它：
//     宿主在同一个进程里 reconcile（挂载/卸载子插件），客户端轮询同一条路由同步 UI。
//
// 文件：`$DSH_HOME/feature-extensions.json`
//   { "version": 1, "enabled": { "<功能 id>": true } }
//
// 读写策略：读失败一律回落默认值（全部开启，等价于合并前的行为）；
// 写入用「临时文件 + rename」，避免设置页连点时读到半个 JSON。

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { resolveDshHome } from './http-utils.mjs'

export const STATE_VERSION = 1

/** 状态文件名（放在 DSH_HOME 根下）。 */
export const STATE_FILE = join(resolveDshHome(), 'feature-extensions.json')

const hasOwn = Object.prototype.hasOwnProperty

/** 读状态文件；任何异常都当作「没有状态」。 */
function readRaw(file) {
  try {
    const text = readFileSync(file, 'utf8')
    const parsed = JSON.parse(text)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    return parsed
  } catch {
    return undefined
  }
}

/**
 * 建一个状态仓库。
 *
 * @param featureIds 全部功能 id（决定 enabled 表的完整形状）
 * @param defaults   出厂默认：`{ [id]: boolean }`（缺省 true）
 */
export function createStore(featureIds, defaults) {
  const validIds = new Set(featureIds)
  const raw = readRaw(STATE_FILE) ?? {}
  const enabled = Object.create(null)
  const stored = raw.enabled !== null && typeof raw.enabled === 'object' && !Array.isArray(raw.enabled) ? raw.enabled : {}

  for (const id of featureIds) {
    const fallback = defaults[id] !== false
    const value = hasOwn.call(stored, id) ? stored[id] : undefined
    enabled[id] = typeof value === 'boolean' ? value : fallback
  }

  return {
    file: STATE_FILE,
    /** 当前完整开关表。 */
    snapshot() {
      return { ...enabled }
    },
    /** 判断功能 id 是否在白名单内。 */
    has(id) {
      return typeof id === 'string' && validIds.has(id)
    },
    /** 某个功能是否启用。 */
    isEnabled(id) {
      return validIds.has(id) && enabled[id] !== false
    },
    /**
     * 改一个开关并落盘；未知 id 直接拒绝，防止原型污染或垃圾键写入。
     *
     * @returns {{ ok: boolean, changed: boolean, enabled: Record<string, boolean> }}
     */
    setEnabled(id, value) {
      if (!validIds.has(id) || typeof value !== 'boolean') {
        return { ok: false, changed: false, enabled: { ...enabled } }
      }
      const changed = enabled[id] !== value
      const draft = Object.assign(Object.create(null), enabled)
      if (changed) draft[id] = value
      if (changed) {
        persist(draft)
        enabled[id] = value
      }
      return { ok: true, changed, enabled: { ...enabled } }
    },
    /** 批量替换（设置页「全部开启 / 全部关闭」用）。 */
    setMany(next) {
      let changed = false
      let matched = 0
      const draft = Object.assign(Object.create(null), enabled)
      for (const [id, value] of Object.entries(next)) {
        if (!validIds.has(id) || typeof value !== 'boolean') continue
        matched += 1
        if (draft[id] !== value) {
          draft[id] = value
          changed = true
        }
      }
      if (matched === 0) {
        return { ok: false, changed: false, enabled: { ...enabled } }
      }
      if (changed) {
        persist(draft)
        for (const id of featureIds) enabled[id] = draft[id]
      }
      return { ok: true, changed, enabled: { ...enabled } }
    },
  }

  function persist(snapshotToSave) {
    const payload = JSON.stringify({ version: STATE_VERSION, enabled: snapshotToSave }, null, 2) + '\n'
    const temp = `${STATE_FILE}.tmp-${process.pid}-${randomUUID()}`
    try {
      mkdirSync(dirname(STATE_FILE), { recursive: true })
      writeFileSync(temp, payload, 'utf8')
      renameSync(temp, STATE_FILE)
    } catch (error) {
      try {
        rmSync(temp, { force: true })
      } catch {
        /* ignore */
      }
      throw error
    }
  }
}
