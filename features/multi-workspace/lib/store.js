/**
 * dsh-multi-workspace — 存储层
 *
 * 只做三件事，全部是同步文件操作，不依赖 Cordis，也不 import 任何 `@deepseek-ai/*`：
 *   1. 路径归一与比较（Windows 大小写不敏感、斜杠方向无关）
 *   2. 默认工作区下的 `dsh-workspace/` 目录树：索引 + 每个工作区一个文件夹
 *   3. 每个工作区的文件夹集合（主目录 + 附加根目录 + 状态目录）
 *
 * 目录布局：
 *
 *   <默认工作区>\dsh-workspace\
 *     .gitignore                 "*" —— 项目本身是 git 仓库时也不会被提交
 *     index.json                 工作区 id → 文件夹名 的稳定映射
 *     <文件夹名>\
 *       workspace.json           主目录、附加根目录、变量
 *       tmp\                     中间文件
 *       logs\                    日志
 *       variables\               变量快照
 *
 * 约定：`readState()` 绝不写盘（系统提示每次装配都会调用它）；写盘只发生在
 * `ensureWorkspace()` / `addFolder()` / `removeFolder()` 里。
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { homedir } from 'node:os'

/** 默认工作区下承载所有工作区状态的根目录名。 */
export const ROOT_NAME = 'dsh-workspace'

/**
 * 指针文件：只记一行「状态根目录在哪」。
 *
 * 为什么不每次都从工作区注册表重新推导：默认工作区是 DSH 首次启动时
 * `initializeDefault` 建的那个，注册表里没有持久标记；用户删掉它之后，
 * 「最早创建的工作区」会漂到别处，已有状态目录就会被整个甩掉。
 * 指针一旦写下就不再变，状态因此稳定。
 */
export const POINTER_FILE = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'dsh-multi-workspace.json')

/** 每个工作区状态目录里的子目录（中间文件 / 日志 / 变量）。 */
export const STATE_SUBDIRS = Object.freeze(['tmp', 'logs', 'variables'])

/** 主配置文件名。 */
export const CONFIG_FILE = 'workspace.json'

/** 索引文件名。 */
export const INDEX_FILE = 'index.json'

const INDEX_VERSION = 1
const CONFIG_VERSION = 1

/** Windows 保留名（不含扩展名时也不可用）。 */
const WINDOWS_RESERVED = new Set([
  'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9',
])

/** 归一化用于比较：统一分隔符、去尾分隔符、Windows 下小写。 */
export function normalizePath(value) {
  if (typeof value !== 'string' || value.length === 0) return ''
  let text = value.replace(/\\/g, '/')
  text = text.replace(/\/+$/, '')
  if (text.length === 0) return '/'
  return process.platform === 'win32' ? text.toLowerCase() : text
}

/** 两个路径是否指向同一位置。 */
export function samePath(a, b) {
  const left = normalizePath(a)
  const right = normalizePath(b)
  return left.length > 0 && left === right
}

/** `child` 是否等于 `parent` 或位于其下。 */
export function isUnder(child, parent) {
  const outer = normalizePath(parent)
  const inner = normalizePath(child)
  if (outer.length === 0 || inner.length === 0) return false
  return inner === outer || inner.startsWith(outer.endsWith('/') ? outer : `${outer}/`)
}

/** 目录是否存在且是目录。 */
export function isDirectory(path) {
  if (typeof path !== 'string' || path.length === 0 || !isAbsolute(path)) return false
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/**
 * 生成稳定、Windows 安全的文件夹名：`<标题>-<id 前 8 位>`。
 * 中文等非 ASCII 字符保留（NTFS 允许），只替换非法字符。
 */
export function slugify(title, id) {
  const raw = typeof title === 'string' && title.trim().length > 0 ? title.trim() : 'workspace'
  let base = raw
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 40)
  if (base.length === 0) base = 'workspace'
  if (WINDOWS_RESERVED.has(base.toLowerCase())) base = `${base}_ws`
  const suffix = String(id ?? '').replace(/[^0-9a-zA-Z-]/g, '').slice(0, 8) || 'unknown'
  return `${base}-${suffix}`
}

/** 读取 JSON；任何失败（缺失、损坏、非对象）都返回 fallback。 */
export function readJsonFile(file, fallback) {
  try {
    const text = readFileSync(file, 'utf8')
    const value = JSON.parse(text)
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return fallback
    return value
  } catch {
    return fallback
  }
}

/** 原子写 JSON：先写临时文件再 rename，异常时清理残留临时文件。 */
export function writeJsonFile(file, value) {
  const text = JSON.stringify(value, null, 2)
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(temp, `${text}\n`, 'utf8')
    renameSync(temp, file)
  } catch (error) {
    try {
      rmSync(temp, { force: true })
    } catch {
      /* ignore */
    }
    throw error
  }
}

