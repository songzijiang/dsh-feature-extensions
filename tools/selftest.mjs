#!/usr/bin/env node
// dsh-feature-extensions —— 自测（不启动宿主、不开浏览器）
//
//   node tools/selftest.mjs
//
// 覆盖四层：
//   A. 清单与产物契约：dsh.client / exports["./client"] / ModuleLoader id / patch 行 / locale / icon
//   B. 客户端：假 window 里加载 lib/client.js，检查插件对象、开关归一化、按配置挂载子插件、
//      设置页渲染出七行开关
//   C. 宿主：临时 DSH_HOME 下 import index.js，用假 ctx 验证五个宿主子插件按开关挂载/卸载，
//      并用假 webServer 走一遍 GET/POST /api/dsh-feature-extensions/config
//   D. 状态文件：写入 / 回读格式
//
// 说明：react 与 react-dom/server 取自全局 npm 前缀（与 dsh-ui-scale 自测同一个约定）；
// 缺失时渲染类断言直接判失败，不让脚本"静默通过"。

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const clientPath = join(root, 'lib', 'client.js')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

// 宿主自测会真实写状态文件：先把 DSH_HOME 指到临时目录（必须在 import 之前）
const fakeHome = mkdtempSync(join(tmpdir(), 'dsfe-selftest-'))
process.env.DSH_HOME = fakeHome

let passed = 0
let failed = 0
const failedNames = []

function check(name, condition, detail) {
  if (condition) {
    passed += 1
    console.log(`  ok   ${name}`)
  } else {
    failed += 1
    failedNames.push(name)
    console.log(`  FAIL ${name}${detail === undefined ? '' : ` — ${detail}`}`)
  }
}

function section(title) {
  console.log(`\n${title}`)
}

function flush(ms = 25) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// ================================================================ A. 清单契约

section('A. 清单与产物契约')
const clientExportValue = pkg.exports?.['./client']
const clientExport = typeof clientExportValue === 'string' ? clientExportValue : clientExportValue?.default
check('包名 dsh-feature-extensions', pkg.name === 'dsh-feature-extensions', String(pkg.name))
check('dsh.client.platform 为 web', pkg.dsh?.client?.platform === 'web', JSON.stringify(pkg.dsh?.client))
check('exports["./client"] 指向存在的文件', typeof clientExport === 'string' && existsSync(join(root, clientExport)), String(clientExport))
check('dsh.bundle.patch 已声明且存在', pkg.dsh?.bundle?.patch === './cordis.patch.yml' && existsSync(join(root, 'cordis.patch.yml')))
check('locale/zh.json 与 locale/en.json 存在', existsSync(join(root, 'locale/zh.json')) && existsSync(join(root, 'locale/en.json')))
check('icon.svg 存在且小于 256KiB', existsSync(join(root, 'icon.svg')) && readFileSync(join(root, 'icon.svg')).length < 256 * 1024)
check('files 覆盖 lib/client.js 与 features 运行时代码', Array.isArray(pkg.files) && pkg.files.includes('lib/client.js') && pkg.files.some((f) => f.startsWith('features/')), JSON.stringify(pkg.files))

const patchText = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
check('patch 插入本包一行（id）', patchText.includes('- id: dsh-feature-extensions'))
check('patch 行按包名解析（name）', patchText.includes('name: dsh-feature-extensions'))

const zhLocale = JSON.parse(readFileSync(join(root, 'locale/zh.json'), 'utf8'))
check('中文 locale 有 meta.title', zhLocale.meta?.title === '功能拓展', JSON.stringify(zhLocale.meta?.title))

