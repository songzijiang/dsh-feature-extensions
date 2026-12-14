// dsh-feature-extensions — 客户端 bundle 构建
//
// 把所有功能的客户端半边 + 合成外壳拼成**唯一**的浏览器产物 lib/client.js：
//
//   window.__ModuleLoader__.load({
//     id: 'dsh-feature-extensions',
//     factory(require) {
//       function createActiveSessions(require) { ... }   ← features/active-sessions/client.body.js
//       ...
//       function buildPlugin(require, catalog, factories) { ... }  ← lib/shell.body.js
//       return buildPlugin(require, CATALOG, FACTORIES)
//     },
//   })
//
// 为什么必须拼成一个文件：客户端模块系统按「一个包 = 一个 client bundle」发布，
// bundle 里的 require 只能命中平台种子表与已注册模块，不能 require 包内相对文件。
//
// 用法：node tools/build-client.mjs [--check]
//   --check  只校验现有 lib/client.js 与重新构建的结果是否一致（发布前自检用）

import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

const packageRoot = path.resolve(import.meta.dirname, '..')
const { FEATURES } = await import(new URL('../lib/catalog.mjs', import.meta.url).href)
const pkg = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'))

/** 功能 id → 工厂函数名（同时也是 features/<id>/client.body.js 的来源）。 */
const FACTORY_NAMES = {
  'active-sessions': 'createActiveSessions',
  'ui-scale': 'createUiScale',
  'status-effects': 'createStatusEffects',
  'deepseek-usage': 'createDeepseekUsage',
  'multi-workspace': 'createMultiWorkspace',
  'tool-gate': 'createToolGate',
}

function readBody(slug) {
  const file = path.join(packageRoot, 'features', slug, 'client.body.js')
  if (!fs.existsSync(file)) return undefined
  return fs.readFileSync(file, 'utf8')
}

function indent(text, spaces) {
  const pad = ' '.repeat(spaces)
  return text
    .split(/\r?\n/)
    .map((line) => (line.trim() === '' ? '' : pad + line))
    .join('\n')
}

const parts = []
const factoryEntries = []
for (const feature of FEATURES) {
  if (feature.client !== true) continue
  const name = FACTORY_NAMES[feature.id]
  if (name === undefined) throw new Error(`功能 ${feature.id} 没有登记工厂名`)
  const body = readBody(feature.id)
  if (body === undefined) throw new Error(`功能 ${feature.id} 缺少 features/${feature.id}/client.body.js（先跑 node tools/sync-upstream.mjs）`)
  parts.push(
    [
      `      // ---------------------------------------------------------------- ${feature.id}`,
      `      function ${name}(require) {`,
      indent(body.trimEnd(), 8),
      '      }',
      '',
    ].join('\n'),
  )
  factoryEntries.push(`        '${feature.id}': ${name},`)
}

const shell = fs.readFileSync(path.join(packageRoot, 'lib/shell.body.js'), 'utf8')

const output = [
  '// dsh-feature-extensions — 客户端 bundle（由 tools/build-client.mjs 生成，勿手改）',
  '//',
  '// 注册 id 必须等于包名（客户端模块系统按包名寻址）。真正的实现分两处：',
  '//   * features/<id>/client.body.js —— 各功能原有客户端半边，机械切出的函数体；',
  '//   * lib/shell.body.js           —— 合成外壳（子插件挂载 / 开关同步 / 「功能拓展」设置页）。',
  '',
  ';(function () {',
  '  if (typeof window === "undefined" || window === null) return',
  '  if (!window.__ModuleLoader__ || typeof window.__ModuleLoader__.load !== "function") return',
  '',
  `  const REV = "${pkg.version}"`,
  '  try {',
  '    window.__DSFE_REV__ = REV',
  '  } catch {',
  '    /* 探针失败不影响功能 */',
  '  }',
  '',
  '  // 顶层兜底：客户端所有模块共用一条注册链路，本文件在顶层抛错会冒泡到 bundle 顶层、',
  '  // 中断后续模块的注册。合并后这里装着六个功能，更要保证「最坏情况 = 本插件没有 UI」。',
  '  try {',
  '  window.__ModuleLoader__.load({',
  "    id: 'dsh-feature-extensions',",
  '    factory(require) {',
  '      const CATALOG = ' + JSON.stringify(FEATURES, null, 2).split('\n').map((line, index) => (index === 0 ? line : '      ' + line)).join('\n'),
  '',
  parts.join('\n'),
  '      // ---------------------------------------------------------------- 合成外壳',
  indent(shell.trimEnd(), 6),
  '',
  '      return buildPlugin(require, CATALOG, {',
  factoryEntries.join('\n'),
  '      })',
  '    },',
  '  })',
  '  } catch (error) {',
  '    try {',
  '      console.error("[feature-extensions] 客户端模块注册失败：", error)',
  '    } catch {',
  '      /* ignore */',
  '    }',
  '  }',
  '})()',
  '',
].join('\n')

// 语法体检：整份产物必须能作为脚本解析，否则会打断整个客户端模块注册。
try {
  new vm.Script(output)
} catch (error) {
  console.error('构建产物语法错误：' + error.message)
  process.exit(1)
}

const target = path.join(packageRoot, 'lib/client.js')
const checkOnly = process.argv.includes('--check')
if (checkOnly) {
  const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : ''
  if (existing !== output) {
    console.error('lib/client.js 与源码不一致，请重新运行 node tools/build-client.mjs')
    process.exit(1)
  }
  console.log('lib/client.js 与源码一致')
  process.exit(0)
}

fs.writeFileSync(target, output)
console.log(`已生成 lib/client.js（${Buffer.byteLength(output)} 字节，${output.split('\n').length} 行）`)
