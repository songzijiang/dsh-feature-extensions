// 由 tools/sync-upstream.mjs 从 dsh-multi-workspace/lib/client.js 机械切出。
// 这是一个**函数体**：调用方负责包成 function createXxx(require) { ... }。
// 改这里 = 改该功能的客户端实现；上游目录只作为对照，不参与构建。

    const React = require('react')
    const h = React.createElement
    let ReactDOM = null
    try {
      ReactDOM = require('react-dom')
    } catch {
      ReactDOM = null
    }

    const STATE_URL = '/api/multi-workspace/state'
    const FOLDERS_URL = '/api/multi-workspace/folders'
    const PICK_URL = '/api/multi-workspace/pick'

    const ROLE_LABEL = { primary: '主目录', additional: '附加', state: '状态' }

    /**
     * 安全地读一个 Cordis 服务。
     *
     * 必须走 `ctx.get(name)`：插件根 ctx 是代理，直接点属性（`ctx.uiWorkspace`）在服务
     * 没声明进 inject 时会抛错，而组件渲染路径上任何一次抛出都会让整个 slot entry 崩掉
     * （按钮直接消失）。读不到只返回 undefined，交给上层降级。
     */
    function safeService(ctx, name) {
      try {
        if (typeof ctx?.get === 'function') return ctx.get(name)
        return ctx?.[name]
      } catch {
        return undefined
      }
    }

    /** 取官方目录选择器；不可用时退回系统目录对话框。 */
    function resolvePickDirectory(ctx) {
      try {
        const service = safeService(ctx, 'uiWorkspace')
        if (service === undefined || service === null) return { reason: 'unavailable' }
        let pick
        try {
          pick = service.pickDirectory
        } catch {
          return { reason: 'unavailable' }
        }
        if (typeof pick !== 'function') {
          return { reason: 'unavailable' }
        }
        return { pick: () => pick.call(service) }
      } catch {
        return { reason: 'unavailable' }
      }
    }

    async function fetchState(input = {}) {
      const params = new URLSearchParams()
      if (typeof input.cwd === 'string' && input.cwd.length > 0) params.set('cwd', input.cwd)
      if (input.sessionId !== undefined && input.sessionId !== null && String(input.sessionId).length > 0) {
        params.set('sessionId', String(input.sessionId))
      }
      const query = params.toString()
      const url = query.length > 0 ? `${STATE_URL}?${query}` : STATE_URL
      const response = await fetch(url, {
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return response.json()
    }

    async function postFolders(body) {
      const response = await fetch(FOLDERS_URL, {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || data?.ok !== true) throw new Error(data?.error ?? `HTTP ${response.status}`)
      return data
    }

    /**
     * 尽力在客户端侧解析当前会话的工作目录。
     *
     * 注意：客户端 `ctx.sessions` 没有 `list()`（只有 binding / scope / retain 等），
     * 所以这里只能读 `binding(id)`。解析不出来不算错误——宿主会拿 sessionId 自己查，
     * 前端还有「手动选择工作区」的退路。
     */
    function readCwd(ctx, sessionId) {
      if (!sessionId) return undefined
      try {
        const binding = safeService(ctx, 'sessions')?.binding?.(sessionId)
        const candidates = [
          binding?.cwd,
          binding?.session?.cwd,
          binding?.session?.header?.cwd,
          binding?.header?.cwd,
        ]
        for (const value of candidates) {
          if (typeof value === 'string' && value.length > 0) return value
        }
      } catch {
        /* 服务形态不同就交给宿主解析 */
      }
      return undefined
    }

    const STYLE_ID = 'dsh-multi-workspace-style'
    const CSS = `
.mws-trigger {
  display: inline-flex; align-items: center; gap: 4px;
  height: 24px; padding: 0 7px; margin: 0 2px;
  border: none; border-radius: 6px; background: transparent;
  color: var(--dsw-alias-label-secondary); cursor: pointer;
  font-size: 12px; line-height: 1; user-select: none;
}
.mws-trigger:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.mws-trigger[data-open="true"] { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.mws-trigger svg { display: block; }
.mws-badge { font-variant-numeric: tabular-nums; letter-spacing: 0; }

.mws-backdrop { position: fixed; inset: 0; z-index: 2147483000; background: transparent; }
.mws-panel {
  position: fixed; z-index: 2147483001;
  width: 460px; max-width: calc(100vw - 24px); max-height: min(520px, calc(100vh - 120px));
  display: flex; flex-direction: column;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.18);
  font-size: 13px; line-height: 20px;
  overflow: hidden;
}
.mws-head {
  display: flex; align-items: center; gap: 8px;
  padding: 12px 14px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.mws-title { font-weight: 600; font-size: 13px; flex: none; }
.mws-sub { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.mws-select {
  height: 26px; max-width: 220px; padding: 0 6px; min-width: 0;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px;
  background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary);
  font-size: 12px; outline: none; cursor: pointer;
}
.mws-select:focus { border-color: var(--dsw-alias-brand-primary); }
.mws-body { padding: 6px 8px 10px; overflow: auto; }
.mws-row {
  display: flex; align-items: center; gap: 8px;
  padding: 6px; border-radius: 8px;
}
.mws-row:hover { background: var(--dsw-alias-bg-layer-2); }
.mws-role {
  flex: none; width: 44px; text-align: center;
  font-size: 11px; line-height: 16px; padding: 0 4px; border-radius: 4px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary);
}
.mws-role[data-role="primary"] { color: var(--dsw-alias-brand-primary); }
.mws-role[data-role="state"] { color: var(--dsw-alias-state-warn-primary); }
.mws-path {
  flex: 1 1 auto; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px;
}
.mws-x {
  flex: none; border: none; background: transparent; cursor: pointer;
  color: var(--dsw-alias-label-secondary); font-size: 14px; line-height: 16px;
  width: 22px; height: 22px; border-radius: 6px;
}
.mws-x:hover { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-state-error-primary); }
.mws-remove {
  flex: none; height: 22px; padding: 0 8px; border-radius: 6px; cursor: pointer;
  border: 1px solid transparent; background: transparent;
  color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 22px;
}
.mws-remove:hover:not(:disabled) {
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-state-error-primary);
}
.mws-remove:disabled { opacity: 0.5; cursor: default; }
.mws-copy {
  flex: none; height: 22px; padding: 0 8px; border-radius: 6px; cursor: pointer;
  border: 1px solid transparent; background: transparent;
  color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 22px;
  min-width: 52px; white-space: nowrap;
}
.mws-copy:hover { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.mws-copy[data-copied="true"] { color: var(--dsw-alias-brand-primary); }
.mws-empty { padding: 10px 8px; color: var(--dsw-alias-label-secondary); }
.mws-foot { border-top: 1px solid var(--dsw-alias-border-l1); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
.mws-add { display: flex; gap: 8px; }
.mws-input {
  flex: 1 1 auto; min-width: 0; height: 30px; padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px;
  outline: none;
}
.mws-input:focus { border-color: var(--dsw-alias-brand-primary); }
.mws-btn {
  flex: none; height: 30px; padding: 0 12px; border-radius: 8px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary); font-size: 12px;
}
.mws-btn:hover:not(:disabled) { border-color: var(--dsw-alias-border-l2); }
.mws-btn:disabled { opacity: 0.5; cursor: default; }
.mws-btn-primary {
  width: 100%; height: 32px;
  background: transparent;
  border: 1px dashed var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
}
.mws-btn-primary:hover:not(:disabled) {
  background: var(--dsw-alias-bg-layer-2);
  border-style: solid;
  border-color: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-label-primary);
}
.mws-hint { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; }
.mws-error { color: var(--dsw-alias-state-error-primary); font-size: 12px; }
`

    function ensureStyleElement() {
      if (typeof document === 'undefined') return
      if (document.getElementById(STYLE_ID)) return
      const element = document.createElement('style')
      element.id = STYLE_ID
      element.textContent = CSS
      ;(document.head || document.body)?.appendChild(element)
    }

    function removeStyleElement() {
      if (typeof document === 'undefined') return
      const node = document.getElementById(STYLE_ID)
      if (node) node.remove()
    }

    function useStyleElement() {
      React.useEffect(() => {
        ensureStyleElement()
      }, [])
    }

    function FolderIcon(size) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, style: { display: 'block' },
      },
      h('path', { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z' }))
    }

    /** 渲染兜底：插件 UI 出任何错都不能把整个 slot entry 弄没。 */
    function createBoundary() {
      return class MultiWorkspaceBoundary extends React.Component {
        constructor(props) {
          super(props)
          this.state = { failed: false }
        }

        static getDerivedStateFromError() {
          return { failed: true }
        }

        componentDidCatch(error) {
          try {
            console.warn('[multi-workspace] UI 渲染失败', error)
          } catch {
            /* ignore */
          }
        }

        render() {
          if (this.state.failed) return null
          return this.props.children
        }
      }
    }

    /** 复制文本到剪贴板：优先异步 Clipboard API，失败退回隐藏 textarea + execCommand。 */
    async function copyText(text) {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch {
        /* 非安全上下文或权限被拒时走兜底 */
      }
      if (typeof document === 'undefined') return false
      const previous = document.activeElement
      let area
      try {
        area = document.createElement('textarea')
        area.value = text
        area.setAttribute('readonly', '')
        area.style.position = 'fixed'
        area.style.top = '-9999px'
        area.style.opacity = '0'
        ;(document.body || document.documentElement)?.appendChild(area)
        area.focus({ preventScroll: true })
        area.select()
        area.setSelectionRange(0, text.length)
        const ok = typeof document.execCommand === 'function' && document.execCommand('copy')
        return ok === true
      } catch {
        return false
      } finally {
        try {
          area?.remove()
        } catch {
          /* ignore */
        }
        try {
          if (previous && previous !== document.body && typeof previous.focus === 'function') {
            previous.focus({ preventScroll: true })
          }
        } catch {
          /* 恢复焦点失败不影响复制结果 */
        }
      }
    }

    function createTrigger(ctx) {
      return function MultiWorkspaceTrigger(props) {
        useStyleElement()
        const sessionId = props?.sessionId
        const [open, setOpen] = React.useState(false)
        const [state, setState] = React.useState(null)
        const [error, setError] = React.useState(null)
        const [busy, setBusy] = React.useState(false)
        const [draft, setDraft] = React.useState('')
        const [manual, setManual] = React.useState(false)
        const [position, setPosition] = React.useState(null)
        const [copiedKey, setCopiedKey] = React.useState(null)
        const copyTimerRef = React.useRef(null)
        const buttonRef = React.useRef(null)

        const cwd = React.useMemo(() => readCwd(ctx, sessionId), [ctx, sessionId])
        const [activeId, setActiveId] = React.useState(null)

        const resetCopied = () => {
          if (copyTimerRef.current !== null) {
            clearTimeout(copyTimerRef.current)
            copyTimerRef.current = null
          }
          setCopiedKey(null)
        }

        React.useEffect(() => {
          setActiveId(null)
          resetCopied()
        }, [sessionId, cwd])

        React.useEffect(() => () => {
          if (copyTimerRef.current !== null) {
            clearTimeout(copyTimerRef.current)
            copyTimerRef.current = null
          }
        }, [])

        const load = React.useCallback(async () => {
          try {
            setError(null)
            const data = await fetchState({ cwd, sessionId })
            // 宿主偶尔解析不到会话（比如刚好在上下文切换）时，不要丢掉上一次的定位结果，
            // 否则按钮上的数字会在真实值和一个不相干的值之间来回跳。
            setState(prev => {
              if (data && !data.current && !data.resolvedCwd && prev?.current) {
                return { ...data, current: prev.current }
              }
              return data
            })
          } catch (cause) {
            setError(cause?.message ?? String(cause))
          }
        }, [cwd, sessionId])

        React.useEffect(() => {
          if (!open) return undefined
          void load()
          return undefined
        }, [open, load])

        // 挂载时先取一次，让按钮上的文件夹数字一开始就是对的。
        React.useEffect(() => {
          void load()
        }, [load])

        const openPanel = () => {
          const rect = buttonRef.current?.getBoundingClientRect?.()
          if (rect) {
            const right = Math.max(8, Math.min(window.innerWidth - rect.right, window.innerWidth - 472))
            // 按钮在作曲行底部：下方没有空间时向上展开，否则面板会被作曲区裁掉。
            const approximateHeight = 430
            const spaceBelow = window.innerHeight - rect.bottom
            if (spaceBelow < approximateHeight) {
              setPosition({ right, bottom: Math.max(8, window.innerHeight - rect.top + 8) })
            } else {
              setPosition({ right, top: rect.bottom + 8 })
            }
          }
          setOpen(true)
        }

        const close = () => {
          setOpen(false)
          setDraft('')
          resetCopied()
        }

        React.useEffect(() => {
          if (!open) return undefined
          const onKey = (event) => {
            if (event.key === 'Escape') close()
          }
          window.addEventListener('keydown', onKey)
          return () => window.removeEventListener('keydown', onKey)
        }, [open])

        const mutate = async (body) => {
          setBusy(true)
          try {
            setError(null)
            await postFolders(body)
            await load()
            setDraft('')
          } catch (cause) {
            setError(cause?.message ?? String(cause))
          } finally {
            setBusy(false)
          }
        }

        const copyFolderPath = async (key, path) => {
          if (typeof path !== 'string' || path.length === 0) return
          const ok = await copyText(path)
          if (!ok) {
            resetCopied()
            setError('复制失败：剪贴板不可用')
            return
          }
          setError(null)
          setCopiedKey(key)
          if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
          copyTimerRef.current = setTimeout(() => {
            copyTimerRef.current = null
            setCopiedKey(null)
          }, 1500)
        }

        const picker = React.useMemo(() => resolvePickDirectory(ctx), [ctx])
        const canPick = typeof picker.pick === 'function'

        /**
         * 打开目录选择器并加入当前工作区。
         * 两条路：官方 `uiWorkspace.pickDirectory()`，失败则走宿主侧的 Electron 原生对话框。
         * 两条都不通才露出手动输入。
         */
        const pickFolder = async () => {
          if (!target || busy) return
          setBusy(true)
          try {
            setError(null)
            let picked
            let hostFailed = false

            // ① 优先宿主路由：它会先把 DSH 窗口提到最前，系统对话框不会被主窗口压住。
            try {
              const response = await fetch(PICK_URL, {
                method: 'POST',
                cache: 'no-store',
                credentials: 'same-origin',
                headers: { Accept: 'application/json' },
              })
              const data = await response.json().catch(() => ({}))
              if (response.ok) {
                if (typeof data?.path === 'string' && data.path.length > 0) {
                  picked = data.path
                } else {
                  // 用户在系统对话框里点了取消：正常结束，不再弹第二次。
                  return
                }
              } else {
                hostFailed = true
                setError(`系统目录选择器失败：${data?.error ?? `HTTP ${response.status}`}`)
              }
            } catch (error) {
              hostFailed = true
              setError(`系统目录选择器失败：${error?.message ?? error}`)
            }

            // ② 宿主路子不通再退回官方 picker。
            if (hostFailed && canPick) {
              try {
                picked = await picker.pick()
              } catch (error) {
                setError(`官方目录选择器失败：${error?.message ?? error}`)
              }
            }

            if (typeof picked !== 'string' || picked.length === 0) {
              setManual(true)
              return
            }
            await postFolders({ workspaceId: target.workspaceId, action: 'add', path: picked })
            await load()
            setManual(false)
          } catch (cause) {
            setError(cause?.message ?? String(cause))
            setManual(true)
          } finally {
            setBusy(false)
          }
        }

        const workspaces = Array.isArray(state?.workspaces) ? state.workspaces : []
        const autoCurrent = state?.current ?? null
        const manualCurrent = activeId ? workspaces.find(item => item.workspaceId === activeId) : undefined
        // 徽标只认「真正定位到的当前工作区」，不被兜底或下拉框手动选择污染 —— 否则定位偶尔失败一次，
        // 数字就会从真实值跳到别的工作区的值，看起来像在乱变。
        const located = autoCurrent
        // 面板显示目标：优先服从用户手动选择，未手动选时使用自动定位，定位失败再退到第一个工作区。
        const target = manualCurrent ?? autoCurrent ?? workspaces[0] ?? null
        const count = located?.folderCount ?? 0
        const drifted = state !== null && located === null && manualCurrent === undefined

        const trigger = h('button', {
          ref: buttonRef,
          type: 'button',
          className: 'mws-trigger',
          'data-mws-trigger': 'true',
          title: located ? `工作区「${located.title}」：${count} 个根文件夹` : '工作区文件夹',
          'aria-label': '工作区文件夹',
          'aria-expanded': open ? 'true' : 'false',
          'data-open': open ? 'true' : 'false',
          onClick: () => (open ? close() : openPanel()),
        },
        FolderIcon(14),
        count > 0 ? h('span', { className: 'mws-badge' }, String(count)) : null)

        if (!open) return trigger

        const rows = Array.isArray(target?.allFolders) ? target.allFolders : []
        const body = rows.length === 0
          ? h('div', { className: 'mws-empty' }, state === null ? '正在读取…' : '这个工作区还没有文件夹。')
          : rows.map(entry => {
            const key = `${entry.role}:${entry.path}`
            const copied = copiedKey === key
            return h('div', { className: 'mws-row', key },
              h('span', { className: 'mws-role', 'data-role': entry.role }, ROLE_LABEL[entry.role] ?? entry.role),
              h('span', { className: 'mws-path', title: entry.path }, entry.path),
              h('button', {
                type: 'button',
                className: 'mws-copy',
                title: '复制目录路径',
                'aria-label': `复制目录路径：${entry.path}`,
                'data-copied': copied ? 'true' : 'false',
                onClick: () => void copyFolderPath(key, entry.path),
              }, copied ? '已复制' : '复制'),
              entry.role === 'additional'
                ? h('button', {
                  type: 'button',
                  className: 'mws-remove',
                  title: '移除这个文件夹',
                  disabled: busy,
                  onClick: () => void mutate({ workspaceId: target.workspaceId, action: 'remove', path: entry.path }),
                }, '移除')
                : null)
          })

        const workspacePicker = workspaces.length > 1
          ? h('select', {
            className: 'mws-select',
            value: target?.workspaceId ?? '',
            title: '切换要管理的工作区',
            onChange: (event) => setActiveId(event.target.value || null),
          }, workspaces.map(item => h('option', {
            key: item.workspaceId,
            value: item.workspaceId,
          }, `${item.title}（${item.folderCount}）`)))
          : null

        const panel = h('div', {
          className: 'mws-panel',
          style: position
            ? (position.bottom !== undefined
              ? { right: position.right, bottom: position.bottom }
              : { right: position.right, top: position.top })
            : { right: 16, bottom: 96 },
          role: 'dialog',
          'aria-label': '工作区文件夹',
        },
        h('div', { className: 'mws-head' },
          h('span', { className: 'mws-title' }, '工作区文件夹'),
          workspacePicker,
          h('span', { style: { flex: '1 1 auto' } }),
          h('button', { type: 'button', className: 'mws-x', title: '关闭', onClick: close }, '×')),
        h('div', { className: 'mws-body' }, body),
        h('div', { className: 'mws-foot' },
          error ? h('div', { className: 'mws-error' }, error) : null,
          drifted ? h('div', { className: 'mws-hint' }, '没定位到这个会话的工作区，先手动选一个再管理。') : null,
          target
            ? h(React.Fragment, null,
              h('button', {
                type: 'button',
                className: 'mws-btn mws-btn-primary',
                disabled: busy,
                onClick: () => void pickFolder(),
              }, busy ? '处理中…' : '＋ 添加文件夹…'),
              manual
                ? h('div', { className: 'mws-add' },
                  h('input', {
                    className: 'mws-input',
                    placeholder: '输入已存在文件夹的绝对路径',
                    value: draft,
                    spellCheck: false,
                    onChange: (event) => setDraft(event.target.value),
                    onKeyDown: (event) => {
                      if (event.key === 'Enter' && draft.trim().length > 0 && !busy) {
                        void mutate({ workspaceId: target.workspaceId, action: 'add', path: draft.trim() })
                      }
                    },
                  }),
                  h('button', {
                    type: 'button',
                    className: 'mws-btn',
                    disabled: busy || draft.trim().length === 0,
                    onClick: () => void mutate({ workspaceId: target.workspaceId, action: 'add', path: draft.trim() }),
                  }, '添加'))
                : null)
            : null,
          h('div', { className: 'mws-hint' },
            !target
              ? '暂未获取到工作区信息，请确认该功能已开启。'
              : '添加后的目录将作为当前会话的授权读写根目录；系统目录与凭据目录受安全策略保护，不可添加。')))

        const host = typeof document !== 'undefined' ? document.body : null
        const overlay = h(React.Fragment, null,
          h('div', { className: 'mws-backdrop', onClick: close }),
          panel)

        return h(React.Fragment, null,
          trigger,
          ReactDOM && host && typeof ReactDOM.createPortal === 'function'
            ? ReactDOM.createPortal(overlay, host)
            : overlay)
      }
    }

    return {
      inject: ['slots', 'sessions'],
      apply(ctx) {
        ensureStyleElement()
        const Trigger = createTrigger(ctx)
        const Boundary = createBoundary()
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'multi-workspace',
          order: 20,
        }, (props) => h(Boundary, null, h(Trigger, props))))
        if (typeof ctx.effect === 'function') {
          ctx.effect(() => () => {
            removeStyleElement()
          })
        }
      },
    }