section('A2. 产物语法与自洽')
try {
  new vm.Script(readFileSync(clientPath, 'utf8'), { filename: clientPath })
  check('lib/client.js 编译通过', true)
} catch (error) {
  check('lib/client.js 编译通过', false, String(error.message).slice(0, 300))
}
const clientSource = readFileSync(clientPath, 'utf8')
const loaderId = (clientSource.match(/__ModuleLoader__\.load\(\{\s*\n?\s*id:\s*'([^']+)'/) ?? [])[1]
check('ModuleLoader id 等于包名', loaderId === pkg.name, `${loaderId} vs ${pkg.name}`)

// ================================================================ 浏览器垫片

const requireFromHere = createRequire(import.meta.url)
function resolveReactModules() {
  const candidates = []
  if (process.env.NPM_CONFIG_PREFIX) candidates.push(join(process.env.NPM_CONFIG_PREFIX, 'node_modules'))
  if (process.env.APPDATA) candidates.push(join(process.env.APPDATA, 'npm', 'node_modules'))
  if (process.env.NODE_PATH) candidates.push(...process.env.NODE_PATH.split(process.platform === 'win32' ? ';' : ':'))
  candidates.push('')
  for (const base of candidates) {
    try {
      const r = base ? requireFromHere(join(base, 'react')) : requireFromHere('react')
      const s = base ? requireFromHere(join(base, 'react-dom', 'server')) : requireFromHere('react-dom/server')
      const fn = s.renderToStaticMarkup ?? s.default?.renderToStaticMarkup
      if (typeof fn === 'function') return { react: r, renderToStaticMarkup: fn }
    } catch {
      /* try next */
    }
  }
  return { react: null, renderToStaticMarkup: null }
}
const { react, renderToStaticMarkup } = resolveReactModules()
check('react 与 react-dom/server 可用', typeof renderToStaticMarkup === 'function')
if (typeof renderToStaticMarkup !== 'function') {
  console.log('\n测试环境缺 react / react-dom/server，渲染类断言无法执行 —— 直接判失败。')
  process.exitCode = 1
  throw new Error('missing react')
}

const storage = new Map()
const hashListeners = []
let configResponse = { ok: true, enabled: {}, features: [], mounted: [] }
const fetchCalls = []

globalThis.window = {
  // 由 loadBundle 替换为捕获器
  __ModuleLoader__: { load() {} },
  localStorage: {
    getItem(key) {
      return storage.has(key) ? storage.get(key) : null
    },
    setItem(key, value) {
      storage.set(key, String(value))
    },
    removeItem(key) {
      storage.delete(key)
    },
  },
  addEventListener() {},
  removeEventListener() {},
  devicePixelRatio: 1,
  matchMedia() {
    return { matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }
  },
  requestAnimationFrame(callback) {
    return setTimeout(callback, 16)
  },
  cancelAnimationFrame(id) {
    clearTimeout(id)
  },
  fetch(url, options) {
    fetchCalls.push({ url, options })
    return Promise.resolve({
      ok: true,
      status: 200,
      json() {
        return Promise.resolve(configResponse)
      },
    })
  },
}

function fakeElement(tagName) {
  return {
    tagName,
    id: '',
    textContent: '',
    style: {},
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {},
    removeAttribute() {},
    appendChild() {},
    removeChild() {},
    addEventListener() {},
    removeEventListener() {},
    querySelector() {
      return null
    },
    querySelectorAll() {
      return []
    },
    getBoundingClientRect() {
      return { width: 800, height: 600, top: 0, left: 0 }
    },
    getContext() {
      return {
        clearRect() {},
        fillRect() {},
        beginPath() {},
        arc() {},
        fill() {},
        stroke() {},
        moveTo() {},
        lineTo() {},
        save() {},
        restore() {},
        setTransform() {},
        createLinearGradient() {
          return { addColorStop() {} }
        },
        getImageData() {
          return { data: [] }
        },
        measureText() {
          return { width: 10 }
        },
      }
    },
    focus() {},
    blur() {},
  }
}

globalThis.document = {
  visibilityState: 'visible',
  documentElement: { style: {}, appendChild() {}, setAttribute() {} },
  head: { appendChild() {}, removeChild() {} },
  body: { appendChild() {}, removeChild() {}, style: {} },
  createElement: fakeElement,
  createElementNS(_ns, tag) {
    return fakeElement(tag)
  },
  createTextNode(text) {
    return { textContent: text }
  },
  getElementById() {
    return null
  },
  querySelector() {
    return null
  },
  querySelectorAll() {
    return []
  },
  addEventListener(event, listener) {
    hashListeners.push({ event, listener })
  },
  removeEventListener(event, listener) {
    const at = hashListeners.findIndex((item) => item.event === event && item.listener === listener)
    if (at >= 0) hashListeners.splice(at, 1)
  },
}

// 其它浏览器全局：这些功能的客户端半边在模块体内会碰到
globalThis.requestAnimationFrame = window.requestAnimationFrame
globalThis.cancelAnimationFrame = window.cancelAnimationFrame
globalThis.devicePixelRatio = 1
globalThis.matchMedia = window.matchMedia
globalThis.HTMLCanvasElement = function HTMLCanvasElement() {}
globalThis.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function requireShim(name) {
  if (name === 'react') return react
  if (name === 'react-dom/client') {
    return { createRoot: () => ({ render() {}, unmount() {} }) }
  }
  if (name === 'react-dom') return { createPortal: (node) => node }
  throw new Error(`unexpected require: ${name}`)
}

// ================================================================ B. 客户端加载

section('B. 客户端 bundle')
let loaded = null
globalThis.window.__ModuleLoader__ = {
  load(definition) {
    loaded = definition
  },
}
await import(pathToFileURL(clientPath).href + `?t=${Date.now()}`)
check('bundle 调用 __ModuleLoader__.load', loaded !== null)
check('注册 id 为包名', loaded?.id === pkg.name, String(loaded?.id))

let clientModule = null
try {
  clientModule = loaded.factory(requireShim)
  check('factory 返回插件对象', clientModule !== null && typeof clientModule === 'object')
} catch (error) {
  check('factory 返回插件对象', false, String(error.message).slice(0, 400))
  throw error
}

check('插件名 dsh-feature-extensions', clientModule.name === 'dsh-feature-extensions', String(clientModule.name))
check('inject 声明 slots', Array.isArray(clientModule.inject) && clientModule.inject.includes('slots'))
check('apply 是函数', typeof clientModule.apply === 'function')
check('版本探针写入 window.__DSFE_REV__', typeof window.__DSFE_REV__ === 'string', String(window.__DSFE_REV__))

const internals = clientModule.internals ?? {}
check('catalog 含七个功能', Array.isArray(internals.catalog) && internals.catalog.length === 7, String(internals.catalog?.length))
const catalogIds = (internals.catalog ?? []).map((feature) => feature.id)
check(
  '七个功能 id 齐全',
  JSON.stringify(catalogIds) ===
    JSON.stringify(['active-sessions', 'ui-scale', 'status-effects', 'deepseek-usage', 'ai-approval', 'multi-workspace', 'tool-gate']),
  JSON.stringify(catalogIds),
)

section('B2. 开关归一化')
const normalized = internals.normalizeEnabled({ enabled: { 'tool-gate': false, 'ui-scale': true } })
check('显式 false 被保留', normalized['tool-gate'] === false)
check('缺省视为开启', normalized['active-sessions'] === true && normalized['multi-workspace'] === true)
const fromGarbage = internals.normalizeEnabled({ enabled: { 'tool-gate': 'no' } })
check('非布尔值回落开启', fromGarbage['tool-gate'] === true)
check('空输入全部开启', Object.values(internals.normalizeEnabled(undefined)).every((value) => value === true))

section('B3. 各功能客户端工厂可实例化')
let instantiated = 0
for (const id of catalogIds) {
  if (id === 'ai-approval') continue // 纯宿主功能，没有客户端半边
  let plugin = null
  try {
    plugin = internals.pluginOf(id)
  } catch (error) {
    console.log(`       (${id} 实例化抛错：${String(error.message).slice(0, 160)})`)
  }
  const ok = plugin !== null && typeof plugin.apply === 'function'
  if (ok) instantiated += 1
  check(`  ${id} 返回 { apply }`, ok, plugin === null ? 'null' : typeof plugin)
}
check('六个界面半边全部实例化成功', instantiated === 6, String(instantiated))
{
  const activeSessions = internals.pluginOf('active-sessions')
  const inject = activeSessions?.inject ?? []
  check(
    'active-sessions 同时注入 uiSession 与 uiSession.sessionStatus',
    inject.includes('uiSession') && inject.includes('uiSession.sessionStatus'),
    JSON.stringify(inject),
  )
}

// ================================================================ C. apply(ctx) 挂载

section('C. apply(ctx) 按开关挂载')
function makeClientCtx() {
  const mounted = []
  const disposed = []
  const injected = []
  const registered = []
  const effects = []
  const ctx = {
    plugin(plugin) {
      mounted.push(plugin.name)
      return {
        dispose() {
          disposed.push(plugin.name)
          return Promise.resolve()
        },
      }
    },
    slots: {
      inject(name, callback) {
        injected.push(name)
        const dispose = callback()
        if (typeof dispose === 'function') effects.push(dispose)
      },
      register(descriptor) {
        registered.push(descriptor)
        return () => {}
      },
    },
    effect(callback) {
      const dispose = callback()
      if (typeof dispose === 'function') effects.push(dispose)
    },
  }
  return { ctx, mounted, disposed, injected, registered, effects }
}

storage.clear()
storage.set('dsh-feature-extensions:enabled', JSON.stringify({ 'tool-gate': false, 'ui-scale': false }))
configResponse = { ok: true, enabled: { 'tool-gate': false, 'ui-scale': false }, features: [], mounted: [] }
fetchCalls.length = 0

const clientRun = makeClientCtx()
clientModule.apply(clientRun.ctx)
check('有缓存时立即按缓存挂载（4 个，tool-gate/ui-scale 关）', clientRun.mounted.length === 4, JSON.stringify(clientRun.mounted))
check('关掉的功能不出现在挂载列表', !clientRun.mounted.some((name) => name.endsWith(':tool-gate') || name.endsWith(':ui-scale')), JSON.stringify(clientRun.mounted))
check('注册了设置页签', clientRun.injected.includes('settings.section'), JSON.stringify(clientRun.injected))
check('注册了设置页签图标', clientRun.injected.includes('settings.section.icon'), JSON.stringify(clientRun.injected))
check('页签 id 为 feature-extensions', clientRun.registered.some((descriptor) => descriptor.name === 'settings.section' && descriptor.id === 'feature-extensions'))
check('页签标题为「功能拓展」', clientRun.registered.some((descriptor) => descriptor.name === 'settings.section' && descriptor.label?.() === '功能拓展'))

await flush(60)
check('拉取了一次配置', fetchCalls.some((call) => String(call.url).includes('/api/dsh-feature-extensions/config')), JSON.stringify(fetchCalls.map((call) => call.url)))
check('配置来源标记为 api', internals.state.source === 'api', internals.state.source)
check('state.enabled 与宿主一致', internals.state.enabled['tool-gate'] === false && internals.state.enabled['active-sessions'] === true)

// 宿主把 ui-scale 打开：轮询/刷新后应以新配置挂回来
configResponse = { ok: true, enabled: { 'tool-gate': false, 'ui-scale': true }, features: [], mounted: [] }
await internals.refresh()
internals.reconcile()
check('新配置里打开的功能被挂回', clientRun.mounted.some((name) => name.endsWith(':ui-scale')), JSON.stringify(clientRun.mounted))

// 卸载：子插件全部 dispose，轮询停止
for (const dispose of clientRun.effects) dispose()
check('卸载时撤掉所有子插件', clientRun.disposed.length >= clientRun.mounted.length, `${clientRun.disposed.length} / ${clientRun.mounted.length}`)

// ================================================================ D. 设置页

section('D. 设置页渲染')
internals.state.enabled = internals.normalizeEnabled({ enabled: { 'tool-gate': false } })
internals.state.source = 'api'
internals.state.reachable = true
internals.state.mounted = ['status-effects']
let html = ''
try {
  html = renderToStaticMarkup(react.createElement(internals.SettingsSection))
  check('设置页渲染成功', html.length > 0)
} catch (error) {
  check('设置页渲染成功', false, String(error.message).slice(0, 300))
}
if (html !== '') {
  for (const title of ['运行中会话', '界面缩放', '状态动效', '用量与花费', 'AI 审批', '多文件夹工作区', '工具披露']) {
    check(`  设置页出现「${title}」`, html.includes(title))
  }
  const switchCount = (html.match(/role="switch"/g) ?? []).length
  check('七个开关', switchCount === 7, String(switchCount))
  check('关闭的功能 aria-checked=false', html.includes('aria-checked="false"'))
  check('开启的功能 aria-checked=true', html.includes('aria-checked="true"'))
  check('渲染出状态徽标（已开启/已关闭）', html.includes('已开启') && html.includes('已关闭'))
  check('未暴露宿主内部接口路径', !html.includes('/api/dsh-feature-extensions/config'))
}

// ================================================================ E. 宿主

section('E. 宿主：子插件挂载与设置页数据面')

function makeHostCtx() {
  const plugins = []
  const effects = []
  const routes = []
  const disposed = []
  const webServer = {
    register({ path, handler }) {
      const record = { path, handler, disposed: false }
      routes.push(record)
      return () => {
        record.disposed = true
      }
    },
  }
  const ctx = {
    logger: { info() {}, warn() {} },
    plugin(plugin, config) {
      const record = { name: plugin.name, config }
      plugins.push(record)
      return {
        dispose() {
          record.disposed = true
          disposed.push(record.name)
          return Promise.resolve()
        },
      }
    },
    effect(callback) {
      const dispose = callback()
      if (typeof dispose === 'function') effects.push(dispose)
    },
    get(name) {
      return name === 'webServer' ? webServer : undefined
    },
    inject(names, callback) {
      if (names.includes('webServer')) callback({ webServer })
    },
  }
  return { ctx, plugins, routes, effects, disposed, webServer }
}

const host = await import(pathToFileURL(join(root, 'index.js')).href)
check('宿主导出 name', host.name === 'dsh-feature-extensions', String(host.name))
check('宿主导出 apply', typeof host.apply === 'function')

const hostRun = makeHostCtx()
host.apply(hostRun.ctx, { enabled: true, features: { 'tool-gate': { config: { sticky: true } } } })
await flush(60)
check('默认挂载五个宿主功能', hostRun.plugins.length === 5, JSON.stringify(hostRun.plugins.map((record) => record.name)))
check(
  '宿主功能名带 feature: 前缀',
  hostRun.plugins.every((record) => String(record.name).startsWith('feature:')),
  JSON.stringify(hostRun.plugins.map((record) => record.name)),
)
const toolGateRecord = hostRun.plugins.find((record) => record.name === 'feature:tool-gate')
check('tool-gate 收到细项配置', toolGateRecord?.config?.sticky === true, JSON.stringify(toolGateRecord?.config))
const route = hostRun.routes.find((item) => item.path === '/api/dsh-feature-extensions/config')
check('注册了设置页数据面路由', route !== undefined, JSON.stringify(hostRun.routes.map((item) => item.path)))

function makeRes() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) {
      this.headers[name] = value
    },
    end(body) {
      this.body = body ?? ''
    },
  }
}