function isSafeSlug(slug) {
  if (typeof slug !== 'string' || slug.length === 0 || slug.length > 80) return false
  if (slug === '.' || slug === '..') return false
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(slug)) return false
  if (slug.includes('..')) return false
  return true
}

function isBlockedResolvedPath(candidate) {
  const norm = normalizePath(candidate)
  // 禁止磁盘根或文件系统根（如 C:/ 或 /）
  if (norm === '/' || /^[a-z]:\/?$/i.test(norm)) return true

  const home = normalizePath(homedir())
  // 禁止直接把整个用户主目录加入
  if (norm === home) return true

  const sensitiveUnderHome = ['.ssh', '.gnupg', '.dsh', '.aws', '.kube', '.claude', '.config', '.npm', '.docker']
  for (const name of sensitiveUnderHome) {
    const blocked = `${home}/${name}`
    if (norm === blocked || norm.startsWith(`${blocked}/`)) return true
  }
  // 自定义 DSH_HOME（可能含明文令牌/插件配置）同样禁止被加成会话可写根。
  const dshHome = normalizePath(typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim() !== ''
    ? process.env.DSH_HOME.trim()
    : `${home}/.dsh`)
  if (dshHome !== '/' && (norm === dshHome || norm.startsWith(`${dshHome}/`))) return true

  const systemRoots = process.platform === 'win32'
    ? [
        normalizePath(process.env.WINDIR || 'C:\\Windows'),
        normalizePath(process.env.ProgramFiles || 'C:\\Program Files'),
        normalizePath(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'),
        normalizePath(process.env.ProgramData || 'C:\\ProgramData'),
      ]
    : ['/etc', '/System', '/usr', '/bin', '/sbin', '/var', '/boot', '/root']
  for (const root of systemRoots) {
    if (!root) continue
    if (norm === root || norm.startsWith(`${root}/`)) return true
  }
  return false
}

/** 阻止将系统目录、磁盘根或敏感凭据目录（含 symlink / junction 解析目标）登记为会话可写根。 */
export function isBlockedSensitiveDirectory(target) {
  if (typeof target !== 'string' || target.length === 0) return true
  const resolved = resolve(target)
  if (isBlockedResolvedPath(resolved)) return true
  if (existsSync(resolved)) {
    try {
      const real = realpathSync(resolved)
      if (isBlockedResolvedPath(real)) return true
    } catch {
      return true
    }
  }
  return false
}

/** 创建目录（已存在则忽略）。 */
export function ensureDirectory(path) {
  mkdirSync(path, { recursive: true })
  return path
}

/**
 * 存储句柄。
 * @param options.resolveDefaultDirectory 返回 harness 默认工作区目录的回调
 * @param options.log 诊断日志
 */
export function createStore(options) {
  const log = options.log ?? (() => {})
  /** 指针文件路径；测试可注入临时路径，避免碰到真实状态。 */
  const pointerFile = typeof options.pointerFile === 'string' && options.pointerFile.length > 0
    ? options.pointerFile
    : POINTER_FILE

  /** 读指针文件里记录的默认工作区目录。 */
  function readPointer() {
    const pointer = readJsonFile(pointerFile, null)
    if (!pointer) return undefined
    const root = pointer.rootDirectory
    if (typeof root !== 'string' || root.length === 0 || !isAbsolute(root)) return undefined
    return basename(root) === ROOT_NAME ? dirname(root) : root
  }

  /** 首次确定默认工作区后写下指针；之后不再改动。 */
  function writePointer(directory) {
    try {
      writeJsonFile(pointerFile, {
        version: 1,
        defaultDirectory: directory,
        rootDirectory: join(directory, ROOT_NAME),
        updatedAt: new Date().toISOString(),
      })
    } catch (error) {
      log('warn', `写入根目录指针失败：${error?.message ?? error}`)
    }
  }

  /**
   * 默认工作区目录（绝对路径），无法确定时返回空串。
   *
   * 顺序：指针文件 → 显式配置 → 注册表里最早创建的工作区（DSH 首次启动
   * `initializeDefault` 建的那个）→ 部署兜底目录。
   * **不用 `workingDirectory.defaultDirectory` 作为主要来源**：Desktop 下它是
   * profile 目录，不是用户的工作区。
   */
  function defaultDirectory() {
    const fromPointer = readPointer()
    if (fromPointer !== undefined) return fromPointer
    const resolvers = [
      options.resolveConfiguredDirectory,
      options.resolveEarliestWorkspaceDirectory,
      options.resolveFallbackDirectory,
    ]
    for (const resolver of resolvers) {
      if (typeof resolver !== 'function') continue
      try {
        const value = resolver()
        if (typeof value === 'string' && value.length > 0 && isAbsolute(value)) return value
      } catch (error) {
        log('warn', `解析默认工作区失败：${error?.message ?? error}`)
      }
    }
    return ''
  }

  /** 所有工作区状态的总根目录；默认工作区未定时为空串。 */
  function rootDirectory() {
    const base = defaultDirectory()
    return base.length === 0 ? '' : join(base, ROOT_NAME)
  }

  function indexPath() {
    const root = rootDirectory()
    return root.length === 0 ? '' : join(root, INDEX_FILE)
  }

  /** 读索引；结构不合法时退回空索引。 */
  function readIndex() {
    const raw = readJsonFile(indexPath(), null)
    const workspaces = raw && typeof raw.workspaces === 'object' && raw.workspaces !== null
      ? raw.workspaces
      : {}
    const clean = {}
    for (const [id, entry] of Object.entries(workspaces)) {
      if (entry === null || typeof entry !== 'object') continue
      if (!isSafeSlug(entry.slug)) continue
      clean[id] = {
        slug: entry.slug,
        title: typeof entry.title === 'string' ? entry.title : undefined,
        updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : undefined,
      }
    }
    return {
      version: INDEX_VERSION,
      defaultDirectory: defaultDirectory(),
      workspaces: clean,
    }
  }

  function writeIndex(index) {
    writeJsonFile(indexPath(), {
      version: INDEX_VERSION,
      defaultDirectory: defaultDirectory(),
      workspaces: index.workspaces,
    })
  }

  /** 该工作区在索引里的文件夹名；不存在时返回按标题推导的值（不写盘）。 */
  function slugOf(workspace) {
    const index = readIndex()
    const entry = index.workspaces[workspace.id]
    if (entry && typeof entry.slug === 'string' && entry.slug.length > 0) return entry.slug
    return slugify(workspace.title, workspace.id)
  }

  /** 该工作区的状态目录。 */
  function directoryOf(workspace) {
    return join(rootDirectory(), slugOf(workspace))
  }

  /**
   * 只读地推导一个工作区的完整状态。绝不写盘。
   * @param workspace workspaceRegistry 里的 Workspace 实体（需要 id/title/path）
   */
  function readState(workspace) {
    const slug = slugOf(workspace)
    const root = rootDirectory()
    const directory = root.length === 0 ? '' : join(root, slug)
    const config = readJsonFile(join(directory, CONFIG_FILE), null) ?? {}
    const primary = typeof workspace.path === 'string' ? workspace.path : ''
    const rawFolders = Array.isArray(config.folders) ? config.folders : []
    const seen = new Set([normalizePath(primary)])
    const folders = []
    for (const candidate of rawFolders) {
      if (typeof candidate !== 'string' || !isAbsolute(candidate)) continue
      const key = normalizePath(candidate)
      if (key.length === 0 || seen.has(key)) continue
      seen.add(key)
      folders.push(candidate)
    }
    const variables = config.variables !== null && typeof config.variables === 'object' && !Array.isArray(config.variables)
      ? config.variables
      : {}
    const isDefaultWorkspace = samePath(primary, defaultDirectory())

    // 工作区文件夹全集 = 主目录 + 附加根目录；非默认工作区再自动带上自己的状态目录。
    // 主目录就是默认工作区时不再追加，否则「默认工作区」会被算成两个文件夹。
    const allFolders = [{ role: 'primary', path: primary }]
    for (const folder of folders) allFolders.push({ role: 'additional', path: folder })
    if (!isDefaultWorkspace && !allFolders.some(entry => samePath(entry.path, directory))) {
      allFolders.push({ role: 'state', path: directory })
    }

    return {
      workspaceId: workspace.id,
      title: typeof workspace.title === 'string' ? workspace.title : basename(primary),
      slug,
      directory,
      primary,
      folders,
      variables,
      isDefaultWorkspace,
      folderCount: allFolders.length,
      allFolders,
    }
  }

  /**
   * 确保一个工作区的状态目录、子目录和配置文件就位。会写盘。
   * 保留已有 folders / variables / createdAt，只刷新标题与 updatedAt。
   */
  function ensureWorkspace(workspace, extraFolders = []) {
    const base = defaultDirectory()
    if (base.length === 0) {
      throw new Error('harness 默认工作区尚未确定：工作区注册表还没就绪，稍后重试')
    }
    if (readPointer() === undefined) writePointer(base)

    const index = readIndex()
    const entry = index.workspaces[workspace.id]
    const slug = entry?.slug ?? slugify(workspace.title, workspace.id)
    const directory = join(rootDirectory(), slug)
    ensureDirectory(directory)
    for (const sub of STATE_SUBDIRS) ensureDirectory(join(directory, sub))

    const configPath = join(directory, CONFIG_FILE)
    const existing = readJsonFile(configPath, null) ?? {}
    const existingFolders = Array.isArray(existing.folders) ? existing.folders.filter(f => typeof f === 'string') : []
    const now = new Date().toISOString()
    const merged = new Set(existingFolders.map(normalizePath))
    const folders = existingFolders.slice()
    for (const candidate of extraFolders) {
      if (typeof candidate !== 'string' || !isAbsolute(candidate)) continue
      const key = normalizePath(candidate)
      if (key.length === 0 || merged.has(key) || samePath(candidate, workspace.path)) continue
      merged.add(key)
      folders.push(candidate)
    }

    const config = {
      version: CONFIG_VERSION,
      workspaceId: workspace.id,
      title: typeof workspace.title === 'string' ? workspace.title : basename(workspace.path),
      primary: workspace.path,
      folders,
      variables: existing.variables !== null && typeof existing.variables === 'object' && !Array.isArray(existing.variables)
        ? existing.variables
        : {},
      createdAt: typeof existing.createdAt === 'string' ? existing.createdAt : now,
      updatedAt: now,
    }
    writeJsonFile(configPath, config)

    // 根目录的 .gitignore：项目本身是 git 仓库时，状态目录不该被提交。
    const gitignorePath = join(rootDirectory(), '.gitignore')
    if (!existsSync(gitignorePath)) {
      try {
        writeFileSync(gitignorePath, '# dsh-multi-workspace 运行状态，不入库\n*\n', 'utf8')
      } catch {
        /* 忽略：只影响 git 清洁度 */
      }
    }

    index.workspaces[workspace.id] = { slug, title: config.title, updatedAt: now }
    writeIndex(index)
    return readState(workspace)
  }

  /**
   * 给一个工作区追加一个附加根目录。
   * @returns `{ ok, state, reason? }`
   */
  function addFolder(workspace, folder) {
    if (typeof folder !== 'string' || folder.trim().length === 0) {
      return { ok: false, reason: '路径为空' }
    }
    const target = isAbsolute(folder) ? resolve(folder) : resolve(workspace.path, folder)
    if (isBlockedSensitiveDirectory(target)) {
      return { ok: false, reason: '安全策略禁止将系统目录、根目录或凭据目录加入可写工作根' }
    }
    if (!isDirectory(target)) return { ok: false, reason: `不是已存在的目录：${target}` }
    if (samePath(target, workspace.path)) return { ok: false, reason: '该目录已经是这个工作区的主目录' }

    const state = ensureWorkspace(workspace)
    const directory = state.directory
    if (samePath(target, directory)) return { ok: false, reason: '不能把工作区自己的状态目录重复加入' }
    if (state.folders.some(entry => samePath(entry, target))) {
      return { ok: true, state, reason: '已经在该工作区的文件夹列表里' }
    }

    const configPath = join(directory, CONFIG_FILE)
    const config = readJsonFile(configPath, null) ?? {}
    const folders = Array.isArray(config.folders) ? config.folders.filter(f => typeof f === 'string') : []
    folders.push(target)
    writeJsonFile(configPath, {
      ...config,
      version: CONFIG_VERSION,
      workspaceId: workspace.id,
      title: state.title,
      primary: workspace.path,
      folders,
      variables: config.variables ?? {},
      updatedAt: new Date().toISOString(),
    })
    return { ok: true, state: readState(workspace) }
  }

  /** 从一个工作区移除一个附加根目录（主目录与状态目录不可移除）。 */
  function removeFolder(workspace, folder) {
    if (typeof folder !== 'string' || folder.trim().length === 0) {
      return { ok: false, reason: '路径为空' }
    }
    const target = isAbsolute(folder) ? resolve(folder) : resolve(workspace.path, folder)
    if (samePath(target, workspace.path)) {
      return { ok: false, reason: '主目录不能移除；要换主目录请新建工作区' }
    }
    const state = readState(workspace)
    if (samePath(target, state.directory)) {
      return { ok: false, reason: '状态目录是自动附加的，不能移除' }
    }
    const configPath = join(state.directory, CONFIG_FILE)
    const config = readJsonFile(configPath, null) ?? {}
    const folders = Array.isArray(config.folders) ? config.folders.filter(f => typeof f === 'string') : []
    const next = folders.filter(entry => !samePath(entry, target))
    if (next.length === folders.length) {
      return { ok: false, reason: '该目录不在这个工作区的文件夹列表里' }
    }
    writeJsonFile(configPath, {
      ...config,
      version: CONFIG_VERSION,
      folders: next,
      updatedAt: new Date().toISOString(),
    })
    return { ok: true, state: readState(workspace) }
  }

  return {
    defaultDirectory,
    rootDirectory,
    indexPath,
    readIndex,
    readState,
    ensureWorkspace,
    addFolder,
    removeFolder,
    slugOf,
    directoryOf,
  }
}
