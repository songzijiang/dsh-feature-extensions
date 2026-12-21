#!/usr/bin/env node
// dsh-tool-gate 兼容自测（不启动 DSH、不写用户文件）
//
//   node tools/tool-gate-selftest.mjs
//
// 覆盖：
//   - DSH <= 0.2 的 ctx.tools.schemas() 兼容路径
//   - DSH >= 0.3 的 ctx.tools.getAll() 路径（未按 agent 限制过滤的全景目录）
//   - getAll() 的定义裁剪（不把 execute/guidance 算进 schema 体积）
//   - 初始 deny、关键词激活、guard、控制工具申请、重复 recompute 幂等

import {
  BUILTIN_TOOLS,
  CONTROL_TOOL,
  createGate,
  readToolCatalog,
} from '../features/tool-gate/lib/gate.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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

/** Minimal Host ctx whose service can emulate either DSH registry generation. */
function makeHost(mode) {
  const definitions = new Map()
  const handlers = new Map()
  const restrictions = new Map()
  const guards = []
  let schemaCalls = 0

  function emit(event, payload) {
    for (const handler of handlers.get(event) ?? []) handler(payload)
  }

  const service = {
    register(definition) {
      definitions.set(definition.name, definition)
      emit('tools/change')
      return () => {
        definitions.delete(definition.name)
        emit('tools/change')
      }
    },
    guard(fn) {
      guards.push(fn)
      return () => {}
    },
  }

  if (mode === 'legacy') {
    service.schemas = () => {
      schemaCalls += 1
      return [...definitions.values()].map(({ name, description, parameters, deferLoading }) => ({
        name,
        description,
        parameters,
        ...deferLoading === true ? { deferLoading } : {},
      }))
    }
  } else {
    service.getAll = (scope) => {
      let list = [...definitions.values()]
      if (scope !== undefined) {
        const calls = restrictions.get(scope) ?? []
        const denied = new Set(calls.filter(call => !call.lifted).flatMap(call => call.deny))
        list = list.filter(definition => !denied.has(definition.name))
      }
      return list
    }
  }

  const ctx = {
    tools: service,
    get(name) {
      if (name === 'agents') return { list: () => [] }
      if (name === 'tools') return service
      return undefined
    },
    on(event, handler) {
      const list = handlers.get(event) ?? []
      list.push(handler)
      handlers.set(event, list)
      return () => {
        const index = list.indexOf(handler)
        if (index >= 0) list.splice(index, 1)
      }
    },
    effect(fn) {
      const dispose = fn()
      return typeof dispose === 'function' ? dispose : () => {}
    },
    logger: { info() {}, warn() {} },
  }

  function makeAgent(id) {
    const scopedTools = {
      restrict(filter) {
        const call = { deny: [...(filter.deny ?? [])], lifted: false }
        const calls = restrictions.get(agent) ?? []
        calls.push(call)
        restrictions.set(agent, calls)
        emit('tools/change')
        return () => {
          call.lifted = true
        }
      },
    }
    const agentCtx = {
      get(name) {
        return name === 'tools' ? scopedTools : undefined
      },
      effect(fn) {
        const dispose = fn()
        return typeof dispose === 'function' ? dispose : () => {}
      },
    }
    const agent = {
      id,
      session: { id, deriveMessages: () => [] },
      inbox: { nextTurn: [], nextStep: [] },
      ctx: agentCtx,
    }
    return agent
  }

  return {
    ctx,
    service,
    definitions,
    restrictions,
    guards,
    makeAgent,
    emit,
    schemaCalls: () => schemaCalls,
  }
}

function demoDefinitions() {
  return [
    { name: 'read', description: 'Read a file.', parameters: { type: 'object', properties: {} } },
    {
      name: 'mcp__demo__search',
      description: 'Search the demo service.',
      parameters: { type: 'object', properties: { q: { type: 'string' } } },
      execute: async () => 'search',
    },
    {
      name: 'mcp__demo__read',
      description: 'Read one demo record.',
      parameters: { type: 'object', properties: { id: { type: 'string' } } },
    },
    {
      name: 'mcp__demo__write',
      description: 'Write a demo record.',
      parameters: { type: 'object', properties: {} },
      guidance: { text: 'x'.repeat(50000), order: 'tools' },
    },
  ]
}

function demoRules() {
  return {
    always: [],
    never: [],
    strict: [],
    rules: [
      {
        name: 'demo 读取',
        keywords: ['演示读取'],
        match: ['mcp__demo__search', 'mcp__demo__read'],
        allow: [],
        desc: '搜索和读取演示服务',
      },
      {
        name: 'demo 写入',
        keywords: ['演示写入'],
        match: ['mcp__demo__write'],
        allow: [],
        desc: '写入演示服务',
      },
    ],
  }
}