function makeReq(method, payload, extra = {}) {
  const req = Readable.from(payload === undefined ? [] : [Buffer.from(JSON.stringify(payload))])
  req.method = method
  req.url = '/api/dsh-feature-extensions/config'
  req.socket = extra.socket ?? { remoteAddress: '127.0.0.1' }
  req.headers = {
    host: '127.0.0.1:3000',
    ...(payload !== undefined ? { 'content-type': 'application/json' } : {}),
    ...(extra.headers ?? {}),
  }
  return req
}

const getRes = makeRes()
await route.handler(makeReq('GET'), getRes)
const getPayload = JSON.parse(getRes.body || '{}')
check('GET 返回 200', getRes.statusCode === 200, String(getRes.statusCode))
check('GET 带七个功能清单', Array.isArray(getPayload.features) && getPayload.features.length === 7, JSON.stringify(getPayload.features?.length))
check('GET 的 enabled 是完整七项', Object.keys(getPayload.enabled ?? {}).length === 7, JSON.stringify(getPayload.enabled))
check('GET 的 mounted 列出已挂宿主功能', Array.isArray(getPayload.mounted) && getPayload.mounted.length === 5, JSON.stringify(getPayload.mounted))

const postRes = makeRes()
await route.handler(makeReq('POST', { id: 'tool-gate', enabled: false }), postRes)
const postPayload = JSON.parse(postRes.body || '{}')
check('POST 返回 200', postRes.statusCode === 200, String(postRes.statusCode))
check('POST 后 tool-gate 为关', postPayload.enabled?.['tool-gate'] === false, JSON.stringify(postPayload.enabled?.['tool-gate']))
check('POST 后 mounted 里没有 tool-gate', !(postPayload.mounted ?? []).includes('tool-gate'), JSON.stringify(postPayload.mounted))
await flush(40)
check('POST 后宿主侧真的 dispose 了 tool-gate', hostRun.disposed.includes('feature:tool-gate'), JSON.stringify(hostRun.disposed))

