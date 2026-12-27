/**
 * dsh-multi-workspace — 宿主半边
 *
 * 目标：让「一个工作区」拥有多个根文件夹，同时把插件自己的全部状态收进
 * `<harness 默认工作区>/dsh-workspace/`，绝不在用户的每个项目目录里落文件。
 *
 * 三个接缝：
 *   1. ctx.on('agent/created')  —— 会话建立时把附加根目录注册成该会话的
 *      `workspace-write` 可写根（sandboxPolicy.registerWritableRoot）。
 *      官方语义是「读任意路径、只写会话 cwd」，所以补的是写权限。
 *   2. ctx.systemPrompt.section —— 每次装配把当前工作区的文件夹清单告诉模型。
 *   3. ctx.tools.register       —— `workspace_folders` 工具，让 agent 自己也能查/加/删。
 *
 * 外加两条只读路由给客户端面板：GET /api/multi-workspace/state、POST /api/multi-workspace/folders。
 *
 * 刻意不 import 任何 `@deepseek-ai/*` 包：本插件以 link: 方式装进 profile，
 * Node 对 link 依赖按真实路径解析裸模块，而插件目录没有 node_modules。
 * 因此只用官方 ctx.get / ctx.on / ctx.inject 三个通用接缝。
 *
 * 失败策略：插件出任何问题都只记日志并降级，不能拖住会话创建或模型请求。
 */

import { resolve } from 'node:path'
import {
  messageOf,
  mountWebServerRoutes,
  readJsonBody as readLocalJsonBody,
  sendJson,
  verifyLocalRequest,
} from '../../../lib/http-utils.mjs'
import { createStore, isDirectory, samePath } from './store.js'

/** 状态端点（客户端面板读它）。 */
export const STATE_PATH = '/api/multi-workspace/state'
/** 文件夹增删端点（客户端面板写它）。 */
export const FOLDERS_PATH = '/api/multi-workspace/folders'
/** 原生目录选择器端点（客户端拿不到官方 picker 时的兜底）。 */
export const PICK_PATH = '/api/multi-workspace/pick'

const NOOP = () => {}

/** 工具注册前的服务等待列表。 */
const REQUIRED_SERVICES = ['tools', 'sandboxPolicy', 'workingDirectory', 'workspaceRegistry', 'systemPrompt']

async function readJsonBody(req, limitBytes = 65536) {
  const parsed = await readLocalJsonBody(req, limitBytes)
  if (parsed.error !== undefined) throw new Error(parsed.error)
  return parsed.value ?? {}
}

/**
 * 创建宿主侧实例。
 * @param ctx 插件根 Cordis 上下文
 * @param config 插件配置（可为空对象）
 */