const baseConfig = (mode) => ({
  watch: false,
  diagnostics: false,
  rules: demoRules(),
  rulesPath: `tool-gate-selftest-${mode}.md`,
})

section('A. 工具目录读取（DSH 旧/新 API）')
{
  const legacy = makeHost('legacy')
  for (const definition of demoDefinitions()) legacy.definitions.set(definition.name, definition)
  const legacyCatalog = readToolCatalog(legacy.service)
  check('旧版 schemas() 可读取目录', legacyCatalog.map(tool => tool.name).join(',') === 'read,mcp__demo__search,mcp__demo__read,mcp__demo__write', JSON.stringify(legacyCatalog.map(tool => tool.name)))

  const modern = makeHost('modern')
  for (const definition of demoDefinitions()) modern.definitions.set(definition.name, definition)
  const modernCatalog = readToolCatalog(modern.service)
  check('新版 getAll() 可读取目录', modernCatalog.length === 4 && modernCatalog.some(tool => tool.name === 'mcp__demo__write'), JSON.stringify(modernCatalog))
  const expectedWriteChars = JSON.stringify({
    name: 'mcp__demo__write',
    description: 'Write a demo record.',
    parameters: { type: 'object', properties: {} },
  }).length
  const writeEntry = modernCatalog.find(tool => tool.name === 'mcp__demo__write')
  check('新版定义只按模型可见 schema 计体积（不含 guidance/execute）', writeEntry?.chars === expectedWriteChars, `${writeEntry?.chars} != ${expectedWriteChars}`)
  check('未知工具服务安全返回空目录', readToolCatalog({})?.length === 0)
  const unavailable = { getAll() { throw new Error('TOOL_REGISTRY_UNAVAILABLE') } }
  check('getAll() 根尚未挂载时安全返回空目录', readToolCatalog(unavailable).length === 0)
}

section('B. DSH 0.3：getAll 目录、deny、guard 与激活')
{
  const host = makeHost('modern')
  for (const definition of demoDefinitions()) host.definitions.set(definition.name, definition)
  const gate = createGate(host.ctx, baseConfig('modern'))
  const agent = host.makeAgent('selftest-agent')
  gate.attach(agent)

  const tools = gate.listTools()
  check('listTools 展示完整目录并包含控制工具', tools.length === 5 && tools.some(tool => tool.name === CONTROL_TOOL) && tools.some(tool => tool.name === 'mcp__demo__write'), JSON.stringify(tools.map(tool => tool.name)))
  check('控制工具保持系统默认常驻', tools.find(tool => tool.name === CONTROL_TOOL)?.mode === 'always' && tools.find(tool => tool.name === CONTROL_TOOL)?.source === 'builtin')
  check('内置 read 保持系统默认常驻', tools.find(tool => tool.name === 'read')?.mode === 'always' && tools.find(tool => tool.name === 'read')?.source === 'builtin')
  check('未激活规则工具为 progressive', tools.find(tool => tool.name === 'mcp__demo__search')?.mode === 'progressive' && tools.find(tool => tool.name === 'mcp__demo__search')?.group === 'demo 读取', JSON.stringify(tools.find(tool => tool.name === 'mcp__demo__search')))
  const groups = gate.listGroups()
  check('分组视图统计到真实工具数', groups.find(group => group.name === 'demo 读取')?.toolCount === 2, JSON.stringify(groups.find(group => group.name === 'demo 读取')))

  const calls = host.restrictions.get(agent) ?? []
  const first = calls[0]
  check('首次 attach 对未激活组工具下发 deny', first?.deny.join(',') === 'mcp__demo__read,mcp__demo__search,mcp__demo__write', JSON.stringify(first?.deny))
  check('deny 不包含控制工具或内置 read', !first?.deny.includes(CONTROL_TOOL) && !first?.deny.includes('read'), JSON.stringify(first?.deny))
  check('guard 拒绝未激活工具执行', typeof host.guards[0]?.({ name: 'mcp__demo__search', agent }) === 'string')
  check('guard 放行内置 read', host.guards[0]?.({ name: 'read', agent }) === undefined)

  gate.recompute(agent)
  check('重复 recompute 不丢失因 restrict 隐藏的工具', host.restrictions.get(agent)?.length === 1 && gate.snapshot()[0]?.deny?.split('\n').length === 3, JSON.stringify(gate.snapshot()))
  check('会话快照统计实际注入工具', gate.gateSessions()[agent.id]?.count === 2, JSON.stringify(gate.gateSessions()))

  agent.inbox.nextTurn = [{ role: 'user', content: [{ type: 'text', text: '请演示读取搜索' }] }]
  host.emit('agent/inbox/inserted', { agent })
  const afterRead = host.restrictions.get(agent) ?? []
  check('关键词命中后重算 deny 仅保留未激活写入', afterRead.length === 2 && afterRead[1]?.deny.join(',') === 'mcp__demo__write', JSON.stringify(afterRead.map(call => ({ deny: call.deny, lifted: call.lifted }))))
  check('旧 restrict 被正确释放', afterRead[0]?.lifted === true)
  check('读取组工具激活后 guard 放行', host.guards[0]?.({ name: 'mcp__demo__search', agent }) === undefined)
  check('写入组仍未激活 guard 继续拒绝', typeof host.guards[0]?.({ name: 'mcp__demo__write', agent }) === 'string')

  const control = host.definitions.get(CONTROL_TOOL)
  const enabled = await control?.execute({ groups: ['demo 写入'], inspect: false }, { agent })
  check('控制工具可申请启用写入组', enabled?.enabled?.includes('demo 写入') === true, JSON.stringify(enabled))
  const afterBoth = host.restrictions.get(agent) ?? []
  check('全部组激活后释放最后一条 restrict 且不再新增', afterBoth.length === 2 && afterBoth[1]?.lifted === true, JSON.stringify(afterBoth.map(call => ({ deny: call.deny, lifted: call.lifted }))))
  gate.stopWatching()
}