section('E1. 安全守卫（Loopback / CSRF / 白名单校验）')
const remoteRes = makeRes()
await route.handler(makeReq('GET', undefined, { socket: { remoteAddress: '192.168.1.50' } }), remoteRes)
check('非 loopback 请求被拒绝（403）', remoteRes.statusCode === 403, String(remoteRes.statusCode))

const csrfRes = makeRes()
await route.handler(makeReq('POST', { id: 'tool-gate', enabled: true }, { headers: { origin: 'https://evil.example' } }), csrfRes)
check('跨站 Origin 写请求被拒绝（403）', csrfRes.statusCode === 403, String(csrfRes.statusCode))

const protoRes = makeRes()
await route.handler(makeReq('POST', { id: '__proto__', enabled: true }), protoRes)
check('非法功能 id / 原型污染尝试被拒绝（400）', protoRes.statusCode === 400, String(protoRes.statusCode))

section('E2. 状态文件')
const stateFile = join(fakeHome, 'feature-extensions.json')
check('状态文件已落盘', existsSync(stateFile), stateFile)
const stateJson = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {}
check('状态文件带 version', stateJson.version === 1, String(stateJson.version))
check('状态文件准确记录 tool-gate=关', stateJson.enabled?.['tool-gate'] === false, JSON.stringify(stateJson.enabled))

