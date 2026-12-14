// 由 tools/sync-upstream.mjs 从 dsh-tool-gate/lib/client.js 机械切出。
// 这是一个**函数体**：调用方负责包成 function createXxx(require) { ... }。
// 改这里 = 改该功能的客户端实现；上游目录只作为对照，不参与构建。

      const React = require('react')
      const h = React.createElement

      const MODES = [
        { value: 'always', label: '始终', full: '始终注入' },
        { value: 'progressive', label: '按需', full: '渐进式注入（靠分组关键词触发）' },
        { value: 'never', label: '关闭', full: '始终不注入' },
      ]
      const MODE_LABEL = Object.fromEntries(MODES.map((mode) => [mode.value, mode.full]))

      // 分组筛选下拉里「未分组」这一档的哨兵值（组名不可能等于它）。
      const UNGROUPED = '__ungrouped__'

      // ---------- 共享轮询：一个定时器、一份数据，三个界面共用 ----------
      const gateStore = (function () {
        const listeners = new Set()
        let state = null
        let timer = null
        let inFlight = false

        function publish(next) {
          if (next === null || typeof next !== 'object') return
          state = next
          for (const listener of [...listeners]) {
            try {
              listener(next)
            } catch {
              /* 单个订阅者出错不影响其它 */
            }
          }
        }

        async function refresh() {
          if (inFlight) return
          inFlight = true
          try {
            const response = await fetch('/api/tool-gate/state', {
              credentials: 'same-origin',
              cache: 'no-store',
            })
            if (!response.ok) return
            const next = await response.json()
            publish(next)
          } catch {
            /* 网络瞬断忽略，下个周期再试 */
          } finally {
            inFlight = false
          }
        }

        return {
          subscribe(listener) {
            listeners.add(listener)
            if (state !== null) {
              try {
                listener(state)
              } catch {
                /* ignore */
              }
            }
            if (timer === null) {
              void refresh()
              timer = setInterval(() => {
                try {
                  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
                } catch {
                  /* ignore */
                }
                void refresh()
              }, 2500)
            }
            return () => {
              listeners.delete(listener)
              if (listeners.size === 0 && timer !== null) {
                clearInterval(timer)
                timer = null
              }
            }
          },
          refresh,
          apply: publish,
          get: () => state,
        }
      })()

      async function post(path, payload) {
        const response = await fetch(path, {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        })
        const text = await response.text()
        let body
        try {
          body = JSON.parse(text)
        } catch {
          throw new Error(`响应不是 JSON（HTTP ${response.status}）`)
        }
        if (!response.ok || body?.ok === false) throw new Error(body?.error ?? `HTTP ${response.status}`)
        return body
      }

      // 边框统一用中性半透明灰：比实线 currentColor 柔和很多，且浅色/深色主题都自适应。
      // 不用 color-mix()：对 Electron 版本有要求，中性灰最稳。
      const LINE = 'rgba(128,128,128,0.28)'
      const SOFT = 'rgba(128,128,128,0.07)'
      // 原生 <select> 展开后的弹层（option 列表）由浏览器绘制：select 自身只继承前景色
      // （color: 'inherit'），弹层背景却来自系统主题 —— 深色界面下就是「浅字浅底」看不见字。
      // 给 option 显式指定系统色对 Canvas / CanvasText，前景与背景来自同一主题，必然成对可读。
      const OPTION_STYLE = { background: 'Canvas', color: 'CanvasText' }

      const S = {
        wrap: { display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '13px', lineHeight: 1.5 },
        stats: {
          display: 'flex',
          alignItems: 'flex-start',
          gap: '26px',
          flexWrap: 'wrap',
          padding: '12px 16px',
          background: SOFT,
          borderRadius: '12px',
        },
        stat: { flex: '1 1 120px', border: `1px solid ${LINE}`, borderRadius: '10px', padding: '10px 12px', background: SOFT },
        statNum: { fontSize: '19px', fontWeight: 600 },
        statSub: { fontSize: '12px', opacity: 0.65 },
        tabs: { display: 'flex', gap: '6px' },
        tab: {
          padding: '4px 12px',
          borderRadius: '999px',
          // 边框一律 longhand：tabActive 用 `borderColor: currentColor` 覆盖，若这里写
          // `border` 简写，React 取消选中时只清 borderColor，简写展开的 longhand 会回落成
          // CSS 初始值 currentColor —— 旧页签按钮残留一圈亮边框。
          borderWidth: '1px',
          borderStyle: 'solid',
          borderColor: LINE,
          background: 'transparent',
          color: 'inherit',
          cursor: 'pointer',
          font: 'inherit',
          opacity: 0.7,
        },
        tabActive: { background: 'rgba(128,128,128,0.22)', borderColor: 'currentColor', fontWeight: 600, opacity: 1 },
        card: {
          borderWidth: '1px',
          borderStyle: 'solid',
          borderColor: LINE,
          borderRadius: '8px',
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        },
        cardHead: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
        chip: {
          border: `1px solid ${LINE}`,
          background: SOFT,
          borderRadius: '6px',
          padding: '1px 7px',
          fontSize: '11px',
          opacity: 0.9,
        },
        field: { display: 'flex', flexDirection: 'column', gap: '3px' },
        label: { fontSize: '12px', opacity: 0.7 },
        input: {
          width: '100%',
          padding: '5px 8px',
          borderRadius: '6px',
          border: `1px solid ${LINE}`,
          background: 'transparent',
          color: 'inherit',
          font: 'inherit',
          boxSizing: 'border-box',
        },
        // tableLayout: fixed 是去掉横向滚动条的关键：列宽由表头百分比决定，
        // 内容再长也只在单元格内部截断，不会把表格整体撑宽。
        table: { width: '100%', borderCollapse: 'collapse', fontSize: '12px', tableLayout: 'fixed' },
        th: { textAlign: 'left', padding: '6px 8px', borderBottom: `1px solid ${LINE}`, opacity: 0.7, fontWeight: 500 },
        td: { padding: '6px 8px', borderBottom: `1px solid ${LINE}`, overflow: 'hidden' },
        mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', wordBreak: 'break-all' },
        btn: {
          padding: '3px 8px',
          borderRadius: '6px',
          // 同 tab：btnActive 覆盖 borderColor，简写混用会残留亮边框。
          borderWidth: '1px',
          borderStyle: 'solid',
          borderColor: LINE,
          background: 'transparent',
          color: 'inherit',
          cursor: 'pointer',
          font: 'inherit',
          fontSize: '12px',
          opacity: 0.75,
        },
        btnActive: { background: 'rgba(128,128,128,0.22)', borderColor: 'currentColor', fontWeight: 600, opacity: 1 },
        btnPrimary: {
          padding: '5px 14px',
          borderRadius: '7px',
          border: '1px solid rgba(128,128,128,0.5)',
          background: 'rgba(120,120,120,0.92)',
          color: 'var(--dsw-alias-label-on-color,#fff)',
          cursor: 'pointer',
          font: 'inherit',
          fontWeight: 600,
        },
        scroll: { maxHeight: '320px', overflowY: 'auto', overflowX: 'hidden', border: `1px solid ${LINE}`, borderRadius: '10px' },
        hint: { fontSize: '12px', opacity: 0.6 },
        metric: { display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '70px' },
        metricNum: {
          fontSize: '22px',
          fontWeight: 600,
          lineHeight: 1.15,
          fontVariantNumeric: 'tabular-nums',
        },
        metricLabel: { fontSize: '11px', opacity: 0.65 },
        metricSub: { fontSize: '10px', opacity: 0.4, fontVariantNumeric: 'tabular-nums' },
        pill: {
          display: 'inline-flex',
          alignItems: 'baseline',
          gap: '2px',
          fontSize: '12px',
          background: SOFT,
          border: `1px solid ${LINE}`,
          borderRadius: '999px',
          padding: '3px 10px',
          whiteSpace: 'nowrap',
        },
        dim: { fontSize: '11px', opacity: 0.4 },
        toolList: { display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center' },
        toolName: {
          fontSize: '10px',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          background: SOFT,
          border: `1px solid ${LINE}`,
          borderRadius: '4px',
          padding: '0 5px',
          opacity: 0.8,
        },
        moreBtn: {
          fontSize: '10px',
          border: 'none',
          background: 'transparent',
          color: 'inherit',
          cursor: 'pointer',
          opacity: 0.6,
          textDecoration: 'underline',
          font: 'inherit',
        },
        desc: {
          fontSize: '10px',
          opacity: 0.45,
          marginTop: '2px',
          lineHeight: 1.35,
          maxWidth: '100%',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        },
        segmented: { display: 'inline-flex', border: `1px solid ${LINE}`, borderRadius: '8px', overflow: 'hidden' },
        segment: {
          padding: '3px 9px',
          border: 'none',
          borderRight: `1px solid ${LINE}`,
          background: 'transparent',
          color: 'inherit',
          cursor: 'pointer',
          font: 'inherit',
          fontSize: '11px',
          opacity: 0.7,
          whiteSpace: 'nowrap',
        },
        segmentActive: { background: 'rgba(128,128,128,0.22)', fontWeight: 600, opacity: 1 },
        cardTitle: { fontWeight: 600, fontSize: '13px' },
        badge: {
          fontSize: '11px',
          opacity: 0.65,
          background: SOFT,
          border: `1px solid ${LINE}`,
          borderRadius: '999px',
          padding: '1px 8px',
          whiteSpace: 'nowrap',
        },
        chipRow: { display: 'flex', flexWrap: 'wrap', gap: '4px' },
        fieldHead: { display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' },
        fieldLabel: { fontSize: '12px', fontWeight: 500, opacity: 0.85 },
        fieldHint: { fontSize: '11px', opacity: 0.5 },
        cardEditing: { borderColor: 'currentColor', boxShadow: '0 0 0 3px rgba(128,128,128,0.13)' },
        error: { fontSize: '12px', color: 'var(--dsw-alias-state-error-primary,#d33)' },
        ok: { fontSize: '12px', color: 'var(--dsw-alias-state-success-primary,#2a2)' },
      }

      // 状态栏「注入工具」弹层：内联 style 写不了 hover / ::-webkit-scrollbar / 关键帧，
      // 所以这里注入一段类名前缀 tg- 的样式。全部颜色走 DSH 主题变量并带兜底值，
      // 浅色暗色主题、官方改色都不用跟着改。
      const TG_BADGE_CSS = `
.tg-badge{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 7px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,inherit);font:inherit;font-size:12px;line-height:1;font-variant-numeric:tabular-nums;cursor:pointer;transition:background 150ms cubic-bezier(.2,0,0,1),color 150ms cubic-bezier(.2,0,0,1),border-color 150ms cubic-bezier(.2,0,0,1)}
.tg-badge:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12));color:var(--dsw-alias-label-primary,inherit)}
.tg-badge[aria-expanded="true"]{border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.35));background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12));color:var(--dsw-alias-label-primary,inherit)}
.tg-badge:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:1px}
.tg-panel{position:absolute;right:0;bottom:calc(100% + 10px);z-index:60;box-sizing:border-box;width:min(304px,calc(100vw - 24px));max-height:min(400px,65vh);display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));border-radius:14px;background:var(--dsw-alias-bg-layer-2,#2c2c2e);color:var(--dsw-alias-label-primary,CanvasText);box-shadow:0 16px 44px rgba(0,0,0,.32),0 2px 8px rgba(0,0,0,.14);font-size:12px;line-height:1.5;text-align:left;animation:tg-panel-in 140ms cubic-bezier(.2,0,0,1)}
@keyframes tg-panel-in{from{opacity:0;transform:translateY(4px) scale(.985)}to{opacity:1;transform:none}}
.tg-panel-head{display:flex;align-items:center;gap:8px;padding:11px 14px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));color:var(--dsw-alias-label-secondary,inherit)}
.tg-panel-title{font-size:12.5px;font-weight:600;letter-spacing:.02em;color:var(--dsw-alias-label-primary,inherit)}
.tg-meta{display:flex;flex-wrap:wrap;gap:6px;padding:10px 14px 8px}
.tg-metric{display:inline-flex;align-items:baseline;gap:5px;padding:3px 9px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.06));color:var(--dsw-alias-label-tertiary,inherit);font-size:11px}
.tg-metric b{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary,inherit);font-variant-numeric:tabular-nums}
.tg-list{flex:1;min-height:0;overflow:auto;padding:2px 14px 12px;display:flex;flex-direction:column;gap:12px;overscroll-behavior:contain}
.tg-list::-webkit-scrollbar{width:10px}
.tg-list::-webkit-scrollbar-thumb{background:var(--dsw-alias-scrollbar-bg-l2,rgba(128,128,128,.35));border:3px solid transparent;border-radius:6px;background-clip:content-box}
.tg-sec{display:flex;flex-direction:column;gap:7px}
.tg-sec-head{display:flex;align-items:center;gap:6px;color:var(--dsw-alias-label-tertiary,inherit);font-size:10.5px;font-weight:500;letter-spacing:.06em}
.tg-sec-head i{flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-tertiary,rgba(128,128,128,.9))}
.tg-sec-head i.on{background:var(--dsw-alias-state-success-primary,#34c759)}
.tg-sec-count{margin-left:auto;font-variant-numeric:tabular-nums;opacity:.8}
.tg-chips{display:flex;flex-wrap:wrap;gap:5px}
.tg-chip{display:inline-flex;align-items:center;gap:5px;max-width:100%;padding:2px 7px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.2));border-radius:6px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.06));color:var(--dsw-alias-label-secondary,inherit);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;line-height:16px;word-break:break-all}
.tg-chip i{flex:none;width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-label-tertiary,rgba(128,128,128,.9));opacity:.7}
.tg-chip i.on{background:var(--dsw-alias-state-success-primary,#34c759);opacity:1}
.tg-empty{padding:1px 0;color:var(--dsw-alias-label-tertiary,inherit);font-size:11px;opacity:.75}
.tg-groups{display:flex;flex-wrap:wrap;gap:5px}
.tg-group{padding:1px 8px;border:1px solid var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#4d6bfe));border-radius:999px;color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#4d6bfe));font-size:10.5px;line-height:16px}
.tg-foot{padding:8px 14px 10px;border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));color:var(--dsw-alias-label-tertiary,inherit);font-size:10.5px;line-height:1.5;opacity:.9}
`

      const listOf = (value) =>
        String(value ?? '')
          .split(/[,\n，]/)
          .map((part) => part.trim())
          .filter((part) => part.length > 0)

      // ==================== ① 设置页签 ====================

      function GroupEditor({ group, busy, isNew, onSave, onCancel }) {
        const [name, setName] = React.useState(group.name ?? '')
        const [desc, setDesc] = React.useState(group.desc ?? '')
        const [keywords, setKeywords] = React.useState(group.keywords.join(', '))
        const [match, setMatch] = React.useState(group.match.join(', '))

        const field = (label, value, setValue, placeholder, hint) =>
          h(
            'div',
            { style: S.field },
            h(
              'div',
              { style: S.fieldHead },
              h('span', { style: S.fieldLabel }, label),
              hint !== undefined ? h('span', { style: S.fieldHint }, hint) : null,
            ),
            h('input', { style: S.input, value, placeholder, onChange: (e) => setValue(e.target.value) }),
          )

        return h(
          'div',
          { style: { ...S.card, ...S.cardEditing } },
          h(
            'div',
            { style: S.cardHead },
            h('span', { style: S.cardTitle }, isNew === true ? '新建分组' : `编辑「${group.name}」`),
            h('span', { style: { flex: 1 } }),
            isNew === true ? null : h('span', { style: S.hint }, `当前管 ${group.toolCount} 个工具`),
          ),
          isNew === true ? field('分组名', name, setName, '例如：notion 只读检索', '给这组起个名字') : null,
          field(
            '用途说明',
            desc,
            setDesc,
            '例如：截屏、列窗口与应用、无障碍树',
            '一句话说明这组负责什么；会出现在模型看到的「可申请的组」目录里',
          ),
          field('触发关键词', keywords, setKeywords, '例如：notion, 笔记', '说到这些词，这组才会整组放行'),
          field(
            '这组管哪些工具',
            match,
            setMatch,
            '例如：mcp__notion__notion-search, mcp__notion__notion-fetch',
            '精确工具名，逗号分隔；命中关键词后这组整组放行',
          ),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', marginTop: '2px' } },
            h(
              'button',
              {
                style: S.btnPrimary,
                disabled: busy,
                onClick: () => {
                  const payload = {
                    name: (isNew === true ? name : group.name).trim(),
                    desc: desc.trim(),
                    keywords: listOf(keywords),
                    match: listOf(match),
                  }
                  if (isNew === true) payload.allow = []
                  onSave(payload)
                },
              },
              busy ? '保存中…' : '保存',
            ),
            h('button', { style: S.btn, onClick: onCancel, disabled: busy }, '取消'),
          ),
        )
      }

      function GroupCard({ group, onEdit, onDelete }) {
        const [expanded, setExpanded] = React.useState(false)
        const names = group.tools ?? []
        const shown = expanded ? names : names.slice(0, 6)
        // 显示时去掉 `cua_driver_native__` 这类长前缀，完整名字放 tooltip
        const short = (name) => name.replace(/^[a-z0-9_]+__/, '')

        return h(
          'div',
          { style: S.card },
          h(
            'div',
            { style: S.cardHead },
            h('span', { style: S.cardTitle }, group.name),
            h('span', { style: S.badge }, `${group.toolCount} 个工具 · ${group.toolChars.toLocaleString()} 字符`),
            h('span', { style: { flex: 1 } }),
            h('button', { style: S.btn, onClick: () => onEdit(group) }, '编辑'),
            h('button', { style: S.btn, onClick: () => onDelete(group) }, '删除'),
          ),
          group.desc ? h('div', { style: S.hint }, group.desc) : null,
          group.keywords.length > 0
            ? h(
                'div',
                { style: S.chipRow },
                ...group.keywords.map((keyword) => h('span', { key: keyword, style: S.chip }, keyword)),
              )
            : h('div', { style: S.hint }, '（没有关键词，永不触发）'),
          h(
            'div',
            { style: S.toolList },
            names.length === 0 ? h('span', { style: S.hint }, '（暂无工具）') : null,
            ...shown.map((name) => h('span', { key: name, style: S.toolName, title: name }, short(name))),
            names.length > 6
              ? h(
                  'button',
                  { style: S.moreBtn, onClick: () => setExpanded(!expanded) },
                  expanded ? '收起' : `还有 ${names.length - 6} 个`,
                )
              : null,
          ),
        )
      }

      function ToolTable({ tools, groups, busy, onMode, onAssign }) {
        const [filter, setFilter] = React.useState('')
        const [modeFilter, setModeFilter] = React.useState('all')
        // 分组筛选：'all' = 全部；UNGROUPED = 只看未分组；其余是组名。
        const [groupFilter, setGroupFilter] = React.useState('all')
        const [tip, setTip] = React.useState(null)
        const needle = filter.trim().toLowerCase()
        // 真正不可门控的核心工具（enable_tool_group 申请入口与 run_code 传输层）始终注入、不参与分组；
        // 其余未分组内置工具允许在分组列选择归入任意分组以切换为「按需」。
        const isPinned = (tool) => tool.name === 'enable_tool_group' || tool.name === 'run_code'
        const isUngroupedBuiltin = (tool) => tool.group === null && tool.mode === 'always' && tool.source === 'builtin' && !isPinned(tool)
        const visible = tools.filter((tool) => {
          if (modeFilter !== 'all' && tool.mode !== modeFilter) return false
          if (groupFilter === UNGROUPED && (tool.group !== null || isPinned(tool))) return false
          if (groupFilter !== 'all' && groupFilter !== UNGROUPED && tool.group !== groupFilter) return false
          return needle.length === 0 || tool.name.toLowerCase().includes(needle)
        })
        const groupNames = groups.map((group) => group.name)
        const countOf = (mode) => tools.filter((tool) => tool.mode === mode).length
        const ungroupedCount = tools.filter((tool) => tool.group === null && !isPinned(tool)).length
        // 内置工具（read_mcp_resource 等）没有归属组时，光点「按需」不会生效：
        // 它不在任何 ## rule 组里，也就没有触发词。必须先归组。
        const needsGroup = (tool) => isUngroupedBuiltin(tool)

        return h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
          // 自绘悬浮说明：原生 title 又慢又丑，而且 description 缺失时只能把名字再写一遍
          tip === null
            ? null
            : h(
                'div',
                {
                  style: {
                    position: 'fixed',
                    left: Math.max(12, Math.min(tip.x + 16, (typeof window === 'undefined' ? 1280 : window.innerWidth) - 450)),
                    top: Math.max(12, Math.min(tip.y + 18, (typeof window === 'undefined' ? 760 : window.innerHeight) - 180)),
                    width: '430px',
                    zIndex: 99999,
                    pointerEvents: 'none',
                    background: 'Canvas',
                    color: 'CanvasText',
                    border: `1px solid ${LINE}`,
                    borderRadius: '10px',
                    padding: '10px 12px',
                    boxShadow: '0 12px 32px rgba(0,0,0,0.26)',
                    fontSize: '12px',
                    textAlign: 'left',
                    whiteSpace: 'normal',
                  },
                },
                h('div', { style: { ...S.mono, fontWeight: 600, marginBottom: '5px' } }, tip.name),
                h(
                  'div',
                  { style: { opacity: 0.8, lineHeight: 1.55, whiteSpace: 'pre-wrap', maxHeight: '200px', overflow: 'hidden' } },
                  tip.description && tip.description.length > 0 ? tip.description : '（这个工具没有提供说明）',
                ),
                h(
                  'div',
                  {
                    style: {
                      marginTop: '7px',
                      paddingTop: '7px',
                      borderTop: `1px solid ${LINE}`,
                      opacity: 0.55,
                      fontSize: '11px',
                    },
                  },
                  `${tip.chars.toLocaleString()} 字符 · ${MODE_LABEL[tip.mode]}`,
                  tip.group ? ` · ${tip.group}` : '',
                ),
              ),
          h(
            'div',
            { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
            h('input', {
              style: { ...S.input, flex: '1 1 200px' },
              placeholder: '搜索工具名…',
              value: filter,
              onChange: (e) => setFilter(e.target.value),
            }),
            h(
              'select',
              { style: { ...S.input, flex: '0 0 170px' }, value: modeFilter, onChange: (e) => setModeFilter(e.target.value) },
              h('option', { value: 'all', style: OPTION_STYLE }, `全部 ${tools.length}`),
              ...MODES.map((mode) =>
                h('option', { key: mode.value, value: mode.value, style: OPTION_STYLE }, `${mode.full.split('（')[0]} ${countOf(mode.value)}`),
              ),
            ),
            h(
              'select',
              {
                style: { ...S.input, flex: '0 0 180px' },
                value: groupFilter,
                title: '按分组筛选：快速定位「未分组」的工具',
                onChange: (e) => setGroupFilter(e.target.value),
              },
              h('option', { value: 'all', style: OPTION_STYLE }, `全部分组 ${tools.length}`),
              h('option', { value: UNGROUPED, style: OPTION_STYLE }, `未分组 ${ungroupedCount}`),
              ...groups.map((group) =>
                h('option', { key: group.name, value: group.name, style: OPTION_STYLE }, `${group.name} ${group.toolCount}`),
              ),
            ),
          ),
          h(
            'div',
            { style: S.scroll },
            h(
              'table',
              { style: S.table },
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  h('th', { style: { ...S.th, width: '44%' } }, '工具'),
                  h('th', { style: { ...S.th, width: '9%', textAlign: 'right' } }, '字符'),
                  h('th', { style: { ...S.th, width: '27%' } }, '注入方式'),
                  h('th', { style: { ...S.th, width: '20%' } }, '分组'),
                ),
              ),
              h(
                'tbody',
                null,
                ...visible.map((tool, index) =>
                  h(
                    'tr',
                    { key: tool.name, style: { background: index % 2 === 1 ? SOFT : 'transparent' } },
                    h(
                      'td',
                      { style: S.td },
                      h(
                        'div',
                        {
                          style: {
                            ...S.mono,
                            cursor: 'help',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          },
                          onMouseEnter: (event) => setTip({ ...tool, x: event.clientX, y: event.clientY }),
                          onMouseMove: (event) => setTip({ ...tool, x: event.clientX, y: event.clientY }),
                          onMouseLeave: () => setTip(null),
                        },
                        tool.name,
                      ),
                      tool.description ? h('div', { style: S.desc }, tool.description) : null,
                    ),
                    h('td', { style: { ...S.td, textAlign: 'right', opacity: 0.6 } }, tool.chars.toLocaleString()),
                    h(
                      'td',
                      { style: S.td },
                      h(
                        'div',
                        { style: S.segmented },
                        ...MODES.map((mode, index) =>
                          h(
                            'button',
                            {
                              key: mode.value,
                              style: {
                                ...S.segment,
                                ...(index === MODES.length - 1 ? { borderRight: 'none' } : null),
                                ...(tool.mode === mode.value ? S.segmentActive : null),
                              },
                              disabled: busy || (isPinned(tool) && mode.value !== 'always') || (mode.value === 'progressive' && needsGroup(tool)),
                              title:
                                isPinned(tool) && mode.value !== 'always'
                                  ? '系统核心工具，始终注入，不可切换或关闭'
                                  : mode.value === 'progressive' && needsGroup(tool)
                                    ? '内置工具默认始终注入，先归入任意分组才会变成按需（按需 = 靠这组的关键词触发）'
                                    : mode.full,
                              onClick: () => onMode(tool.name, mode.value),
                            },
                            mode.label,
                          ),
                        ),
                      ),
                    ),
                    h(
                      'td',
                      { style: S.td },
                      tool.mode === 'never' || isPinned(tool)
                        ? h(
                            'span',
                            { style: S.dim },
                            tool.mode === 'never' ? '已关闭' : '系统默认（始终注入）',
                          )
                        : h(
                            'select',
                            {
                              style: { ...S.input, padding: '2px 6px', fontSize: '11px', width: '100%', minWidth: '0' },
                              value: tool.group ?? '',
                              disabled: busy,
                              title:
                                tool.group === null
                                  ? '未归入任何分组。选一个分组即变成「按需注入」——内置工具（系统默认）同样适用'
                                  : `当前分组：${tool.group}`,
                              onChange: (e) => {
                                if (e.target.value.length > 0 && e.target.value !== tool.group) {
                                  onAssign(tool.name, e.target.value)
                                }
                              },
                            },
                            h('option', { value: '', style: OPTION_STYLE }, tool.group ?? '（未分组）'),
                            ...groupNames
                              .filter((name) => name !== tool.group)
                              .map((name) => h('option', { key: name, value: name, style: OPTION_STYLE }, name)),
                          ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        )
      }

      function SettingsSection() {
        const [state, setState] = React.useState(null)
        const [view, setView] = React.useState('tools')
        const [editing, setEditing] = React.useState(null)
        const [creating, setCreating] = React.useState(false)
        const [busy, setBusy] = React.useState(false)
        const [error, setError] = React.useState(null)
        const [notice, setNotice] = React.useState(null)

        React.useEffect(() => gateStore.subscribe(setState), [])

        const run = async (fn, message) => {
          setBusy(true)
          setError(null)
          setNotice(null)
          try {
            const next = await fn()
            if (next !== null && typeof next === 'object' && Array.isArray(next.tools)) {
              gateStore.apply(next)
            } else {
              await gateStore.refresh()
            }
            setNotice(message)
            return true
          } catch (problem) {
            setError(problem?.message ?? String(problem))
            return false
          } finally {
            setBusy(false)
          }
        }

        const tools = state?.tools ?? []
        const groups = state?.groups ?? []
        const byMode = state?.stats?.byMode ?? {}
        const metric = (mode) => {
          const entry = byMode[mode] ?? { tools: 0, chars: 0 }
          const meta = MODES.find((item) => item.value === mode)
          return h(
            'div',
            { key: mode, style: S.metric },
            h('div', { style: S.metricNum }, String(entry.tools)),
            h('div', { style: S.metricLabel }, meta.label),
            h('div', { style: S.metricSub }, `${entry.chars.toLocaleString()} 字符`),
          )
        }

        return h(
          'div',
          { style: S.wrap },
          h(
            'div',
            { style: S.stats },
            metric('always'),
            metric('progressive'),
            metric('never'),
            h('div', { style: { flex: 1 } }),
            h(
              'div',
              { style: S.metric },
              h('div', { style: S.metricNum }, String(tools.length)),
              h('div', { style: S.metricLabel }, '全部'),
              h('div', { style: S.metricSub }, '本插件管辖'),
            ),
          ),
          error !== null ? h('div', { style: S.error }, `错误：${error}`) : null,
          notice !== null ? h('div', { style: S.ok }, notice) : null,
          state?.readError !== undefined ? h('div', { style: S.error }, `规则文件读取异常：${state.readError}`) : null,

          h(
            'div',
            { style: S.tabs },
            h(
              'button',
              { style: view === 'tools' ? { ...S.tab, ...S.tabActive } : S.tab, onClick: () => setView('tools') },
              `工具（${tools.length}）`,
            ),
            h(
              'button',
              { style: view === 'groups' ? { ...S.tab, ...S.tabActive } : S.tab, onClick: () => setView('groups') },
              `分组（${groups.length}）`,
            ),
          ),

          view === 'groups'
            ? h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
                  h(
                    'div',
                    { style: { ...S.hint, flex: '1 1 240px' } },
                    '只有「渐进式注入」的工具才需要分组：命中关键词后这组整组放行。没分组的工具永不注入。',
                  ),
                  creating
                    ? null
                    : h(
                        'button',
                        {
                          style: S.btn,
                          disabled: busy,
                          onClick: () => {
                            setEditing(null)
                            setCreating(true)
                          },
                        },
                        '+ 新建分组',
                      ),
                ),
                creating
                  ? h(GroupEditor, {
                      group: { name: '', desc: '', keywords: [], match: [] },
                      isNew: true,
                      busy,
                      onCancel: () => setCreating(false),
                      onSave: async (payload) => {
                        if (payload.name.length === 0) {
                          setError('分组名不能为空')
                          return
                        }
                        const ok = await run(() => post('/api/tool-gate/group', payload), `已新建「${payload.name}」`)
                        if (ok) setCreating(false)
                      },
                    })
                  : null,
                ...groups.map((group) =>
                  editing !== null && editing.name === group.name
                    ? h(GroupEditor, {
                        key: group.name,
                        group,
                        busy,
                        onCancel: () => setEditing(null),
                        onSave: async (payload) => {
                          const ok = await run(
                            () => post('/api/tool-gate/group', { ...payload, name: group.name }),
                            `已保存「${group.name}」`,
                          )
                          if (ok) setEditing(null)
                        },
                      })
                    : h(GroupCard, {
                        key: group.name,
                        group,
                        onEdit: (target) => {
                          setCreating(false)
                          setEditing(target)
                        },
                        onDelete: async (target) => {
                          const message = `删除分组「${target.name}」？组里的工具会变成「未归属」，从此永不注入。`
                          if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(message)) {
                            return
                          }
                          const ok = await run(
                            () => post('/api/tool-gate/group-delete', { name: target.name }),
                            `已删除「${target.name}」`,
                          )
                          if (ok && editing !== null && editing.name === target.name) setEditing(null)
                        },
                      }),
                ),
              )
            : h(ToolTable, {
                tools,
                groups,
                busy,
                onMode: (name, mode) =>
                  run(() => post('/api/tool-gate/tool-mode', { name, mode }), `${name} → ${MODE_LABEL[mode]}`),
                onAssign: (name, group) =>
                  run(() => post('/api/tool-gate/assign', { tool: name, group }), `${name} → 归入「${group}」`),
              }),
        )
      }

      // ==================== ② 状态栏图标 ====================

      function ToolBadge(props) {
        const [state, setState] = React.useState(null)
        const [open, setOpen] = React.useState(false)
        const wrapRef = React.useRef(null)
        React.useEffect(() => gateStore.subscribe(setState), [])

        // 点弹层以外的地方、或按 Esc 都要能关掉它（原来只能再点一次图标）
        React.useEffect(() => {
          if (!open) return undefined
          const onPointerDown = (event) => {
            const node = wrapRef.current
            if (node !== null && !node.contains(event.target)) setOpen(false)
          }
          const onKeyDown = (event) => {
            if (event.key === 'Escape') setOpen(false)
          }
          document.addEventListener('mousedown', onPointerDown, true)
          document.addEventListener('keydown', onKeyDown)
          return () => {
            document.removeEventListener('mousedown', onPointerDown, true)
            document.removeEventListener('keydown', onKeyDown)
          }
        }, [open])

        const sessionId = props?.sessionId
        // dock slot 的注册 inject 不接收 sessionId（官方 StatsPills 也是无参注册），所以
        // 拿不到会话快照时退化为「最近一次注入」的数字 —— 至少保证图标始终有东西可显示，
        // 而不是整个消失。
        const session =
          (sessionId === undefined ? undefined : state?.sessions?.[sessionId]) ??
          (state?.injection === undefined || state?.injection === null
            ? undefined
            : {
                count: state.injection.count,
                chars: state.injection.chars,
                tools: state.injection.tools ?? [],
                active: state.injection.rules ?? [],
              })
        if (session === undefined) return null

        const injected = session.tools ?? []
        const details = new Map(
          (Array.isArray(state?.tools) ? state.tools : []).map((tool) => [tool.name, tool]),
        )
        /** 常驻（always：内置豁免 + rules.always）与按需（progressive，命中分组才注入）分开列。 */
        const pinned = []
        const onDemand = []
        for (const name of injected) {
          if (details.get(name)?.mode === 'always') pinned.push(name)
          else onDemand.push(name)
        }
        const activeGroups = Array.isArray(session.active) ? session.active : []

        const chip = (name, live) => {
          const tool = details.get(name)
          const chars = typeof tool?.chars === 'number' ? ` · ${tool.chars.toLocaleString()} 字符` : ''
          return h(
            'span',
            { key: name, className: 'tg-chip', title: `${name}${chars}` },
            h('i', { className: live ? 'on' : undefined }),
            name,
          )
        }

        const section = (label, names, live) =>
          h(
            'div',
            { className: 'tg-sec' },
            h(
              'div',
              { className: 'tg-sec-head' },
              h('i', { className: live ? 'on' : undefined }),
              label,
              h('span', { className: 'tg-sec-count' }, String(names.length)),
            ),
            names.length > 0
              ? h('div', { className: 'tg-chips' }, ...names.map((name) => chip(name, live)))
              : h('div', { className: 'tg-empty' }, live ? '没有常驻工具' : '尚未命中分组'),
          )

        return h(
          'div',
          { ref: wrapRef, style: { position: 'relative', display: 'inline-flex', alignItems: 'center', order: 9 } },
          h('style', null, TG_BADGE_CSS),
          h(
            'button',
            {
              type: 'button',
              title: '本会话已注入的工具',
              'aria-expanded': open,
              className: 'tg-badge',
              onClick: () => setOpen((value) => !value),
            },
            h(
              'svg',
              {
                width: 13,
                height: 13,
                viewBox: '0 0 24 24',
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 1.85,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
                'aria-hidden': true,
                style: { display: 'block' },
              },
              h('path', { d: 'M4 7h16M7 12h10M10 17h4' }),
            ),
            h('span', null, String(session.count ?? 0)),
          ),
          open
            ? h(
                'div',
                { className: 'tg-panel', role: 'dialog', 'aria-label': '本会话注入的工具' },
                h(
                  'div',
                  { className: 'tg-panel-head' },
                  h(
                    'svg',
                    {
                      width: 14,
                      height: 14,
                      viewBox: '0 0 24 24',
                      fill: 'none',
                      stroke: 'currentColor',
                      strokeWidth: 2,
                      strokeLinecap: 'round',
                      strokeLinejoin: 'round',
                      'aria-hidden': true,
                      style: { display: 'block', flex: 'none' },
                    },
                    h('path', { d: 'M4 4h16l-6 7.5V20l-4-2.5v-6z' }),
                  ),
                  h('span', { className: 'tg-panel-title' }, '本会话注入'),
                ),
                h(
                  'div',
                  { className: 'tg-meta' },
                  h('span', { className: 'tg-metric' }, h('b', null, String(session.count ?? 0)), '个工具'),
                  h('span', { className: 'tg-metric' }, h('b', null, Number(session.chars ?? 0).toLocaleString()), '字符'),
                ),
                h(
                  'div',
                  { className: 'tg-list' },
                  section('常驻', pinned, true),
                  section('按需', onDemand, false),
                  activeGroups.length > 0
                    ? h(
                        'div',
                        { className: 'tg-sec' },
                        h('div', { className: 'tg-sec-head' }, '命中分组'),
                        h(
                          'div',
                          { className: 'tg-groups' },
                          ...activeGroups.map((name) => h('span', { key: name, className: 'tg-group' }, name)),
                        ),
                      )
                    : null,
                ),
                h('div', { className: 'tg-foot' }, '按需工具在命中分组关键词或模型申请时追加，下一轮才开始计入上下文。'),
              )
            : null,
        )
      }

      // ==================== 设置页签图标 ====================
      //
      // DSH 0.2.x 起设置外壳提供了官方 slot `settings.section.icon`：按 section id
      // 匹配（id 对不上不渲染），注册了图标就替换掉外壳的默认齿轮 fallback。
      // 旧做法（按按钮文字打标记 + CSS mask 盖住齿轮）已废弃：外壳现在把导航图标
      // 包在 span 里，原先的 `> svg:first-child` 隐藏规则不再命中，页签会同时画出
      // 插件图标和齿轮。
      /** 漏斗：按分组规则筛出真正要披露的工具（24 格 / stroke 2 / currentColor）。 */
      function ToolGateNavIcon({ size = 16 }) {
        return h(
          'svg',
          {
            width: size,
            height: size,
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 2,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            'aria-hidden': 'true',
            focusable: 'false',
            style: { display: 'block' },
          },
          h('path', { d: 'M4 4h16l-6 7.5V20l-4-2.5v-6z' }),
        )
      }

      // ==================== 注册 ====================

      function apply(ctx) {
        // activate 阶段抛任何异常，都会被判定成「entry 未激活」→ 整个 web boot 失败、
        // 界面起不来。所以这里再包一层：apply 永不抛。
        try {
          activate(ctx)
        } catch (error) {
          try {
            ctx?.logger?.warn?.(`[tool-gate] apply 失败：${error?.message ?? error}`)
          } catch {
            /* ignore */
          }
        }
      }

      /** 真正的注册逻辑；由 apply 包一层保证异常不外泄。 */
      function activate(ctx) {
        const slots = ctx?.slots
        if (slots === undefined || typeof slots.inject !== 'function') return

        const register = (slotName, descriptor, Component, label) => {
          // inject 的回调是**稍后**才执行的（等该 slot 被声明），所以里面的 register
          // 必须自己再包一层 —— 外层 try 抓不到延迟回调里的异常。
          try {
            slots.inject(slotName, () => {
              try {
                return slots.register({ name: slotName, ...descriptor }, Component)
              } catch (error) {
                try {
                  ctx?.logger?.warn?.(`[tool-gate] ${label} 注册失败：${error?.message ?? error}`)
                } catch {
                  /* ignore */
                }
                return undefined
              }
            })
          } catch (error) {
            try {
              ctx?.logger?.warn?.(`[tool-gate] ${label} 注入失败：${error?.message ?? error}`)
            } catch {
              /* ignore */
            }
          }
        }

        register('settings.section', { id: 'tool-gate', order: 90, label: () => '工具披露', inject: () => ({}) }, SettingsSection, '设置页签')
        // 官方图标 slot：id 与上面的 section 一致，外壳据此替换掉自己的默认齿轮图标。
        register('settings.section.icon', { id: 'tool-gate', order: 90, label: () => '工具披露' }, ToolGateNavIcon, '设置页签图标')
        register(
          'conversation.composer.dock',
          { id: 'tool-gate-badge', order: 20, inject: (sessionId) => ({ sessionId }) },
          ToolBadge,
          '状态栏图标',
        )
      }

      // 这里的 inject 是**服务名**（不是模块 id），跟 package.json 的 dsh.client.inject
      // （那个是模块加载依赖）是两回事。不声明 slots，cordis 就不会把 ctx.slots 注入进来，
      // activate() 第一行就 return —— 表现是「插件不崩，但界面上什么都没有」。
      return { name: 'dsh-tool-gate', inject: ['slots'], apply }