section('C. DSH <= 0.2：schemas() 回退兼容')
{
  const host = makeHost('legacy')
  for (const definition of demoDefinitions()) host.definitions.set(definition.name, definition)
  const gate = createGate(host.ctx, baseConfig('legacy'))
  const agent = host.makeAgent('legacy-agent')
  gate.attach(agent)
  check('旧 API 下 listTools 同样可见', gate.listTools().length === 5 && host.schemaCalls() > 0)
  const first = host.restrictions.get(agent)?.[0]
  check('旧 API 下仍能计算 deny', first?.deny.join(',') === 'mcp__demo__read,mcp__demo__search,mcp__demo__write', JSON.stringify(first?.deny))
  gate.stopWatching()
}

section('D. 内置工具清单健全性')
check('BUILTIN_TOOLS 含仍常驻的核心工具', ['read', 'write', 'pwsh', 'web_fetch', 'todo_write'].every(name => BUILTIN_TOOLS.includes(name)), JSON.stringify(BUILTIN_TOOLS))

section('E. 规则读取失败保护与 allow 子集')
{
  const dir = mkdtempSync(join(tmpdir(), 'dsh-tool-gate-readerr-'))
  try {
    const host = makeHost('modern')
    for (const definition of demoDefinitions()) host.definitions.set(definition.name, definition)
    // 把 rulesPath 指向一个目录：loadRules 读它必抛 EISDIR（非 ENOENT），
    // 此时 loaded.markdown 为空但绝不能允许任何“读改写”把原规则清掉。
    const gate = createGate(host.ctx, { watch: false, diagnostics: false, rulesPath: dir })
    const saved = gate.saveGroup('新组', { match: ['mcp__demo__write'], keywords: ['写'], allow: [], desc: '' })
    check('规则读取失败时拒绝保存分组', saved.ok === false, JSON.stringify(saved))
    const assigned = gate.assignTool('mcp__demo__write', 'demo 读取')
    check('规则读取失败时拒绝改归组', assigned.ok === false, JSON.stringify(assigned))
    const written = gate.writeRules('## always\nmcp__demo__write\n')
    check('规则读取失败时拒绝整份改写', written.ok === false, JSON.stringify(written))
    gate.stopWatching()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }

  const host = makeHost('modern')
  for (const definition of demoDefinitions()) host.definitions.set(definition.name, definition)
  const rules = demoRules()
  rules.rules[0].allow = ['mcp__demo__read']
  const gate = createGate(host.ctx, { ...baseConfig('allow-subset'), rules })
  const agent = host.makeAgent('allow-agent')
  gate.attach(agent)
  const control = host.definitions.get(CONTROL_TOOL)
  const result = await control.execute({ groups: ['demo 读取'], inspect: true }, { agent })
  check('allow 子集：inspect 只列出真正会被放行的工具',
    JSON.stringify(result.tools) === '["mcp__demo__read"]', JSON.stringify(result.tools))
  const desc = host.definitions.get(CONTROL_TOOL)?.description || ''
  check('allow 子集：能力目录按实际放行数计数（不是 match 全长）',
    desc.includes('demo 读取（1 个工具）'), desc.split('\n').slice(0, 12).join(' | '))
  gate.stopWatching()
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) {
  console.error(`失败：${failedNames.join('；')}`)
  process.exitCode = 1
}