const postBackRes = makeRes()
await route.handler(makeReq('POST', { id: 'tool-gate', enabled: true }), postBackRes)
await flush(40)
const backPayload = JSON.parse(postBackRes.body || '{}')
check('开回来之后 mounted 重新包含 tool-gate', (backPayload.mounted ?? []).includes('tool-gate'), JSON.stringify(backPayload.mounted))

const badRes = makeRes()
await route.handler(makeReq('POST', { nothing: true }), badRes)
check('非法 POST 返回 400', badRes.statusCode === 400, String(badRes.statusCode))

const methodRes = makeRes()
await route.handler(makeReq('DELETE'), methodRes)
check('不支持的方法返回 405', methodRes.statusCode === 405, String(methodRes.statusCode))

section('E3. 重启后按状态文件恢复')
const restartRun = makeHostCtx()
host.apply(restartRun.ctx, { enabled: true })
await flush(60)
check('重启后仍挂载五个宿主功能', restartRun.plugins.length === 5, JSON.stringify(restartRun.plugins.map((record) => record.name)))

section('E4. 总开关')
const offRun = makeHostCtx()
host.apply(offRun.ctx, { enabled: false })
await flush(40)
check('总开关关闭时不挂子插件', offRun.plugins.length === 0, JSON.stringify(offRun.plugins))
check('总开关关闭时不注册路由', offRun.routes.length === 0, JSON.stringify(offRun.routes))