export function createMultiWorkspaceHost(ctx, config) {
  const configEnabled = config?.enabled !== false
  const log = (level, message) => {
    try {
      const logger = ctx?.logger
      const target = typeof logger?.[level] === 'function' ? logger[level].bind(logger) : undefined
      if (target) target(`[multi-workspace] ${message}`)
    } catch {
      /* 日志失败不能影响任何行为 */
    }
  }

  let disposed = false
  let mounted = false
  const cleanups = []
  /** sessionId → { disposers: Map<pathKey, dispose>, session } */
  const grants = new Map()
  /** 活跃 agent：sessionId → agent（用于文件夹变更后刷新授权与提示） */
  const agents = new Map()
  let lastEnsureAt = 0

  /** 取一个宿主服务；不可用时返回 undefined。 */
  function service(name) {
    try {
      const got = ctx?.get?.(name, false)
      if (got !== undefined && got !== null) return got
    } catch {
      /* 未就绪时读取会抛，属正常情况 */
    }
    return undefined
  }

  /**
   * 注册表里**最早创建**的工作区目录：DSH 首次启动时 `initializeDefault` 建的那个，
   * 也就是用户在 GUI 里看到的默认工作区。
   *
   * 不用 `workingDirectory.defaultDirectory` 做主来源：Desktop 下那是 profile 目录
   * （`~/.dsh/profiles/desktop`），把状态写进去等于污染 DSH 自身安装目录。
   */
  function earliestWorkspaceDirectory() {
    let best
    for (const workspace of registryList()) {
      const directory = mainDirectoryOf(workspace)
      if (directory.length === 0) continue
      // 缺失时间戳的工作区排到最后，不能因为空串比任何 ISO 时间都小而抢占默认工作区。
      const stamp = typeof workspace.createdAt === 'string' && workspace.createdAt.trim() !== ''
        ? workspace.createdAt
        : '\uffff'
      if (best === undefined || stamp < best.stamp) best = { stamp, path: directory }
    }
    return best?.path
  }

  const store = createStore({
    resolveConfiguredDirectory: () => config?.defaultWorkspace,
    resolveEarliestWorkspaceDirectory: earliestWorkspaceDirectory,
    resolveFallbackDirectory: () => {
      const workingDirectory = service('workingDirectory')
      const value = workingDirectory?.defaultDirectory
      return typeof value === 'string' && value.length > 0 ? value : process.cwd()
    },
    log,
  })

  /** 当前工作区分组。 */
  function registryList() {
    const registry = service('workspaceRegistry')
    if (!registry || typeof registry.list !== 'function') return []
    try {
      const list = registry.list()
      return Array.isArray(list) ? list : []
    } catch (error) {
      log('warn', `读取工作区列表失败：${messageOf(error)}`)
      return []
    }
  }

  function workspaceById(id) {
    if (typeof id !== 'string' || id.length === 0) return undefined
    const registry = service('workspaceRegistry')
    try {
      const got = registry?.get?.(id)
      if (got !== undefined && got !== null) return got
    } catch {
      /* 退回线性查找 */
    }
    return registryList().find(workspace => workspace?.id === id)
  }

  /**
   * 工作区主目录。DSH 0.4 起 Workspace 不再有 path：主目录是它默认环境的第一个目录；
   * 读不到时回退旧版 workspace.path，便于在 0.3 上继续运行。
   */
  function mainDirectoryOf(workspace) {
    if (workspace === undefined || workspace === null) return ''
    const registry = service('workspaceRegistry')
    const environmentId = workspace.defaultEnvironmentId
    if (typeof environmentId === 'string' && environmentId.length > 0) {
      try {
        const value = registry?.environments?.mainDirectory?.(environmentId)
        if (typeof value === 'string' && value.length > 0) return value
      } catch (error) {
        log('warn', `读取工作区默认环境主目录失败：${messageOf(error)}`)
      }
    }
    return typeof workspace.path === 'string' ? workspace.path : ''
  }

  /**
   * store 读写需要带 `path` 的工作区对象。0.4 的 Workspace 实体已没有 path，
   * 这里用主目录补齐成视图再交给 store，store 自身的持久化格式保持不变。
   */
  function workspaceView(workspace) {
    if (workspace === undefined || workspace === null) return undefined
    const path = mainDirectoryOf(workspace)
    if (workspace.path === path) return workspace
    return {
      id: typeof workspace.id === 'string' ? workspace.id : undefined,
      title: typeof workspace.title === 'string' ? workspace.title : undefined,
      createdAt: typeof workspace.createdAt === 'string' ? workspace.createdAt : undefined,
      updatedAt: typeof workspace.updatedAt === 'string' ? workspace.updatedAt : undefined,
      path,
    }
  }

  /**
   * 按会话的原始 cwd 找所属工作区。
   * 先精确匹配（官方工作区就是按 canonical cwd 归属的），再退回到最长前缀匹配（「位于其下」）。
   */
  function workspaceForDirectory(directory) {
    if (typeof directory !== 'string' || directory.length === 0) return undefined
    const list = registryList()
    const exact = list.find(workspace => samePath(mainDirectoryOf(workspace), directory))
    if (exact !== undefined) return exact
    const normalized = directory.replace(/\\/g, '/').replace(/\/+$/, '')
    const lower = process.platform === 'win32' ? normalized.toLowerCase() : normalized
    let best
    let bestLen = -1
    for (const workspace of list) {
      const primary = mainDirectoryOf(workspace).replace(/\\/g, '/').replace(/\/+$/, '')
      if (primary.length === 0) continue
      const root = process.platform === 'win32' ? primary.toLowerCase() : primary
      const prefix = root.endsWith('/') ? root : `${root}/`
      if (lower === root || lower.startsWith(prefix)) {
        if (root.length > bestLen) {
          best = workspace
          bestLen = root.length
        }
      }
    }
    return best
  }

  /**
   * 找会话所属工作区。DSH 0.4 起归属按会话 id 记账（不再看会话目录），
   * 所以先问注册表；查不到再退回按 cwd 匹配。
   */
  function resolveSessionWorkspace(session) {
    const sessionId = typeof session?.id === 'string' ? session.id : ''
    if (sessionId.length > 0) {
      const registry = service('workspaceRegistry')
      if (typeof registry?.resolveBySession === 'function') {
        try {
          const found = registry.resolveBySession(sessionId)
          if (found) return found
        } catch {
          /* 退回目录匹配 */
        }
      }
    }
    return workspaceForDirectory(session?.header?.cwd)
  }

  /** 确保所有工作区都有状态目录；幂等，带 5 秒节流。 */
  function ensureAll(force = false) {
    const now = Date.now()
    if (!force && now - lastEnsureAt < 5000) return
    lastEnsureAt = now
    for (const workspace of registryList()) {
      const view = workspaceView(workspace)
      if (typeof workspace?.id !== 'string' || typeof view?.path !== 'string' || view.path.length === 0) continue
      try {
        store.ensureWorkspace(view)
      } catch (error) {
        log('warn', `初始化工作区「${workspace.title ?? workspace.id}」失败：${messageOf(error)}`)
      }
    }
  }

  /** 供工具/路由使用的可序列化状态。 */
  function stateOf(workspace) {
    const view = workspaceView(workspace)
    if (!view || typeof view.path !== 'string' || view.path.length === 0) return undefined
    const state = store.readState(view)
    return {
      workspaceId: state.workspaceId,
      title: state.title,
      primary: state.primary,
      slug: state.slug,
      directory: state.directory,
      folders: state.folders,
      folderCount: state.folderCount,
      isDefaultWorkspace: state.isDefaultWorkspace,
      allFolders: state.allFolders,
    }
  }

  function snapshot() {
    ensureAll()
    const workspaces = registryList().map(workspace => {
      try {
        return stateOf(workspace)
      } catch (error) {
        log('warn', `读取工作区状态失败：${messageOf(error)}`)
        return undefined
      }
    }).filter(Boolean)
    return {
      defaultDirectory: store.defaultDirectory(),
      rootDirectory: store.rootDirectory(),
      workspaces,
    }
  }

  // ── 会话可写根 ────────────────────────────────────────────────────────────────

  /** 撤销一个会话的全部授权。 */
  function revokeGrants(sessionId) {
    const record = grants.get(sessionId)
    if (!record) return
    grants.delete(sessionId)
    for (const dispose of record.disposers.values()) {
      try {
        dispose?.()
      } catch {
        /* 单个失败继续 */
      }
    }
    record.disposers.clear()
  }

  /** 让一个会话的可写根与该工作区的文件夹集合一致（增量 diff）。 */
  function syncGrants(agent) {
    const sandboxPolicy = service('sandboxPolicy')
    if (!sandboxPolicy || typeof sandboxPolicy.registerWritableRoot !== 'function') return
    const session = agent?.session
    if (!session || typeof session.id !== 'string') return

    const workspace = resolveSessionWorkspace(session)
    if (!workspace) {
      revokeGrants(session.id)
      return
    }
    let state
    try {
      state = store.readState(workspaceView(workspace))
    } catch (error) {
      log('warn', `读取工作区状态失败：${messageOf(error)}`)
      return
    }

    const wanted = new Map()
    for (const entry of state.allFolders) {
      if (entry.role === 'primary') continue
      if (typeof entry.path !== 'string' || !isDirectory(entry.path)) {
        log('warn', `跳过不可写的附加根目录（不存在或不是目录）：${entry.path}`)
        continue
      }
      const normKey = entry.path.replace(/\\/g, '/')
      wanted.set(process.platform === 'win32' ? normKey.toLowerCase() : normKey, entry.path)
    }

    let record = grants.get(session.id)
    if (!record) {
      record = { session, disposers: new Map() }
      grants.set(session.id, record)
    }
    record.session = session

    // 先撤销不需要的
    for (const [key, dispose] of [...record.disposers]) {
      if (wanted.has(key)) continue
      try {
        dispose?.()
      } catch {
        /* ignore */
      }
      record.disposers.delete(key)
    }
    // 再补上缺的
    for (const [key, directory] of wanted) {
      if (record.disposers.has(key)) continue
      try {
        const dispose = sandboxPolicy.registerWritableRoot(session, directory)
        record.disposers.set(key, typeof dispose === 'function' ? dispose : NOOP)
      } catch (error) {
        log('warn', `注册可写根失败 ${directory}：${messageOf(error)}`)
      }
    }
  }

  /** 所有活跃会话重新同步一次（文件夹被改动后调用）。 */
  function syncAllAgents() {
    for (const agent of agents.values()) {
      try {
        syncGrants(agent)
      } catch (error) {
        log('warn', `同步会话可写根失败：${messageOf(error)}`)
      }
    }
  }

  // ── 系统提示 ──────────────────────────────────────────────────────────────────

  /** 为某个会话（或 cwd）生成系统提示片段；找不到工作区时返回空串。 */
  function promptTextFor(session) {
    const workspace = resolveSessionWorkspace(session)
    if (!workspace) return ''
    let state
    try {
      state = store.readState(workspaceView(workspace))
    } catch {
      return ''
    }
    const lines = []
    lines.push('## 多文件夹工作区')
    lines.push(`当前工作区「${state.title}」共有 ${state.folderCount} 个根文件夹，下面这些都可以直接用文件工具读写：`)
    for (const entry of state.allFolders) {
      const label = entry.role === 'primary' ? '主目录' : entry.role === 'state' ? '状态目录' : '附加目录'
      lines.push(`- ${label}：${entry.path}`)
    }
    if (state.folderCount > 1) {
      lines.push('相对路径相对主目录解析；其他根目录用绝对路径访问。')
    }
    lines.push(`中间文件、日志与变量一律写进状态目录（tmp/、logs/、variables/），不要写进项目目录。`)
    lines.push('需要增减根文件夹时调用 workspace_folders 工具（action: add / remove）；不要手改目录结构。')
    return lines.join('\n')
  }

  // ── 工具 ──────────────────────────────────────────────────────────────────────

  const TOOL_PARAMETERS = {
    type: 'object',
    additionalProperties: false,
    properties: {
      action: {
        type: 'string',
        enum: ['list', 'status', 'add', 'remove', 'sync'],
        description: 'list 列出全部工作区；status 查看当前会话所属工作区；add / remove 增删附加根文件夹；sync 补齐所有工作区的状态目录。',
      },
      path: {
        type: 'string',
        description: 'add / remove 使用的目录：绝对路径，或相对主目录的相对路径。',
      },
      workspace: {
        type: 'string',
        description: '可选的工作区 id 或标题；省略时用当前会话所属工作区。',
      },
    },
    required: ['action'],
  }

  const TOOL_OUTPUT_SCHEMA = {
    type: 'object',
    additionalProperties: true,
    properties: {
      ok: { type: 'boolean', description: '操作是否成功。' },
      action: { type: 'string', description: '实际执行的动作。' },
      message: { type: 'string', description: '面向模型的一句话结果。' },
    },
    required: ['ok', 'action'],
  }

  function findTargetWorkspace(args, exec) {
    const wanted = typeof args.workspace === 'string' ? args.workspace.trim() : ''
    if (wanted.length > 0) {
      const byId = workspaceById(wanted)
      if (byId) return byId
      return registryList().find(workspace => (workspace?.title ?? '') === wanted)
    }
    const cwd = exec?.agent?.session?.header?.cwd
    return resolveSessionWorkspace(exec?.agent?.session) ?? workspaceForDirectory(cwd)
  }

  function buildToolDefinition() {
    return {
      name: 'workspace_folders',
      description: '查看或修改多文件夹工作区的根文件夹。每个工作区的中间文件与状态都存在 harness 默认工作区下的 dsh-workspace/ 里。',
      parameters: TOOL_PARAMETERS,
      output: {
        schema: TOOL_OUTPUT_SCHEMA,
        render(_args, value) {
          const lines = []
          if (typeof value?.message === 'string' && value.message.length > 0) lines.push(value.message)
          const workspace = value?.workspace
          if (workspace) {
            lines.push(`工作区：${workspace.title}（${workspace.workspaceId}）`)
            for (const entry of workspace.allFolders ?? []) {
              const label = entry.role === 'primary' ? '主目录' : entry.role === 'state' ? '状态目录' : '附加目录'
              lines.push(`  [${label}] ${entry.path}`)
            }
          }
          const workspaces = value?.workspaces
          if (Array.isArray(workspaces) && workspaces.length > 0) {
            for (const item of workspaces) {
              lines.push(`- ${item.title}（${item.folderCount} 个文件夹，主目录 ${item.primary}）`)
            }
          }
          return [{ type: 'text', text: lines.join('\n') || '完成' }]
        },
      },
      async execute(args, exec) {
        const action = typeof args?.action === 'string' ? args.action : 'list'
        try {
          if (action === 'list') {
            const data = snapshot()
            return {
              ok: true,
              action,
              message: `默认工作区：${data.defaultDirectory}；状态根目录：${data.rootDirectory}；共 ${data.workspaces.length} 个工作区。`,
              workspaces: data.workspaces.map(state => ({
                workspaceId: state.workspaceId,
                title: state.title,
                primary: state.primary,
                folderCount: state.folderCount,
                directory: state.directory,
              })),
            }
          }
          if (action === 'sync') {
            lastEnsureAt = 0
            ensureAll(true)
            const data = snapshot()
            return {
              ok: true,
              action,
              message: `已补齐 ${data.workspaces.length} 个工作区的状态目录。`,
              workspaces: data.workspaces.map(state => ({
                workspaceId: state.workspaceId,
                title: state.title,
                primary: state.primary,
                folderCount: state.folderCount,
                directory: state.directory,
              })),
            }
          }

          const workspace = findTargetWorkspace(args ?? {}, exec)
          if (!workspace) {
            return { ok: false, action, message: '找不到目标工作区：当前会话不属于任何已登记的工作区，也没有匹配的 workspace 参数。' }
          }

          if (action === 'status') {
            const state = stateOf(workspace)
            return { ok: true, action, message: `工作区「${state.title}」共 ${state.folderCount} 个根文件夹。`, workspace: state }
          }
          if (action === 'add' || action === 'remove') {
            const raw = typeof args?.path === 'string' ? args.path.trim() : ''
            if (raw.length === 0) return { ok: false, action, message: `${action} 需要一个 path 参数。` }
            const resolved = isDirectory(raw) ? resolve(raw) : resolve(mainDirectoryOf(workspace), raw)
            const view = workspaceView(workspace)
            const result = action === 'add'
              ? store.addFolder(view, resolved)
              : store.removeFolder(view, resolved)
            if (!result.ok) return { ok: false, action, message: result.reason ?? '操作失败' }
            syncAllAgents()
            const state = stateOf(workspace)
            const note = result.reason ? `（${result.reason}）` : ''
            return {
              ok: true,
              action,
              message: `${action === 'add' ? '已加入' : '已移除'} ${resolved}${note}；现在共 ${state.folderCount} 个根文件夹。`,
              workspace: state,
            }
          }
          return { ok: false, action, message: `不认识的 action：${action}` }
        } catch (error) {
          log('warn', `工具执行失败：${messageOf(error)}`)
          return { ok: false, action, message: `操作失败：${messageOf(error)}` }
        }
      },
    }
  }

  // ── HTTP 路由 ─────────────────────────────────────────────────────────────────

  /** 由 sessionId 反查该会话的原始工作目录；查不到返回 undefined。 */
  async function cwdOfSession(sessionId) {
    if (typeof sessionId !== 'string' || sessionId.length === 0) return undefined
    // 活跃会话：agents.get(id) → agent.session.header.cwd
    try {
      const agent = service('agents')?.get?.(sessionId)
      const cwd = agent?.session?.header?.cwd
      if (typeof cwd === 'string' && cwd.length > 0) return cwd
    } catch {
      /* 非活跃会话会走下面的持久化路径 */
    }
    // 历史会话：从会话持久化里读 header（接口因版本而异，逐个试）
    const persistence = service('sessionPersistence')
    for (const method of ['get', 'read', 'load', 'find']) {
      try {
        if (typeof persistence?.[method] !== 'function') continue
        const record = await persistence[method](sessionId)
        const cwd = record?.header?.cwd ?? record?.session?.header?.cwd
        if (typeof cwd === 'string' && cwd.length > 0) return cwd
      } catch {
        /* 换下一个方法名 */
      }
    }
    return undefined
  }

  async function stateHandler(req, res) {
    const guard = verifyLocalRequest(req)
    if (!guard.ok) {
      sendJson(res, guard.status, { ok: false, error: guard.error })
      return
    }
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const cwdParam = url.searchParams.get('cwd') ?? undefined
      const sessionId = url.searchParams.get('sessionId') ?? undefined
      const cwd = (typeof cwdParam === 'string' && cwdParam.length > 0 ? cwdParam : undefined)
        ?? (await cwdOfSession(sessionId))
      const data = snapshot()
      const workspace = (sessionId ? resolveSessionWorkspace({ id: sessionId }) : undefined)
        ?? (cwd ? workspaceForDirectory(cwd) : undefined)
      const current = workspace ? stateOf(workspace) : undefined
      sendJson(res, 200, {
        ok: true,
        defaultDirectory: data.defaultDirectory,
        rootDirectory: data.rootDirectory,
        resolvedCwd: cwd ?? null,
        current: current ?? null,
        workspaces: data.workspaces,
      })
    } catch (error) {
      sendJson(res, 500, { ok: false, error: messageOf(error) })
    }
  }

  async function foldersHandler(req, res) {
    const guard = verifyLocalRequest(req, { requireJson: true })
    if (!guard.ok) {
      sendJson(res, guard.status, { ok: false, error: guard.error })
      return
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: '只接受 POST' })
      return
    }
    try {
      const body = await readJsonBody(req)
      const action = typeof body.action === 'string' ? body.action : ''
      const workspace = workspaceById(typeof body.workspaceId === 'string' ? body.workspaceId : '')
      if (!workspace) {
        sendJson(res, 404, { ok: false, error: '未知的工作区' })
        return
      }
      if (action === 'add') {
        const raw = typeof body.path === 'string' ? body.path.trim() : ''
        if (raw.length === 0) {
          sendJson(res, 400, { ok: false, error: '缺少 path' })
          return
        }
        const resolved = isDirectory(raw) ? resolve(raw) : resolve(mainDirectoryOf(workspace), raw)
        const result = store.addFolder(workspaceView(workspace), resolved)
        if (!result.ok) {
          sendJson(res, 400, { ok: false, error: result.reason ?? '添加失败' })
          return
        }
        syncAllAgents()
        sendJson(res, 200, { ok: true, note: result.reason ?? null, current: stateOf(workspace) })
        return
      }
      if (action === 'remove') {
        const raw = typeof body.path === 'string' ? body.path.trim() : ''
        const result = store.removeFolder(workspaceView(workspace), raw)
        if (!result.ok) {
          sendJson(res, 400, { ok: false, error: result.reason ?? '移除失败' })
          return
        }
        syncAllAgents()
        sendJson(res, 200, { ok: true, current: stateOf(workspace) })
        return
      }
      sendJson(res, 400, { ok: false, error: `不认识的 action：${action}` })
    } catch (error) {
      sendJson(res, 400, { ok: false, error: messageOf(error) })
    }
  }

  /**
   * 用 Electron 主进程的原生目录对话框选一个文件夹。
   *
   * 客户端拿不到官方 `uiWorkspace.pickDirectory` 时走这里：插件与 Web 服务同在一个
   * Electron 主进程里，`electron.dialog` 直接可用，弹出来就是系统资源管理器。
   * 非 Electron 环境（纯 node 服务器）会失败，由调用方降级成手动输入。
   */
  async function pickHandler(req, res) {
    const guard = verifyLocalRequest(req)
    if (!guard.ok) {
      sendJson(res, guard.status, { ok: false, error: guard.error })
      return
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: '只接受 POST' })
      return
    }
    try {
      let electron
      try {
        electron = await import('electron')
      } catch {
        // 打包后的 ESM 环境里裸说明符可能解析不到，退回 createRequire。
        const { createRequire } = await import('node:module')
        electron = createRequire(import.meta.url)('electron')
      }
      const dialog = electron?.dialog ?? electron?.default?.dialog
      const BrowserWindow = electron?.BrowserWindow ?? electron?.default?.BrowserWindow
      if (!dialog || typeof dialog.showOpenDialog !== 'function') {
        sendJson(res, 501, { ok: false, error: '当前运行环境没有原生对话框' })
        return
      }

      // 选一个真实存在的 owner 窗口。不传 owner 或 owner 不对时，系统对话框会被
      // 主窗口压在下面（用户看到的就是「资源管理器不是置顶」）。
      let owner
      try {
        const windows = typeof BrowserWindow?.getAllWindows === 'function' ? BrowserWindow.getAllWindows() : []
        const alive = (Array.isArray(windows) ? windows : [])
          .filter(window => window && !(typeof window.isDestroyed === 'function' && window.isDestroyed()))
        owner = (typeof BrowserWindow.getFocusedWindow === 'function' ? BrowserWindow.getFocusedWindow() : undefined)
          ?? alive.find(window => typeof window.isVisible === 'function' && window.isVisible())
          ?? alive[0]
      } catch {
        owner = undefined
      }

      // 弹窗期间把 owner 提到最前，弹完立刻恢复，避免残留 always-on-top。
      let raised = false
      if (owner !== undefined) {
        try {
          if (typeof owner.show === 'function') owner.show()
          if (typeof owner.focus === 'function') owner.focus()
          if (typeof owner.moveTop === 'function') owner.moveTop()
          const already = typeof owner.isAlwaysOnTop === 'function' ? owner.isAlwaysOnTop() : false
          if (!already && typeof owner.setAlwaysOnTop === 'function') {
            owner.setAlwaysOnTop(true)
            raised = true
          }
        } catch {
          raised = false
        }
      }

      const options = {
        title: '选择要加入工作区的文件夹',
        properties: ['openDirectory', 'createDirectory'],
        buttonLabel: '加入工作区',
      }
      let result
      try {
        result = owner !== undefined
          ? await dialog.showOpenDialog(owner, options)
          : await dialog.showOpenDialog(options)
      } finally {
        if (raised && owner !== undefined) {
          try {
            owner.setAlwaysOnTop(false)
          } catch {
            /* 恢复失败只影响观感 */
          }
        }
      }

      if (result?.canceled === true || !Array.isArray(result?.filePaths) || result.filePaths.length === 0) {
        sendJson(res, 200, { ok: true, path: null })
        return
      }
      sendJson(res, 200, { ok: true, path: result.filePaths[0] })
    } catch (error) {
      log('warn', `原生目录选择失败：${messageOf(error)}`)
      sendJson(res, 500, { ok: false, error: messageOf(error) })
    }
  }

  // ── 挂载 ──────────────────────────────────────────────────────────────────────

  /**
   * 在所需服务就绪后挂载。`injected` 是 ctx.inject 的回调参数（ctx 代理）。
   * 缺少某个服务时只跳过对应能力，不让插件整体失败。
   */
  function mount(injected) {
    if (disposed || mounted) return
    mounted = true

    const tools = injected?.tools ?? service('tools')
    const systemPrompt = injected?.systemPrompt ?? service('systemPrompt')

    // 1) 工作区状态目录（含对现有工作区的迁移）
    try {
      ensureAll(true)
      log('info', `状态根目录：${store.rootDirectory()}`)
    } catch (error) {
      log('warn', `初始化状态目录失败：${messageOf(error)}`)
    }

    // 2) agent/created：登记可写根
    try {
      const off = ctx.on('agent/created', (payload) => {
        const agent = payload?.agent
        if (!agent) return
        agents.set(agent.session?.id ?? String(agent.id), agent)
        try {
          syncGrants(agent)
        } catch (error) {
          log('warn', `同步会话可写根失败：${messageOf(error)}`)
        }
      })
      if (typeof off === 'function') cleanups.push(off)
    } catch (error) {
      log('warn', `订阅 agent/created 失败：${messageOf(error)}`)
    }

    // 3) agent/disposed：清理授权
    try {
      const off = ctx.on('agent/disposed', (payload) => {
        const agent = payload?.agent
        const id = agent?.session?.id ?? (agent ? String(agent.id) : '')
        if (typeof id === 'string') {
          agents.delete(id)
          revokeGrants(id)
        }
      })
      if (typeof off === 'function') cleanups.push(off)
    } catch (error) {
      log('warn', `订阅 agent/disposed 失败：${messageOf(error)}`)
    }

    // 4) 系统提示段落
    if (systemPrompt && typeof systemPrompt.section === 'function') {
      try {
        const off = systemPrompt.section({
          name: 'multi-workspace',
          order: 15,
          interpolate: false,
          text: (context) => {
            try {
              const session = context?.agent?.session
              if (session === undefined || session === null) return ''
              return promptTextFor(session)
            } catch {
              return ''
            }
          },
        })
        if (typeof off === 'function') cleanups.push(off)
      } catch (error) {
        log('warn', `注册系统提示段落失败：${messageOf(error)}`)
      }
    }

    // 5) 工具
    if (tools && typeof tools.register === 'function') {
      try {
        const off = tools.register(buildToolDefinition())
        if (typeof off === 'function') cleanups.push(off)
        log('info', '已注册 workspace_folders 工具')
      } catch (error) {
        log('warn', `注册工具失败：${messageOf(error)}`)
      }
    }

    // 6) 已存在的活跃会话补一次授权（插件可能比会话晚挂上）
    try {
      const active = service('agents')
      const list = typeof active?.list === 'function' ? active.list() : []
      for (const agent of Array.isArray(list) ? list : []) {
        agents.set(agent.session?.id ?? String(agent.id), agent)
        syncGrants(agent)
      }
    } catch (error) {
      log('warn', `补齐已有会话授权失败：${messageOf(error)}`)
    }

    // 7) HTTP 路由（复用共享 webServer 挂载底座）
    const disposeRoutes = mountWebServerRoutes(
      ctx,
      [
        { kind: 'exact', path: STATE_PATH, handler: (req, res) => { void stateHandler(req, res) } },
        { kind: 'exact', path: FOLDERS_PATH, handler: (req, res) => { void foldersHandler(req, res) } },
        { kind: 'exact', path: PICK_PATH, handler: (req, res) => { void pickHandler(req, res) } },
      ],
      {
        log: {
          info: (msg) => log('info', msg),
          warn: (msg) => log('warn', msg),
        },
        maxAttempts: 20,
        intervalMs: 300,
        label: '多工作区面板端点',
      },
    )
    cleanups.push(disposeRoutes)
  }

  return {
    store,
    snapshot,
    stateOf,
    ensureAll,
    mount,
    enabled: configEnabled,
    dispose() {
      if (disposed) return
      disposed = true
      for (const cleanup of cleanups) {
        try {
          cleanup?.()
        } catch {
          /* 逐个回收，失败继续 */
        }
      }
      cleanups.length = 0
      for (const sessionId of [...grants.keys()]) revokeGrants(sessionId)
      agents.clear()
    },
  }
}
