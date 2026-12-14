// dsh-feature-extensions — 客户端合成外壳（构建片段）
//
// 本文件由 tools/build-client.mjs 与 features/*/client.body.js 拼装为 lib/client.js。
// 只定义一个顶层函数：buildPlugin(require, catalog, factories) -> 客户端插件对象。

function buildPlugin(require, catalog, factories) {
  const React = require('react')
  const h = React.createElement

  const MODULE_ID = 'dsh-feature-extensions'
  const CONFIG_PATH = '/api/dsh-feature-extensions/config'
  const CACHE_KEY = 'dsh-feature-extensions:enabled'
  const STYLE_ID = 'dsh-feature-extensions-style'
  const POLL_MS = 10000

  // ============================================================ 共享状态

  const state = {
    enabled: {},
    features: catalog,
    mounted: [],
    failed: [],
    source: 'default',
    reachable: false,
    live: false,
    error: null,
  }

  const listeners = []

  function emit() {
    for (let i = 0; i < listeners.length; i += 1) {
      try {
        listeners[i]()
      } catch {
        /* ignore */
      }
    }
  }

  function subscribe(listener) {
    listeners.push(listener)
    return function unsubscribe() {
      const at = listeners.indexOf(listener)
      if (at >= 0) listeners.splice(at, 1)
    }
  }

  // ============================================================ 开关读写

  function isEnabled(id) {
    return state.enabled[id] !== false
  }

  function normalizeEnabled(payload) {
    const next = {}
    const incoming = payload !== null && typeof payload === 'object' && payload.enabled !== null && typeof payload.enabled === 'object'
      ? payload.enabled
      : {}
    for (let i = 0; i < catalog.length; i += 1) {
      const id = catalog[i].id
      next[id] = typeof incoming[id] === 'boolean' ? incoming[id] : true
    }
    return next
  }

  function readCache() {
    try {
      const raw = window.localStorage.getItem(CACHE_KEY)
      if (raw === null) return undefined
      const parsed = JSON.parse(raw)
      return parsed !== null && typeof parsed === 'object' ? parsed : undefined
    } catch {
      return undefined
    }
  }

  function writeCache(enabled) {
    try {
      window.localStorage.setItem(CACHE_KEY, JSON.stringify(enabled))
    } catch {
      /* ignore */
    }
  }

  let syncSeq = 0
  const inFlightWrites = new Map()

  function adopt(payload, source) {
    if (payload !== null && payload !== undefined && payload.enabled !== null && typeof payload.enabled === 'object') {
      state.enabled = normalizeEnabled(payload)
      if (Array.isArray(payload.features) && payload.features.length > 0) state.features = payload.features
      if (Array.isArray(payload.mounted)) state.mounted = payload.mounted
      if (Array.isArray(payload.failed)) state.failed = payload.failed
      state.reachable = true
      state.error = null
    }
    state.source = source
    writeCache(state.enabled)
    emit()
    reconcile()
  }

  function fetchConfig() {
    if (typeof window.fetch !== 'function') return Promise.resolve(undefined)
    return window
      .fetch(CONFIG_PATH, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      })
      .then((response) => {
        if (!response.ok) throw new Error('HTTP ' + String(response.status))
        return response.json()
      })
      .then((payload) => {
        if (payload === null || typeof payload !== 'object' || payload.ok === false) {
          throw new Error(payload?.error ?? 'bad-payload')
        }
        return payload
      })
  }

  function refresh() {
    const seq = ++syncSeq
    return fetchConfig()
      .then((payload) => {
        if (seq !== syncSeq || inFlightWrites.size > 0) return payload
        if (payload !== undefined) adopt(payload, 'api')
        return payload
      })
      .catch((error) => {
        if (seq !== syncSeq || inFlightWrites.size > 0) return undefined
        state.reachable = false
        state.error = error?.message ?? String(error)
        emit()
        return undefined
      })
  }

  function saveEnabled(id, value) {
    const before = state.enabled[id]
    const seq = ++syncSeq
    inFlightWrites.set(id, seq)
    state.enabled = { ...state.enabled, [id]: value }
    emit()
    if (typeof window.fetch !== 'function') {
      if (inFlightWrites.get(id) === seq) {
        inFlightWrites.delete(id)
        state.enabled = { ...state.enabled, [id]: before }
      }
      state.error = '当前环境不支持网络请求，开关未保存'
      emit()
      reconcile()
      return Promise.resolve(false)
    }
    return window
      .fetch(CONFIG_PATH, {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ id, enabled: value }),
      })
      .then((response) => {
        if (!response.ok) throw new Error('HTTP ' + String(response.status))
        return response.json()
      })
      .then((payload) => {
        if (payload === null || typeof payload !== 'object' || payload.ok === false) {
          throw new Error(payload?.error ?? 'save-failed')
        }
        const isLatestForId = inFlightWrites.get(id) === seq
        if (isLatestForId) inFlightWrites.delete(id)
        if (inFlightWrites.size === 0 && seq === syncSeq) {
          adopt(payload, 'api')
        } else if (payload.enabled !== null && typeof payload.enabled === 'object') {
          // 仍有其他在途写请求：保留所有未决开关的本地乐观状态，避免并发切换闪回
          const merged = normalizeEnabled(payload)
          for (const pendingId of inFlightWrites.keys()) {
            merged[pendingId] = state.enabled[pendingId]
          }
          if (!isLatestForId) merged[id] = state.enabled[id]
          adopt({ ...payload, enabled: merged }, 'api')
        }
        return true
      })
      .catch((error) => {
        if (inFlightWrites.get(id) === seq) {
          inFlightWrites.delete(id)
          state.enabled = { ...state.enabled, [id]: before }
        }
        state.error = '保存失败：' + (error?.message ?? String(error))
        emit()
        reconcile()
        return false
      })
  }

  // ============================================================ 子插件挂载

  const pluginCache = {}
  const mountedFibers = {}
  let appliedStatic = new Set()
  let runtimeCtx = null
  let stopped = false

  function pluginOf(id) {
    if (pluginCache[id] !== undefined) return pluginCache[id]
    const factory = factories[id]
    if (typeof factory !== 'function') {
      pluginCache[id] = null
      return null
    }
    try {
      const plugin = factory(require)
      pluginCache[id] = plugin !== null && typeof plugin === 'object' && typeof plugin.apply === 'function' ? plugin : null
      if (pluginCache[id] === null) warn(`功能 ${id} 的客户端模块未返回有效插件对象`)
    } catch (error) {
      pluginCache[id] = null
      warn(`功能 ${id} 初始化失败：${messageOf(error)}`)
    }
    return pluginCache[id]
  }

  const NOOP_FIBER = {
    dispose() {},
  }

  function mountClient(id) {
    if (runtimeCtx === null || mountedFibers[id] !== undefined) return
    const plugin = pluginOf(id)
    if (plugin === null) return
    if (typeof runtimeCtx.plugin === 'function') {
      const wrapped = function featurePlugin(childCtx) {
        return plugin.apply(childCtx)
      }
      try {
        Object.defineProperty(wrapped, 'name', { value: MODULE_ID + ':' + id, configurable: true })
      } catch {
        /* ignore */
      }
      wrapped.inject = Array.isArray(plugin.inject) ? plugin.inject.slice() : []
      try {
        mountedFibers[id] = runtimeCtx.plugin(wrapped)
        return
      } catch (error) {
        warn(`功能 ${id} 挂载失败：${messageOf(error)}`)
        return
      }
    }
    if (appliedStatic.has(id)) {
      mountedFibers[id] = NOOP_FIBER
      return
    }
    try {
      plugin.apply(runtimeCtx)
      appliedStatic.add(id)
      mountedFibers[id] = NOOP_FIBER
    } catch (error) {
      warn(`功能 ${id} 挂载失败：${messageOf(error)}`)
    }
  }

  function unmountClient(id) {
    const fiber = mountedFibers[id]
    if (fiber === undefined) return
    delete mountedFibers[id]
    try {
      const result = fiber?.dispose?.()
      if (result !== null && typeof result === 'object' && typeof result.then === 'function') {
        result.catch((error) => warn(`功能 ${id} 卸载失败：${messageOf(error)}`))
      }
    } catch (error) {
      warn(`功能 ${id} 卸载失败：${messageOf(error)}`)
    }
  }

  function reconcile() {
    if (stopped) return
    for (let i = 0; i < catalog.length; i += 1) {
      const feature = catalog[i]
      if (feature.client !== true) continue
      if (isEnabled(feature.id)) mountClient(feature.id)
      else unmountClient(feature.id)
    }
  }

  function warn(text) {
    try {
      console.warn('[feature-extensions] ' + text)
    } catch {
      /* ignore */
    }
  }

  function messageOf(error) {
    try {
      return error?.message ?? String(error)
    } catch {
      return 'unknown-error'
    }
  }

  // ============================================================ 公共样式表（随插件卸载自动清理）

  const SHELL_CSS = [
    '.dsx-wrap{--dsx-brand:var(--dsw-alias-brand-primary,#4d6bfe);--dsx-bg-card:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05));--dsx-bg-hover:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.09));--dsx-border:var(--dsw-alias-border-l1,rgba(128,128,128,.22));--dsx-text:var(--dsw-alias-label-primary,inherit);--dsx-text-sub:var(--dsw-alias-label-secondary,rgba(128,128,128,.85));--dsx-text-muted:var(--dsw-alias-label-tertiary,rgba(128,128,128,.65));--dsx-ok:var(--dsw-alias-state-success-primary,#16a34a);--dsx-err:var(--dsw-alias-state-error-primary,#ef4444);display:flex;flex-direction:column;gap:14px;font-size:13px;line-height:1.55;color:var(--dsx-text)}',
    '.dsx-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 14px;border-radius:12px;border:1px solid var(--dsx-border);background:var(--dsx-bg-card)}',
    '.dsx-head-text{display:flex;flex-direction:column;gap:2px;min-width:0}',
    '.dsx-head-title{font-size:13px;font-weight:600;display:flex;align-items:center;gap:8px}',
    '.dsx-count-pill{font-size:11px;font-weight:600;padding:1px 8px;border-radius:999px;background:color-mix(in srgb,var(--dsx-brand) 14%,transparent);color:var(--dsx-brand);font-variant-numeric:tabular-nums}',
    '.dsx-head-sub{font-size:12px;color:var(--dsx-text-sub)}',
    '.dsx-head-actions{display:flex;align-items:center;gap:8px;flex:none}',
    '.dsx-btn{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 10px;border-radius:8px;border:1px solid var(--dsx-border);background:transparent;color:var(--dsx-text);font:inherit;font-size:12px;cursor:pointer;transition:background 150ms cubic-bezier(.2,0,0,1),border-color 150ms cubic-bezier(.2,0,0,1)}',
    '.dsx-btn:hover:not(:disabled){background:var(--dsx-bg-hover)}',
    '.dsx-btn:focus-visible,.dsx-switch:focus-visible{outline:2px solid var(--dsx-brand);outline-offset:2px}',
    '.dsx-btn:disabled{opacity:.45;cursor:not-allowed}',
    '.dsx-grid{display:flex;flex-direction:column;gap:8px}',
    '.dsx-card{display:flex;align-items:flex-start;gap:12px;padding:12px 14px;border-radius:12px;border:1px solid var(--dsx-border);background:var(--dsx-bg-card);transition:border-color 150ms cubic-bezier(.2,0,0,1),background 150ms cubic-bezier(.2,0,0,1)}',
    '.dsx-card:hover{background:var(--dsx-bg-hover)}',
    '.dsx-card-off{opacity:.72}',
    '.dsx-icon-box{flex:none;width:32px;height:32px;border-radius:9px;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--dsx-brand) 12%,transparent);color:var(--dsx-brand);margin-top:1px;transition:background 150ms ease,color 150ms ease}',
    '.dsx-card-off .dsx-icon-box{background:rgba(128,128,128,.12);color:var(--dsx-text-muted)}',
    '.dsx-body{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:3px}',
    '.dsx-title-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
    '.dsx-title{font-weight:600;font-size:13.5px}',
    '.dsx-badge{font-size:11px;line-height:1.3;padding:1px 7px;border-radius:999px;border:1px solid var(--dsx-border);color:var(--dsx-text-sub);white-space:nowrap}',
    '.dsx-badge-on{border-color:color-mix(in srgb,var(--dsx-ok) 35%,transparent);background:color-mix(in srgb,var(--dsx-ok) 12%,transparent);color:var(--dsx-ok)}',
    '.dsx-summary{font-size:12.5px;color:var(--dsx-text-sub)}',
    '.dsx-tail{font-size:11.5px;color:var(--dsx-text-muted)}',
    '.dsx-warn{font-size:11.5px;color:var(--dsx-err);margin-top:2px}',
    '.dsx-switch{flex:none;width:40px;height:22px;padding:2px;border-radius:999px;border:1px solid var(--dsx-border);background:rgba(128,128,128,.28);cursor:pointer;display:flex;align-items:center;margin-top:4px;transition:background 150ms cubic-bezier(.2,0,0,1),border-color 150ms cubic-bezier(.2,0,0,1)}',
    '.dsx-switch-on{background:var(--dsx-brand);border-color:var(--dsx-brand)}',
    '.dsx-switch-thumb{width:16px;height:16px;border-radius:999px;background:var(--dsw-alias-switch-thumb,#fff);box-shadow:0 1px 3px rgba(0,0,0,.28);transition:transform 150ms cubic-bezier(.2,0,0,1)}',
    '.dsx-switch-on .dsx-switch-thumb{transform:translateX(18px)}',
    '.dsx-switch:disabled{opacity:.45;cursor:not-allowed}',
    '.dsx-foot{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding-top:6px;font-size:12px;color:var(--dsx-text-muted)}',
    '.dsx-status-dot{display:inline-block;width:7px;height:7px;border-radius:999px;background:var(--dsx-text-muted);margin-right:6px;vertical-align:middle}',
    '.dsx-status-dot-on{background:var(--dsx-ok)}',
    '.dsx-ok{color:var(--dsx-ok);font-weight:500}',
    '.dsx-err{color:var(--dsx-err);font-weight:500}',
  ].join('\n')

  function ensureShellStyle() {
    if (typeof document === 'undefined' || document === null) return
    try {
      if (typeof document.getElementById === 'function' && document.getElementById(STYLE_ID) !== null) return
      const el = document.createElement('style')
      el.id = STYLE_ID
      el.textContent = SHELL_CSS
      const parent = document.head || document.body
      if (parent && typeof parent.appendChild === 'function') parent.appendChild(el)
    } catch {
      /* ignore */
    }
  }

  function removeShellStyle() {
    if (typeof document === 'undefined' || document === null) return
    try {
      const el = typeof document.getElementById === 'function' ? document.getElementById(STYLE_ID) : null
      if (el && el.parentNode && typeof el.parentNode.removeChild === 'function') {
        el.parentNode.removeChild(el)
      }
    } catch {
      /* ignore */
    }
  }

  // ============================================================ 线性图标集（24x24, 1.75px）

  function SvgIcon({ size = 16, children }) {
    return h(
      'svg',
      {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.75,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
        style: { display: 'block' },
      },
      ...children,
    )
  }

  function FeatureGlyph(id) {
    switch (id) {
      case 'active-sessions':
        return SvgIcon({
          size: 16,
          children: [
            h('path', { key: '1', d: 'M21 12a9 9 0 1 1-9-9' }),
            h('path', { key: '2', d: 'M12 7v5l3 2' }),
            h('circle', { key: '3', cx: 19, cy: 5, r: 2.2, fill: 'currentColor', stroke: 'none' }),
          ],
        })
      case 'ui-scale':
        return SvgIcon({
          size: 16,
          children: [
            h('circle', { key: '1', cx: 11, cy: 11, r: 7 }),
            h('path', { key: '2', d: 'M20 20l-3.5-3.5' }),
            h('path', { key: '3', d: 'M11 8v6M8 11h6' }),
          ],
        })
      case 'status-effects':
        return SvgIcon({
          size: 16,
          children: [
            h('path', { key: '1', d: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z' }),
            h('path', { key: '2', d: 'M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z' }),
          ],
        })
      case 'deepseek-usage':
        return SvgIcon({
          size: 16,
          children: [
            h('path', { key: '1', d: 'M4 19h16' }),
            h('rect', { key: '2', x: 6, y: 11, width: 3, height: 8, rx: 1 }),
            h('rect', { key: '3', x: 11, y: 7, width: 3, height: 12, rx: 1 }),
            h('rect', { key: '4', x: 16, y: 4, width: 3, height: 15, rx: 1 }),
          ],
        })
      case 'ai-approval':
        return SvgIcon({
          size: 16,
          children: [
            h('path', { key: '1', d: 'M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z' }),
            h('path', { key: '2', d: 'M9 12l2 2 4-4' }),
          ],
        })
      case 'multi-workspace':
        return SvgIcon({
          size: 16,
          children: [
            h('path', { key: '1', d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z' }),
            h('path', { key: '2', d: 'M12 11v4M10 13h4' }),
          ],
        })
      case 'tool-gate':
        return SvgIcon({
          size: 16,
          children: [
            h('path', { key: '1', d: 'M4 7h16M7 12h10M10 17h4' }),
          ],
        })
      default:
        return FeatureNavIcon({ size: 16 })
    }
  }

  function FeatureNavIcon({ size = 16 }) {
    return SvgIcon({
      size,
      children: [
        h('rect', { key: '1', x: 3.5, y: 4.5, width: 6.5, height: 6.5, rx: 1.8 }),
        h('rect', { key: '2', x: 14, y: 3, width: 6.5, height: 6.5, rx: 1.8 }),
        h('rect', { key: '3', x: 3.5, y: 14, width: 6.5, height: 6.5, rx: 1.8 }),
        h('rect', { key: '4', x: 14, y: 14, width: 6.5, height: 6.5, rx: 1.8 }),
      ],
    })
  }

  // ============================================================ 控件与设置页签

  function Switch(props) {
    const on = props.checked
    const disabled = props.disabled === true
    return h(
      'button',
      {
        type: 'button',
        role: 'switch',
        className: 'dsx-switch' + (on ? ' dsx-switch-on' : ''),
        'aria-checked': on ? 'true' : 'false',
        'aria-label': props.label,
        title: props.label,
        disabled,
        onClick: disabled ? undefined : props.onToggle,
      },
      h('span', { className: 'dsx-switch-thumb', 'aria-hidden': true }),
    )
  }

  function SettingsSection() {
    const [, force] = React.useState(0)
    const [busyIds, setBusyIds] = React.useState(() => new Set())
    const [error, setError] = React.useState(null)
    const [notice, setNotice] = React.useState(null)

    React.useEffect(() => {
      ensureShellStyle()
      const unsubscribe = subscribe(() => force((value) => value + 1))
      void refresh()
      return unsubscribe
    }, [])

    const toggle = (id, value) => {
      setBusyIds((prev) => {
        const next = new Set(prev)
        next.add(id)
        return next
      })
      setError(null)
      setNotice(null)
      void saveEnabled(id, value).then((ok) => {
        setBusyIds((prev) => {
          const next = new Set(prev)
          next.delete(id)
          return next
        })
        if (ok) setNotice('已保存并生效')
        else setError(state.error ?? '保存失败')
      })
    }

    let enabledCount = 0
    const rows = []
    for (let i = 0; i < catalog.length; i += 1) {
      const feature = catalog[i]
      const entry = resolveFeature(feature)
      const enabled = state.enabled[feature.id] !== false
      if (enabled) enabledCount += 1
      rows.push(
        h(
          'div',
          { key: feature.id, className: 'dsx-card' + (enabled ? '' : ' dsx-card-off') },
          h('div', { className: 'dsx-icon-box' }, FeatureGlyph(feature.id)),
          h(
            'div',
            { className: 'dsx-body' },
            h(
              'div',
              { className: 'dsx-title-row' },
              h('span', { className: 'dsx-title' }, entry.title),
              h('span', { className: 'dsx-badge' + (enabled ? ' dsx-badge-on' : '') }, enabled ? '已开启' : '已关闭'),
            ),
            h('div', { className: 'dsx-summary' }, entry.summary),
            entry.tail !== '' && entry.tail !== undefined ? h('div', { className: 'dsx-tail' }, entry.tail) : null,
          ),
          h(Switch, {
            checked: enabled,
            disabled: busyIds.has(feature.id) || !state.reachable,
            label: '启用「' + entry.title + '」',
            onToggle: () => toggle(feature.id, !enabled),
          }),
        ),
      )
    }

    return h(
      'div',
      { className: 'dsx-wrap' },
      h(
        'div',
        { className: 'dsx-head' },
        h(
          'div',
          { className: 'dsx-head-text' },
          h(
            'div',
            { className: 'dsx-head-title' },
            h('span', null, '功能拓展模块'),
            h('span', { className: 'dsx-count-pill' }, `${enabledCount} / ${catalog.length} 已开启`),
          ),
          h('div', { className: 'dsx-head-sub' }, '按需开启或关闭单个扩展功能，详细选项可在各自设置页签或面板中调整。'),
        ),
      ),
      h('div', { className: 'dsx-grid' }, ...rows),
      error !== null || notice !== null
        ? h(
            'div',
            { className: 'dsx-foot' },
            h('span', { style: { flex: '1' } }),
            error !== null ? h('span', { className: 'dsx-err' }, error) : null,
            notice !== null ? h('span', { className: 'dsx-ok' }, notice) : null,
          )
        : null,
      state.live ? null : h('div', { className: 'dsx-tail' }, '提示：当前环境不支持动态热挂载，切换开关将在刷新页面后生效。'),
    )
  }

  function resolveFeature(feature) {
    const remote = Array.isArray(state.features) ? state.features.find((item) => item?.id === feature.id) : undefined
    return {
      title: remote?.title ?? feature.title,
      summary: remote?.summary ?? feature.summary,
      tail: remote?.tail ?? feature.tail,
      host: remote?.host ?? feature.host,
      client: remote?.client ?? feature.client,
    }
  }

  // ============================================================ 插件体

  function apply(ctx) {
    try {
      activate(ctx)
    } catch (error) {
      warn('apply 失败：' + messageOf(error))
    }
  }

  function activate(ctx) {
    runtimeCtx = ctx
    stopped = false
    appliedStatic = new Set()
    state.live = ctx !== null && ctx !== undefined && typeof ctx.plugin === 'function'
    ensureShellStyle()

    const cached = readCache()
    state.enabled = normalizeEnabled(cached === undefined ? undefined : { enabled: cached })
    state.source = cached === undefined ? 'default' : 'cache'
    emit()
    if (cached !== undefined) reconcile()

    void refresh().then(() => reconcile())

    // 低频保底轮询 + 窗口聚焦/可见时立即同步
    const syncIfVisible = () => {
      try {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      } catch {
        /* ignore */
      }
      void refresh().then(() => reconcile())
    }
    const timer = setInterval(syncIfVisible, POLL_MS)
    if (typeof timer?.unref === 'function') timer.unref()

    const onVisible = () => {
      try {
        if (document.visibilityState === 'visible') void refresh().then(() => reconcile())
      } catch {
        /* ignore */
      }
    }
    try {
      document.addEventListener('visibilitychange', onVisible)
      window.addEventListener('focus', syncIfVisible)
    } catch {
      /* ignore */
    }

    // 注册设置页签 + 图标（必须返回注销器，保证卸载时完整回收）
    const register = (slotName, descriptor, Component, label) => {
      try {
        ctx.slots.inject(slotName, () => {
          try {
            return ctx.slots.register({ name: slotName, ...descriptor }, Component)
          } catch (error) {
            warn(label + '注册失败：' + messageOf(error))
            return undefined
          }
        })
      } catch (error) {
        warn(label + '注入失败：' + messageOf(error))
      }
    }
    if (ctx?.slots !== undefined && typeof ctx.slots.inject === 'function') {
      register('settings.section', { id: 'feature-extensions', order: 60, label: () => '功能拓展', inject: () => ({}) }, SettingsSection, '设置页签')
      register('settings.section.icon', { id: 'feature-extensions', order: 60, label: () => '功能拓展' }, FeatureNavIcon, '设置页签图标')
    }

    if (typeof ctx.effect === 'function') {
      ctx.effect(() => () => {
        stopped = true
        clearInterval(timer)
        try {
          document.removeEventListener('visibilitychange', onVisible)
          window.removeEventListener('focus', syncIfVisible)
        } catch {
          /* ignore */
        }
        for (const id of Object.keys(mountedFibers)) unmountClient(id)
        removeShellStyle()
        runtimeCtx = null
      }, 'feature-extensions:client-lifecycle')
    }
  }

  return {
    name: MODULE_ID,
    inject: ['slots'],
    apply,
    internals: {
      state,
      catalog,
      normalizeEnabled,
      resolveFeature,
      SettingsSection,
      Switch,
      pluginOf,
      reconcile,
      saveEnabled,
      refresh,
      readCache,
      writeCache,
    },
  }
}