// ================================================================ F. 运行中会话 → 工作区联动

section('F. 点击运行中会话：工作区只联动选中，不滚动列表')
const activeBody = readFileSync(join(root, 'features', 'active-sessions', 'client.body.js'), 'utf8')
const revealFrom = activeBody.indexOf('/** 官方工作区列表给每一行留的稳定标记')
const revealTo = activeBody.indexOf('/** 等 React 提交完再动 DOM')
check('可截取 reveal 相关函数用于回归测试', revealFrom >= 0 && revealTo > revealFrom)
const revealApi = vm.runInNewContext(
  `${activeBody.slice(revealFrom, revealTo)}\n;({ revealSessionRow, revealAfterGroup })`,
  { SLOT_SELECTOR: '[data-slot="sidebar.workspaces"]' },
)

function makeRevealDoc(rows) {
  return {
    querySelector(selector) {
      return selector === '[data-slot="sidebar.workspaces"]' ? { querySelectorAll: () => rows } : null
    },
  }
}
function revealRow(key, options = {}) {
  const row = {
    key,
    expanded: options.expanded,
    scrollCount: 0,
    getAttribute(name) {
      if (name === 'data-row-key') return key
      if (name === 'aria-expanded') return row.expanded === undefined ? null : String(row.expanded)
      return null
    },
    click() {
      if (options.onClick) options.onClick()
    },
    scrollIntoView() {
      row.scrollCount += 1
    },
  }
  return row
}

{
  const existing = revealRow('session:s1')
  const handled = revealApi.revealSessionRow(makeRevealDoc([existing]), 'ws1', 's1', () => {})
  check('会话行已在 DOM：识别到它', handled === true)
  check('会话行已在 DOM：不调用 scrollIntoView', existing.scrollCount === 0, String(existing.scrollCount))
}

{
  const rows = []
  const scheduled = []
  const group = revealRow('workspace:ws1', {
    expanded: false,
    onClick() {
      group.expanded = true
      rows.push(revealRow('session:s2'))
    },
  })
  rows.push(group)
  const doc = makeRevealDoc(rows)
  const handled = revealApi.revealSessionRow(doc, 'ws1', 's2', (fn) => scheduled.push(fn))
  check('分组折叠：点击分组展开', group.expanded === true)
  check('分组折叠：等一帧再复查', scheduled.length === 1, String(scheduled.length))
  check('分组折叠：展开阶段不滚动', rows.every((row) => row.scrollCount === 0))
  for (const fn of scheduled.splice(0)) fn()
  check('分组折叠：复查时会话行已露出', rows.some((row) => row.key === 'session:s2'))
  check('分组折叠：复查后也不调用 scrollIntoView', rows.every((row) => row.scrollCount === 0))
  check('分组折叠：返回已处理', handled === true)
}

{
  const rows = []
  const scheduled = []
  let overflowClicked = 0
  rows.push(revealRow('workspace:ws1', { expanded: true }))
  rows.push(
    revealRow('overflow:ws1', {
      onClick() {
        overflowClicked += 1
        rows.push(revealRow('session:s3'))
      },
    }),
  )
  const handled = revealApi.revealSessionRow(makeRevealDoc(rows), 'ws1', 's3', (fn) => scheduled.push(fn))
  check('超出限额：点开「其余 N 个」', overflowClicked === 1, String(overflowClicked))
  check('超出限额：会话行露出但不滚动', rows.some((row) => row.key === 'session:s3') && rows.every((row) => row.scrollCount === 0))
  check('超出限额：不需要再排程', scheduled.length === 0 && handled === true)
}

{
  const rows = []
  const scheduled = []
  let overflowClicked = 0
  const group = revealRow('workspace:ws1', {
    expanded: false,
    onClick() {
      group.expanded = true
      rows.push(
        revealRow('overflow:ws1', {
          onClick() {
            overflowClicked += 1
            rows.push(revealRow('session:s4'))
          },
        }),
      )
    },
  })
  rows.push(group)
  const handled = revealApi.revealSessionRow(makeRevealDoc(rows), 'ws1', 's4', (fn) => scheduled.push(fn))
  check('分组折叠且超出限额：先点开分组', handled === true && group.expanded === true && group.getAttribute('aria-expanded') === 'true')
  check('分组折叠且超出限额：复查前不碰限额按钮', overflowClicked === 0 && scheduled.length === 1)
  for (const fn of scheduled.splice(0)) fn()
  check('分组折叠且超出限额：复查后点开「其余 N 个」', overflowClicked === 1, String(overflowClicked))
  check(
    '分组折叠且超出限额：目标行露出且全程不滚动',
    rows.some((row) => row.key === 'session:s4') && rows.every((row) => row.scrollCount === 0),
  )
}

{
  const rows = []
  let groupClicks = 0
  const group = revealRow('workspace:ws1', {
    expanded: true,
    onClick() {
      groupClicks += 1
    },
  })
  rows.push(group)
  const handled = revealApi.revealSessionRow(makeRevealDoc(rows), 'ws1', 'missing-session', () => {})
  check('分组已展开但找不到会话行：不重复点分组（不会误折叠）', groupClicks === 0 && handled === false)
}

// ================================================================ 结论

console.log(`\n已通过 ${passed} 项，失败 ${failed} 项`)
if (failed > 0) console.log('失败项：' + failedNames.join('、'))
try {
  rmSync(fakeHome, { recursive: true, force: true })
} catch {
  /* ignore */
}
process.exit(failed > 0 ? 1 : 0)
