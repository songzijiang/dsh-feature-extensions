// 由 tools/sync-upstream.mjs 从 dsh-deepseek-usage/lib/client.js 机械切出。
// 这是一个**函数体**：调用方负责包成 function createXxx(require) { ... }。
// 改这里 = 改该功能的客户端实现；上游目录只作为对照，不参与构建。

    var module = { exports: {} }

    // ============================================================
    // 半边 A：花费显示（原 dsh-turn-cost/lib/client.js）
    // ============================================================
    var spendModule = (function () {
    var module = { exports: {} }

    // 版本探针：宿主对 bundle 响应体做了记忆化、浏览器侧又是 immutable 强缓存，所以
    // 「页面里跑的是哪一版」只能靠代码自己报。浏览器 Console 里敲 window.__DSTC_REV__
    // 就能确认新代码有没有真的进到这个页面。
    var REV = '0.5.4'
    try {
      if (typeof window !== 'undefined' && window !== null) window.__DSTC_REV__ = REV
      window.__DSDU_REV__ = REV
    } catch (error) {
      // 探针失败不影响功能
    }

    var React = require('react')
    // portal 不是必需的：拿不到 react-dom 就让弹层就地渲染（见 renderPanel）。
    var ReactDOM = null
    try {
      ReactDOM = require('react-dom')
    } catch (error) {
      ReactDOM = null
    }

    // ------------------------------------------------------------ pricing
    // 与宿主半边 lib/pricing.mjs、旧注入片段 lib/turn-cost.fragment.js 三处同源，
    // tools/selftest-client.mjs 会把两边逐字段对账。改价三处一起改。

    /** 只对 DeepSeek 官方渠道计价。 */
    var OFFICIAL_PROVIDERS = ['deepseek', 'deepseek-official']
    /** 北京时间高峰窗口（分钟）：工作日 09:00-12:00、14:00-18:00。 */
    var PEAK_WINDOWS = [[9 * 60, 12 * 60], [14 * 60, 18 * 60]]
    var BEIJING_OFFSET_MS = 8 * 3600000
    /** deepseek-v4-pro 自该时刻（北京时间 2026-09-14 12:00）起由 Flash 承接。 */
    var PRO_FOLDED_AT_MS = Date.UTC(2026, 8, 14, 4, 0)
    /** CNY / 百万 tokens。 */
    var FLASH_PRICE = {
      cacheHit: { offPeak: 0.02, peak: 0.04 },
      inputMiss: { offPeak: 1, peak: 2 },
      output: { offPeak: 4, peak: 8 }
    }
    var PRO_PRICE = {
      cacheHit: { offPeak: 0.15, peak: 0.3 },
      inputMiss: { offPeak: 4.5, peak: 9 },
      output: { offPeak: 13.5, peak: 27 }
    }

    /** 北京时间是否处于高峰计价时段。 */
    function isPeak(atMs) {
      var shifted = new Date(atMs + BEIJING_OFFSET_MS)
      var weekday = shifted.getUTCDay()
      if (weekday < 1 || weekday > 5) return false
      var minute = shifted.getUTCHours() * 60 + shifted.getUTCMinutes()
      for (var i = 0; i < PEAK_WINDOWS.length; i += 1) {
        if (minute >= PEAK_WINDOWS[i][0] && minute < PEAK_WINDOWS[i][1]) return true
      }
      return false
    }

    /** 型号对应的价目行；未知型号按 flash 档（与平台口径一致）。 */
    function priceFor(model, atMs) {
      if (typeof model === 'string' && model.indexOf('v4-pro') >= 0 && atMs < PRO_FOLDED_AT_MS) return PRO_PRICE
      return FLASH_PRICE
    }

    /** 金额显示：小额保留更多位，避免一律显示 ¥0.00（弹层明细用，保留可核对精度）。 */
    function money(value) {
      var number = Number(value)
      if (!(number > 0)) return '¥0'
      if (number >= 1) return '¥' + number.toFixed(2)
      if (number >= 0.01) return '¥' + number.toFixed(3)
      if (number >= 0.0001) return '¥' + number.toFixed(4)
      return '<¥0.0001'
    }

    /** 胶囊金额：固定两位小数（¥0.081 → ¥0.08），且不带约等号。 */
    function moneyShort(value) {
      var number = Number(value)
      if (!isFinite(number) || number <= 0) return '¥0.00'
      return '¥' + number.toFixed(2)
    }

    /** 精确 token 计数（千分位）。 */
    function count(value) {
      var number = Number(value)
      if (!isFinite(number) || number <= 0) return '0'
      return String(Math.round(number)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    }

    /** 单价文案：rate 是「元 / 百万 tok」。 */
    function unit(rate) {
      return '¥' + rate + ' / 百万 tok'
    }

    /**
     * 把一轮（或投影里的累计桶）折算成花费明细。
     *
     * 本轮：拿不到路由、路由不止一条、或不是 DeepSeek 官方渠道时返回 null —— 宁可不
     * 显示，也不拿别的渠道的 token 去套 DeepSeek 的价目表。
     *
     * 契约上 `cacheReadTokens` / `cacheWriteTokens` 只在「每个 attempt 都上报」时才存在；
     * 缺失说明证据不完整，这里按 0 计（与 0.2.x 一致），但会把差额作为 `unreportedTokens`
     * 交给界面标注出来，避免用户以为显示的是全额。
     *
     * @param usage - TurnTokenUsage（uncachedInputTokens / outputTokens / cache* / routes）。
     * @param atMs - 计价时刻（本轮用本轮结束时刻）。
     * @returns {{total:number, rows:Array, peak:boolean, route:object, atMs:number, unreportedTokens:number}|null}
     */
    function turnCostOf(usage, atMs) {
      if (usage === null || typeof usage !== 'object') return null
      var routes = usage.routes
      if (!Array.isArray(routes) || routes.length !== 1) return null
      var route = routes[0]
      if (route === null || typeof route !== 'object') return null
      if (OFFICIAL_PROVIDERS.indexOf(route.provider) < 0) return null
      var at = typeof atMs === 'number' && isFinite(atMs) ? atMs : Date.now()
      var peak = isPeak(at)
      var column = peak ? 'peak' : 'offPeak'
      var price = priceFor(route.model, at)
      var buckets = [
        { id: 'input', label: '未缓存输入', tokens: usage.uncachedInputTokens, rate: price.inputMiss[column] },
        { id: 'cacheRead', label: '缓存命中', tokens: usage.cacheReadTokens, rate: price.cacheHit[column] },
        { id: 'cacheWrite', label: '缓存写入', tokens: usage.cacheWriteTokens, rate: price.inputMiss[column] },
        { id: 'output', label: '输出', tokens: usage.outputTokens, rate: price.output[column] }
      ]
      var rows = []
      var total = 0
      var seen = 0
      for (var i = 0; i < buckets.length; i += 1) {
        var tokens = typeof buckets[i].tokens === 'number' && isFinite(buckets[i].tokens) ? buckets[i].tokens : 0
        if (tokens <= 0) continue
        var cost = (tokens * buckets[i].rate) / 1e6
        total += cost
        seen += tokens
        rows.push({ id: buckets[i].id, label: buckets[i].label, tokens: tokens, rate: buckets[i].rate, cost: cost })
      }
      var totalTokens = typeof usage.totalTokens === 'number' && isFinite(usage.totalTokens) ? usage.totalTokens : seen
      return {
        total: total,
        rows: rows,
        peak: peak,
        route: route,
        atMs: at,
        unreportedTokens: totalTokens > seen ? totalTokens - seen : 0
      }
    }

    /** 取整轮的四个 token 桶（累计弹层用）。 */
    function bucketRows(value) {
      return [
        { id: 'input', label: '未缓存输入', tokens: value.uncachedInputTokens },
        { id: 'cacheRead', label: '缓存命中', tokens: value.cacheReadTokens },
        { id: 'cacheWrite', label: '缓存写入', tokens: value.cacheWriteTokens },
        { id: 'output', label: '输出', tokens: value.outputTokens }
      ].filter(function (row) {
        return typeof row.tokens === 'number' && row.tokens > 0
      })
    }

    // ------------------------------------------------------------ 数据选择

    /**
     * 在聊天快照里找「本条消息就是 closing 消息」的那个 turn-tail 节点数据。
     *
     * 一轮只渲染一颗胶囊：同一轮里更早的 assistant 消息返回 undefined（不占位）。
     * 返回的是快照内部的对象引用，快照不变则引用不变 —— 满足 useSyncExternalStore 的
     * getSnapshot 稳定性要求（选择器里绝不新建对象）。
     *
     * 代价是每轮一次 O(节点数) 扫描（官方只在每轮的 turn-tail 上渲染这个条目一次）。
     * 量级上 N 是已加载窗口的节点数、M 是一屏的轮数，实测可接受；将来若成热点，
     * 可在宿主投影里直接给出 messageId → turn 的索引。
     *
     * @param snapshot - ChatSnapshot（useChat 的输入）。
     * @param messageId - 本动作行所属的 durable message id。
     * @returns TurnTailChatData 或 undefined。
     */
    function closingTurnTailOf(snapshot, messageId) {
      if (snapshot === null || typeof snapshot !== 'object') return undefined
      if (typeof messageId !== 'string' || messageId.length === 0) return undefined
      var store = snapshot.nodes
      if (store === null || typeof store !== 'object' || typeof store.values !== 'function') return undefined
      var nodes = store.values()
      for (var i = 0; i < nodes.length; i += 1) {
        var node = nodes[i]
        if (node === null || typeof node !== 'object' || node.kind !== 'turn-tail') continue
        var data = node.data
        if (data === null || typeof data !== 'object') continue
        var closing = data.closing
        var finalNode = closing === null || closing === undefined ? undefined : closing.finalNode
        if (finalNode === null || finalNode === undefined) continue
        if (finalNode.messageId !== messageId) continue
        return data
      }
      return undefined
    }

    /**
     * 本轮计价时刻：优先用 closing 那条 assistant 消息自己的时间（旧补丁口径一致），
     * 取不到才回退 turn-tail 的 time（= turn/end）。
     */
    function turnTailTime(data) {
      if (data === null || data === undefined || typeof data !== 'object') return undefined
      var closing = data.closing
      var finalNode = closing === null || closing === undefined ? undefined : closing.finalNode
      if (finalNode !== null && finalNode !== undefined && typeof finalNode.time === 'number') return finalNode.time
      return typeof data.time === 'number' ? data.time : undefined
    }

    // ------------------------------------------------------------ 与旧补丁互斥

    /**
     * 旧补丁（0.2.x 注入到客户端包里的那段代码）是否在页面里活着。
     *
     * 它以 `style[data-dsh-turn-cost]` 为标记（见 lib/turn-cost.fragment.js）。标记出现
     * 说明这个页面加载的客户端包带补丁，它自己已经渲染了本轮与累计两颗胶囊，本插件让位。
     * 桌面版加载的是 app.asar 内嵌的客户端包，永远没有这个标记，照常显示。
     */
    var legacyPatchSeen = false

    function legacyPatchActive() {
      if (legacyPatchSeen) return true
      if (typeof document === 'undefined' || document === null || typeof document.querySelector !== 'function') return false
      if (document.querySelector('style[data-dsh-turn-cost]') === null) return false
      legacyPatchSeen = true
      return true
    }

    // ------------------------------------------------------------ 动作行归位
    //
    // 官方那一行的顺序是：copy → extraActions（插件唯一空位）→ branch → 用量 → 时间。
    // 插槽层面没有比 extraActions 更靠右的位置，所以渲染后按 DOM 归位到「用量之后、
    // 时间之前」；官方改行结构时最差也只是退回原位，不会消失。

    /**
     * 该元素是不是官方的 flex 动作行。
     *
     * 只认「插件位的直接父元素」这一类名（`<hash>_actions`）+ 运行时 display:flex 双条件：
     * 官方给插件位套了 wrapper 时宁可不动，也不跨层级搬节点。
     */
    function isFlexActionRow(node) {
      if (node === null || node === undefined) return false
      var rowClass = typeof node.className === 'string' ? node.className : ''
      if (!/(?:^|\s)[A-Za-z0-9_-]+_actions(?:\s|$)/.test(rowClass)) return false
      try {
        if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return false
        var display = window.getComputedStyle(node).display
        return display === 'flex' || display === 'inline-flex'
      } catch (error) {
        return false
      }
    }

    /**
     * 该行的时钟元素：官方 CSS module 下类名形如 `<hash>_timeEnd` / `<hash>_timeStart`。
     *
     * 桌面版把用量胶囊与时钟**一起包进了 `<hash>_endInfo` 容器**，所以不能只看行的直接
     * 子元素，要在整棵子树里找；调用方以时钟的父容器为准做插入。只按 `_timeEnd` /
     * `_timeStart` 后缀匹配，不耦合哈希前缀。
     */
    function clockElementOf(row) {
      if (typeof row.querySelector === 'function') {
        var found = row.querySelector('[class*="_timeEnd"],[class*="_timeStart"]')
        return found === undefined ? null : found
      }
      // 没有 querySelector（自测的假 DOM 等）：退回只查直接子元素
      var children = row.children
      if (children === null || children === undefined || typeof children.length !== 'number') return null
      for (var i = 0; i < children.length; i += 1) {
        var child = children[i]
        var childClass = child !== null && child !== undefined && typeof child.className === 'string' ? child.className : ''
        if (childClass.indexOf('_timeEnd') >= 0 || childClass.indexOf('_timeStart') >= 0) return child
      }
      return null
    }

    /** 从插件位向上找到官方 flex 动作行（胶囊已被搬进 endInfo 容器时也能找回来）。 */
    function actionRowOf(root) {
      var node = root.parentElement
      for (var depth = 0; node !== null && node !== undefined && depth < 4; depth += 1) {
        if (isFlexActionRow(node)) return node
        node = node.parentElement
      }
      return null
    }

    /**
     * 【0.3.5 起组件已不再调用，仅保留给 tools/selftest-client.mjs 的纯函数断言】
     *
     * 把本轮胶囊放到官方动作行的「用量之后、时间之前」。
     *
     * 桌面版把用量胶囊和时钟打包在同一个容器里（`<hash>_endInfo`），而这个容器在行里排在
     * 插件位**之后** —— 光靠 flex order 只能落到容器外面（时间的右边）。所以要移动节点：
     * 找到时钟元素，把胶囊插进**它所在的容器**、放在它前面。找不到时钟就保持原位，CSS 的
     * `order` 会把它落到行内最后（仍在「用量之后」）。
     *
     * ⚠️ 为什么组件不再调用它：这里的 try/catch 只护得住**它自己这一次** insertBefore，
     * 护不住 React。节点被搬走后，React 下次 commit 对记录的父节点做 insertBefore /
     * removeChild 时会抛 DOMException —— 异常发生在 commit 阶段，插件拦不住，直接冒泡到
     * slot 边界，条目于是反复重渲染直到页面冻死（0.2.0-rc.2 的 crash 日志里
     * `conversation.chat.assistant-actions` 连报 22 次就是这个）。
     * 组件现在走 usageContainer + ReactDOM.createPortal，只挂载、不搬移。
     *
     * @returns 是否动过 DOM。
     */
    function placeAfterUsage(root) {
      if (root === null || root === undefined) return false
      try {
        var row = actionRowOf(root)
        if (row === null) return false
        var clock = clockElementOf(row)
        if (clock === null || clock === root) return false
        var container = clock.parentElement
        if (container === null || container === undefined || container === root) return false
        if (typeof container.insertBefore !== 'function') return false
        if (root.parentElement === container && root.nextElementSibling === clock) return true
        container.insertBefore(root, clock)
        return true
      } catch (error) {
        return false
      }
    }

    // ------------------------------------------------------------ 样式

    var STYLE_ID = 'dsh-deepseek-usage-spend-style'

    var CSS = [
      '.dstc-anchor{display:inline-flex;align-items:center;flex:none}',
      // 本轮胶囊靠 flex order 落到「用量之后」：官方动作行的子元素都没设 order（默认 0），
      // 所以本插件 order:1 排到它们之后，再把官方时钟（`<hash>_timeEnd`，行上带 data-clock）
      // 抬到 order:2 让时间仍留最右。纯 CSS，不依赖渲染时机，也不怕 React 重排。
      '.dstc-anchor-tail{order:1}',
      '[data-clock] [class*="_timeEnd"],[data-clock] [class*="_timeStart"]{order:2}',
      '.dstc-pill{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 7px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1;font-variant-numeric:tabular-nums;cursor:pointer;white-space:nowrap;transition:background 150ms cubic-bezier(.2,0,0,1),color 150ms cubic-bezier(.2,0,0,1)}',
      '.dstc-pill:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dstc-pill[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dstc-coin{display:inline-flex;align-items:center;justify-content:center;flex:none;opacity:.88}',
      '.dstc-panel{position:fixed;z-index:2147483000;width:264px;max-height:60vh;overflow:auto;box-sizing:border-box;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);box-shadow:0 8px 28px rgba(0,0,0,.18);font-size:12px;line-height:1.55}',
      '.dstc-head{display:flex;align-items:baseline;gap:8px}',
      '.dstc-headLabel{display:inline-flex;align-items:center;gap:5px;font-weight:600}',
      '.dstc-headValue{margin-left:auto;font-weight:600;font-variant-numeric:tabular-nums}',
      '.dstc-rule{height:1px;margin:8px 0;background:var(--dsw-alias-border-l1)}',
      '.dstc-list{margin:0;display:grid;grid-template-columns:auto 1fr;gap:4px 10px}',
      '.dstc-list dt{color:var(--dsw-alias-label-secondary);white-space:nowrap}',
      '.dstc-list dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}',
      '.dstc-sub{color:var(--dsw-alias-label-secondary)}',
      '.dstc-note{margin-top:9px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1.6}',
      '.dstc-route{margin-top:8px;display:flex;flex-direction:column;gap:3px}',
      '.dstc-routeRow{display:flex;gap:8px;color:var(--dsw-alias-label-secondary);font-size:11px}',
      '.dstc-routeName{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      // 胶囊被 portal 进官方 `<hash>_endInfo` 容器（见 usageContainer）后，容器内顺序是
      // 「用量 → 胶囊 → 时间」，这两条把胶囊提到时钟之前。容器不是 flex 时不会走 portal。
      '[class*="_endInfo"]>.dstc-anchor-tail{order:1}',
      '[class*="_endInfo"]>[class*="_timeEnd"],[class*="_endInfo"]>[class*="_timeStart"]{order:2}'
    ].join('\n')

    /**
     * 只定位、不搬移：找官方「用量 + 时间」胶囊组的容器（桌面版是 `<hash>_endInfo`）。
     *
     * 0.3.5 起胶囊不再用原生 `insertBefore` 挪节点。那条路会把 **React 渲染出来的节点**
     * 搬到 React 不认识的父节点下，React 下次 commit 对记录的父节点做 insertBefore /
     * removeChild 时目标已不在，浏览器抛 DOMException；异常发生在 React 的 commit 阶段，
     * 插件自己的 try/catch 拦不住，会冒泡到 slot 边界 —— 结果是 `conversation.chat.
     * assistant-actions` 条目反复报错重渲染，页面冻死（桌面版 0.2.0-rc.2 的 crash 日志
     * 里就是这个 slot 连刷 22 次）。
     *
     * 现在只返回容器，由 `ReactDOM.createPortal` 把胶囊**挂进去** —— portal 是 React
     * 认可的挂载方式，不会破坏它对自己兄弟节点的 bookkeeping。
     *
     * @returns {Element|null} 可安全 portal 的容器；找不到、或容器不是 flex 时返回 null
     *                        （调用方留在插件位，位置交给 CSS order 兜底）。
     */
    function usageContainer(root) {
      if (root === null || root === undefined) return null
      try {
        var row = actionRowOf(root)
        if (row === null) return null
        var clock = clockElementOf(row)
        if (clock === null || clock === root) return null
        var container = clock.parentElement
        if (container === null || container === undefined || container === root) return null
        // 胶囊要排在时钟之前只能靠 flex order；容器不是 flex 就别进去，
        // 宁可位置退化，也不与 React 抢节点。
        if (typeof window === 'undefined' || window === null || typeof window.getComputedStyle !== 'function') return null
        var display = window.getComputedStyle(container).display
        if (display !== 'flex' && display !== 'inline-flex') return null
        return container
      } catch (error) {
        return null
      }
    }

    function removeStyle() {
      if (typeof document === 'undefined' || document === null) return
      var el = typeof document.getElementById === 'function' ? document.getElementById(STYLE_ID) : null
      if (el && el.parentNode) el.parentNode.removeChild(el)
    }

    function CoinGlyph() {
      return React.createElement(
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
          style: { display: 'block' }
        },
        React.createElement('circle', { cx: 12, cy: 12, r: 9 }),
        React.createElement('path', { d: 'M9 8l3 4 3-4M9 12.5h6M9 15.5h6M12 12v5.5' })
      )
    }

    function ensureStyle() {
      if (typeof document === 'undefined' || document === null) return
      if (typeof document.getElementById !== 'function' || document.getElementById(STYLE_ID) !== null) return
      var style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS
      document.head.appendChild(style)
    }

    // ------------------------------------------------------------ 弹层座位

    var PANEL_WIDTH = 264
    var PANEL_MARGIN = 8
    var PANEL_ESTIMATED_HEIGHT = 260

    /** 事件目标是否落在某个 ref 的子树里。 */
    function insideOf(ref, target) {
      var node = ref === null || ref === undefined ? null : ref.current
      if (node === null || node === undefined || typeof node.contains !== 'function') return false
      return node.contains(target)
    }

    /**
     * 一次外部事件（mousedown / scroll）是否应该把弹层收起来。
     *
     * 只在事件目标既不属于触发点、也不属于弹层本身时才关：面板 portal 到 document.body
     * 之后不在触发点的子树里，漏掉后半句就会出现「点一下明细、滚一下明细就关掉」。
     * 抽成纯函数，自测可以直接喂假事件目标验证这条判定。
     */
    function shouldDismiss(target, rootRef, panelRef) {
      return !(insideOf(rootRef, target) || insideOf(panelRef, target))
    }

    /**
     * 触发点锚定：打开时记下触发元素的视口矩形，面板 fixed 定位在它上方；上方放不下
     * 就翻到下方。滚页面、改窗口尺寸会关掉它；**面板自己内部滚动不算**（它 max-height
     * 60vh 且 overflow:auto）。
     *
     * 面板常被 portal 到 document.body，所以命中判定必须同时看触发点和面板本身。
     *
     * @returns {{open:boolean, toggle:Function, rootRef:object, panelRef:object, panelStyle:object}}
     */
    function useAnchoredPanel() {
      var openState = React.useState(false)
      var open = openState[0]
      var setOpen = openState[1]
      var anchorState = React.useState(null)
      var anchor = anchorState[0]
      var setAnchor = anchorState[1]
      var rootRef = React.useRef(null)
      var panelRef = React.useRef(null)

      React.useEffect(function () {
        if (!open) return undefined
        function close() {
          setOpen(false)
        }
        function onPointerDown(event) {
          if (shouldDismiss(event.target, rootRef, panelRef)) close()
        }
        function onKeyDown(event) {
          if (event.key === 'Escape') close()
        }
        function onScroll(event) {
          if (shouldDismiss(event.target, rootRef, panelRef)) close()
        }
        document.addEventListener('mousedown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('resize', close)
        window.addEventListener('scroll', onScroll, true)
        return function () {
          document.removeEventListener('mousedown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
          window.removeEventListener('resize', close)
          window.removeEventListener('scroll', onScroll, true)
        }
      }, [open])

      function toggle() {
        if (!open) {
          var root = rootRef.current
          if (root !== null && root !== undefined && typeof root.getBoundingClientRect === 'function') {
            var rect = root.getBoundingClientRect()
            setAnchor({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom })
          } else {
            setAnchor(null)
          }
        }
        setOpen(!open)
      }

      var panelStyle = { left: PANEL_MARGIN + 'px', top: PANEL_MARGIN + 'px', bottom: 'auto' }
      if (anchor !== null && anchor !== undefined && typeof window !== 'undefined') {
        var viewportWidth = window.innerWidth || 1024
        var viewportHeight = window.innerHeight || 768
        var left = Math.min(Math.max(PANEL_MARGIN, anchor.left), Math.max(PANEL_MARGIN, viewportWidth - PANEL_WIDTH - PANEL_MARGIN))
        var above = anchor.top > PANEL_ESTIMATED_HEIGHT + PANEL_MARGIN * 2
        // 向下展开时把顶边钳在「留得下估算高度」的位置，避免面板伸出视口底部
        // （真放不下就靠面板自己的 max-height:60vh + overflow:auto 滚）。
        var maxPanelTop = Math.max(PANEL_MARGIN, viewportHeight - PANEL_MARGIN - PANEL_ESTIMATED_HEIGHT)
        panelStyle = above
          ? { left: left + 'px', top: 'auto', bottom: Math.max(PANEL_MARGIN, viewportHeight - anchor.top + 6) + 'px' }
          : { left: left + 'px', top: Math.min(anchor.bottom + 6, maxPanelTop) + 'px', bottom: 'auto' }
      }

      return { open: open, toggle: toggle, rootRef: rootRef, panelRef: panelRef, panelStyle: panelStyle }
    }

    /** 把弹层放进 portal（拿不到 react-dom 就地渲染，位置会受父容器裁剪）。 */
    function renderPanel(panel) {
      if (panel === null) return null
      if (ReactDOM !== null && typeof ReactDOM.createPortal === 'function' && typeof document !== 'undefined' && document.body) {
        return ReactDOM.createPortal(panel, document.body)
      }
      return panel
    }

    // ------------------------------------------------------------ 弹层内容（纯展示，可直接渲染测试）

    /** dt/dd 两列明细。 */
    function details(pairs) {
      var children = []
      for (var i = 0; i < pairs.length; i += 1) {
        var pair = pairs[i]
        children.push(React.createElement('dt', { key: 'k' + pair[0] }, pair[1]))
        children.push(React.createElement('dd', { key: 'v' + pair[0] },
          pair[2],
          pair[3] === undefined || pair[3] === null ? null : React.createElement('span', { className: 'dstc-sub' }, pair[3])
        ))
      }
      return React.createElement('dl', { className: 'dstc-list' }, children)
    }

    /** 本轮花费弹层。 */
    function TurnCostPanelBody(props) {
      var cost = props.cost
      if (cost === null || cost === undefined || !Array.isArray(cost.rows)) return null
      var pairs = []
      for (var i = 0; i < cost.rows.length; i += 1) {
        pairs.push([cost.rows[i].id, cost.rows[i].label, money(cost.rows[i].cost), ' · ' + count(cost.rows[i].tokens) + ' × ' + unit(cost.rows[i].rate)])
      }
      pairs.push(['period', '计价时段', cost.peak ? '高峰（双倍）' : '空闲（半价）', null])
      pairs.push(['model', '提供方 / 模型', cost.route.provider + '/' + cost.route.model, null])
      if (cost.unreportedTokens > 0) {
        pairs.push(['unreported', '未上报 token', count(cost.unreportedTokens), ' · 该轮可能被低估'])
      }
      return React.createElement('div', {
        ref: props.panelRef,
        className: 'dstc-panel',
        role: 'dialog',
        'aria-label': '本轮花费',
        style: props.style,
        'data-dsh-turn-cost': 'turn'
      },
      React.createElement('div', { className: 'dstc-head' },
        React.createElement('span', { className: 'dstc-headLabel' },
          React.createElement('span', { className: 'dstc-coin', 'aria-hidden': true }, '¥'),
          '本轮花费'
        ),
        React.createElement('span', { className: 'dstc-headValue' }, props.label)
      ),
      React.createElement('div', { className: 'dstc-rule', 'aria-hidden': true }),
      details(pairs),
      React.createElement('div', { className: 'dstc-note' },
        '按 DeepSeek 官方价目表估算：北京时间工作日 09:00-12:00、14:00-18:00 为高峰，其余时段半价。整轮按本轮结束时段的价计价，与实际账单可能有微小出入。')
      )
    }

    /** 本对话累计花费弹层。 */
    function SessionCostPanelBody(props) {
      var value = props.value
      if (value === null || value === undefined || typeof value !== 'object') return null
      var pairs = [['requests', '请求次数', count(value.requests), ' · 已计价 ' + count(value.pricedRequests) + ' 次']]
      var buckets = bucketRows(value)
      for (var i = 0; i < buckets.length; i += 1) {
        pairs.push([buckets[i].id, buckets[i].label, count(buckets[i].tokens), null])
      }
      pairs.push(['tokens', 'Token 合计', count(value.totalTokens), null])
      pairs.push(['period', '计价时段', '高峰 ' + count(value.peakTokens) + ' · 空闲 ' + count(value.offPeakTokens), null])
      if (value.unpricedTokens > 0) pairs.push(['unpriced', '未计价 token', count(value.unpricedTokens), null])

      var routeNodes = []
      var routes = Array.isArray(value.routes) ? value.routes : []
      for (var r = 0; r < routes.length; r += 1) {
        routeNodes.push(React.createElement('div', { className: 'dstc-routeRow', key: 'r' + r },
          React.createElement('span', { className: 'dstc-routeName' }, routes[r].provider + '/' + routes[r].model),
          React.createElement('span', null, count(routes[r].totalTokens) + ' tok'),
          React.createElement('span', null, money(routes[r].costCny))
        ))
      }

      return React.createElement('div', {
        ref: props.panelRef,
        className: 'dstc-panel',
        role: 'dialog',
        'aria-label': '本对话累计花费',
        style: props.style,
        'data-dsh-turn-cost': 'session'
      },
      React.createElement('div', { className: 'dstc-head' },
        React.createElement('span', { className: 'dstc-headLabel' },
          React.createElement('span', { className: 'dstc-coin', 'aria-hidden': true }, '¥'),
          '本对话累计花费'
        ),
        React.createElement('span', { className: 'dstc-headValue' }, props.label)
      ),
      React.createElement('div', { className: 'dstc-rule', 'aria-hidden': true }),
      details(pairs),
      routeNodes.length > 0 ? React.createElement('div', { className: 'dstc-route' }, routeNodes) : null,
      React.createElement('div', { className: 'dstc-note' },
        '按 DeepSeek 官方价目表逐次请求估算，每次按它自己的峰谷时段计价；非官方渠道的流量只计 token、不计价。')
      )
    }

    // ------------------------------------------------------------ 本轮花费

    /** 兜底钩子：拿不到官方钩子时用它，保证 hook 调用点无条件、顺序稳定。 */
    function absentHook() {
      return undefined
    }

    /**
     * 本轮花费胶囊（conversation.chat.assistant-actions）。
     *
     * props 由官方插槽送来：messageId（owner）与 useChat 等标准钩子。
     * 不能归因到 DeepSeek 官方单一路由的轮次返回 null，不占位。
     */
    function TurnCostAction(props) {
      var panel = useAnchoredPanel()
      var messageId = props.messageId
      // 无条件调用（官方槽位保证 useChat 存在；absentHook 只是防御，顺序不会因此漂移）。
      var useChat = typeof props.useChat === 'function' ? props.useChat : absentHook
      // 选择器用 useCallback 固定：官方 renderer 的 withSelector 在 selector 身份变化时
      // 会重建订阅，跟着 messageId 走就够了。
      var selectTurnTail = React.useCallback(function (snapshot) {
        return closingTurnTailOf(snapshot, messageId)
      }, [messageId])
      var turnTail = useChat(selectTurnTail)

      // 归位目标 = 官方「用量 + 时间」容器（桌面版 `<hash>_endInfo`）。渲染后重新定位，
      // **只在目标变化时** setState（同一容器返回同一节点引用，第二次就是 no-op），
      // 否则每次渲染都 setState 会自激。定位失败保持 null，胶囊留在插件位。
      var targetState = React.useState(null)
      var target = targetState[0]
      var setTarget = targetState[1]
      React.useEffect(function () {
        var next = usageContainer(panel.rootRef.current)
        setTarget(function (prev) { return prev === next ? prev : next })
      }, [messageId, turnTail])

      if (legacyPatchActive()) return null
      var cost = turnCostOf(turnTail === null || turnTail === undefined ? undefined : turnTail.tokenUsage, turnTailTime(turnTail))
      if (cost === null) return null

      var label = moneyShort(cost.total)
      var anchor = React.createElement('span', { className: 'dstc-anchor dstc-anchor-tail', ref: panel.rootRef },
        React.createElement('button', {
          type: 'button',
          className: 'dstc-pill',
          'aria-haspopup': 'dialog',
          'aria-expanded': panel.open,
          title: '本轮花费估算',
          'aria-label': '本轮花费估算：' + label,
          onClick: panel.toggle
        },
        React.createElement('span', { className: 'dstc-coin', 'aria-hidden': true }, React.createElement(CoinGlyph, null)),
        React.createElement('span', null, label)
        ),
        renderPanel(panel.open
          ? React.createElement(TurnCostPanelBody, { cost: cost, label: label, panelRef: panel.panelRef, style: panel.panelStyle })
          : null)
      )

      // 找到官方容器就 portal 进去：portal 是 React 认可的挂载方式，胶囊这棵子树仍然
      // 完整归 React 所有，它不会再对「自己不知道的父节点」做 insertBefore/removeChild，
      // 因而不会再抛 DOMException。找不到就地渲染（位置退化，但绝不冻页面）。
      if (target !== null && ReactDOM !== null && typeof ReactDOM.createPortal === 'function') {
        return ReactDOM.createPortal(anchor, target)
      }
      return anchor
    }

    // ------------------------------------------------------------ 本对话累计

    /**
     * 本对话累计花费胶囊（conversation.input.right）。
     *
     * 数据来自宿主投影 turnCost；拿不到（插件宿主半边未装或本会话还没有计价流量）
     * 就返回 null，不占位。
     */
    function SessionCostAction(props) {
      var panel = useAnchoredPanel()
      // 无条件调用（同 TurnCostAction：官方槽位保证 useProjection 存在）。
      var useProjection = typeof props.useProjection === 'function' ? props.useProjection : absentHook
      var value = useProjection('turnCost')

      if (legacyPatchActive()) return null
      if (value === null || value === undefined || typeof value !== 'object') return null
      if (!(value.pricedTokens > 0)) return null

      var label = moneyShort(value.costCny)
      return React.createElement('span', { className: 'dstc-anchor', ref: panel.rootRef },
        React.createElement('button', {
          type: 'button',
          className: 'dstc-pill',
          'aria-haspopup': 'dialog',
          'aria-expanded': panel.open,
          title: '本对话累计花费',
          'aria-label': '本对话累计花费：' + label,
          onClick: panel.toggle
        },
        React.createElement('span', { className: 'dstc-coin', 'aria-hidden': true }, React.createElement(CoinGlyph, null)),
        React.createElement('span', null, label)
        ),
        renderPanel(panel.open
          ? React.createElement(SessionCostPanelBody, { value: value, label: label, panelRef: panel.panelRef, style: panel.panelStyle })
          : null)
      )
    }

    // ------------------------------------------------------------ 插件体

    /** 本轮花费落点：官方动作行内部的插件空位。 */
    var TURN_SLOT = 'conversation.chat.assistant-actions'
    /** 累计花费落点：作曲区工具行、提交按钮之前。 */
    var SESSION_SLOT = 'conversation.input.right'

    function apply(ctx) {
      ensureStyle()
      ctx.slots.inject(TURN_SLOT, function () {
        return ctx.slots.register({ name: TURN_SLOT, id: 'dsh-deepseek-usage-turn', order: 20 }, TurnCostAction)
      })
      ctx.slots.inject(SESSION_SLOT, function () {
        return ctx.slots.register({ name: SESSION_SLOT, id: 'dsh-deepseek-usage-session', order: 10 }, SessionCostAction)
      })
      if (typeof ctx.effect === 'function') {
        ctx.effect(function () {
          return function () {
            removeStyle()
          }
        })
      }
    }

    module.exports = {
      name: 'dsh-deepseek-usage-spend-client',
      inject: ['slots'],
      apply: apply,
      // 自测入口（tools/selftest-client.mjs 直接跑这些纯函数/组件，运行时不用）。
      internals: {
        OFFICIAL_PROVIDERS: OFFICIAL_PROVIDERS,
        FLASH_PRICE: FLASH_PRICE,
        PRO_PRICE: PRO_PRICE,
        PRO_FOLDED_AT_MS: PRO_FOLDED_AT_MS,
        isPeak: isPeak,
        priceFor: priceFor,
        money: money,
        count: count,
        shouldDismiss: shouldDismiss,
        isFlexActionRow: isFlexActionRow,
        actionRowOf: actionRowOf,
        clockElementOf: clockElementOf,
        placeAfterUsage: placeAfterUsage,
        turnCostOf: turnCostOf,
        turnTailTime: turnTailTime,
        closingTurnTailOf: closingTurnTailOf,
        bucketRows: bucketRows,
        TurnCostAction: TurnCostAction,
        TurnCostPanelBody: TurnCostPanelBody,
        SessionCostAction: SessionCostAction,
        SessionCostPanelBody: SessionCostPanelBody,
        TURN_SLOT: TURN_SLOT,
        SESSION_SLOT: SESSION_SLOT
      }
    }

      return module.exports
    })()

    // ============================================================
    // 半边 B：DeepSeek 多 Key 用量 · 全局面板（原 dsh-deepseek-keyusage/lib/client.js）
    // ============================================================
    //
    // DSH 0.2.1 起，官方把「插件」「插件市场」「自动化任务」这类入口做成**全局面板**，
    // 两个半边的插槽必须成对出现，且 id/key 一致：
    //   · sidebar.panellist —— 侧边栏「面板」区里的一行（宿主画按钮/提示/选中态，只收图标与 label）；
    //   · main（keyed）     —— 点行之后主栏替换成注册在同一 id/key 下的页面组件。
    // 侧边栏按 id 去 main 里找页面，找不到会抛错并保留当前面板，所以不许只注册一半。
    //
    // 页面几何照官方入口型页面（插件页 / 自动化任务页）的约定：占满主栏、自己滚动、
    // 内容居中限宽、页头 28px 起（macOS 再让出窗口 chrome）。本半边只读：
    // 不写会话数据，只调本机宿主路由 /dsh-deepseek-usage/api 取平台用量。
    var usageModule = (function () {
    var module = { exports: {} };
    var exports = module.exports;

    var React = require('react');

    var STYLE_ID = 'dsh-deepseek-usage-keys-style';
    // 样式表版本：开发期插件是热替换进已打开页面的，而手动插入的 <style> 不会被宿主回收。
    // 版本不一致时 ensureStyle 会换掉旧表，否则改完 CSS 要等整页刷新才生效。
    // 只改 CSS 不改 JS 时也要推进这个后缀（与 REV 分开记）。
    var STYLE_REV = '0.5.4-css1';

    // 面板 id = sidebar.panellist 条目 id = main 主面板 key（三者必须同一个字符串）。
    var PANEL_ID = 'deepseek-usage';
    var PANEL_LABEL = 'DeepSeek 用量';
    // 主面板切换会卸载页面组件，所以时间范围记在本浏览器里：切走再回来不丢。
    var RANGE_STORAGE_KEY = 'dsh-deepseek-usage:range';
    // 手动时间段（起止日）另外存一份：{ start: 'YYYY-MM-DD', end: 'YYYY-MM-DD' }。
    var CUSTOM_RANGE_STORAGE_KEY = 'dsh-deepseek-usage:custom-range';
    // Key 多选筛选：存选中的 tracking_id 数组（空数组 = 不过滤）。
    var KEY_FILTER_STORAGE_KEY = 'dsh-deepseek-usage:key-filter';
    // 勾选 Key 后不逐次发请求：合并成一次，300ms 内连续点击只取最后状态。
    var KEY_FILTER_DEBOUNCE_MS = 300;
    // Key 元信息缓存（id → { name, masked, valid }）：只存元信息、不存用量。
    // 宿主 availableKeys 是窗口级列表，跨窗口时靠这份缓存给选中 key 渲染占位行。
    var KEY_META_STORAGE_KEY = 'dsh-deepseek-usage:key-meta';
    var KEY_META_LIMIT = 200;
    // 自定义区间上限（天）：宿主对超长窗口会静默钳制，前端先拦下来给明确提示。
    // 「全部」范围（preset='lifetime'）不受这个上限约束，由宿主从最早有数据的一天分段拉取。
    var MAX_RANGE_DAYS = 3650;

    var RANGES = [
      { id: 'today', label: '今天' },
      { id: 'yesterday', label: '昨天' },
      { id: '7d', label: '近 7 天' },
      { id: '30d', label: '近 30 天' },
      { id: 'month', label: '本月' },
      { id: 'lastMonth', label: '上月' },
      { id: 'lifetime', label: '全部' },
      { id: 'custom', label: '自定义' }
    ];

    var KEY_COLUMNS = [
      { key: 'name', label: '名称', align: 'left' },
      { key: 'masked', label: 'API Key', align: 'left', nosort: true },
      { key: 'req', label: '请求' },
      { key: 'tokens', label: '总 Tokens' },
      { key: 'cacheHitRate', label: '命中率' },
      { key: 'costPerMTok', label: '元/百万 tok' },
      { key: 'cost', label: '费用' },
      { key: 'costDelta', label: '环比' },
      { key: 'share', label: '占比' }
    ];

    // ------------------------------------------------------------ 侧边栏图标

    /**
     * 「面板」区里代表本页的一行图标。宿主给 size（宽栏 16 / 收起 18）与 active，
     * 行本身（按钮、tooltip、label、选中态）都归宿主画，这里只返回 svg。
     * 要与官方行一致：svg 必须是行的直接图标子节点，不要套 wrapper（否则基线抬高）。
     */
    function PanelIcon(props) {
      var size = Number(props && props.size) || 16;
      return React.createElement('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
        style: { display: 'block' }
      },
        React.createElement('path', { d: 'M4 20h16' }),
        React.createElement('path', { d: 'M7.5 20v-6' }),
        React.createElement('path', { d: 'M12 20V8' }),
        React.createElement('path', { d: 'M16.5 20v-9' })
      );
    }

    // ------------------------------------------------------------ 主题与样式

    function ensureStyle() {
      var existing = document.getElementById(STYLE_ID);
      if (existing !== null && existing !== undefined) {
        // 测试垫片里的假元素没有 getAttribute：维持「已存在就跳过」的老行为。
        if (typeof existing.getAttribute !== 'function') return;
        if (existing.getAttribute('data-rev') === STYLE_REV) return;
        if (existing.parentNode) existing.parentNode.removeChild(existing);
      }
      var style = document.createElement('style');
      style.id = STYLE_ID;
      if (typeof style.setAttribute === 'function') style.setAttribute('data-rev', STYLE_REV);
      style.textContent = [
        // 页面外壳：除有意加宽到 1120px（9 列表格需要）外，几何与官方入口型页面（插件页 /
        // 自动化任务页）一致 —— 占满主栏、自滚动、内容居中、页头 28px 起。
        '.dsku-page { box-sizing: border-box; height: 100%; overflow: auto; display: flex; flex-direction: column; align-items: center; padding: 0 clamp(24px, 4vw, 48px) 48px; color: var(--dsw-alias-label-primary); font-size: 13px; }',
        '.dsku-shell { width: 100%; max-width: 1120px; display: flex; flex-direction: column; gap: 16px; }',
        '.dsku-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 16px; padding-top: 28px; }',
        '[data-platform=darwin] .dsku-head { padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px)); }',
        '.dsku-head-main { min-width: 0; max-width: 100%; }',
        '.dsku-heading { margin: 0; font-size: 20px; font-weight: 500; line-height: 28px; }',
        '.dsku-intro { margin: 4px 0 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; }',
        '.dsku-head-actions { display: flex; flex: none; align-items: center; gap: 12px; }',
        '.dsku-meta { max-width: 100%; overflow-wrap: anywhere; color: var(--dsw-alias-label-tertiary); font-size: 12px; font-variant-numeric: tabular-nums; }',
        '.dsku-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }',
        '.dsku-grow { flex: 1; }',

        // 控件：时间范围用分段按钮，跟官方工具栏同一套圆角与层色。
        '.dsku-seg { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }',
        '.dsku-seg button { appearance: none; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); border-radius: 8px; padding: 5px 11px; font: inherit; font-size: 12px; line-height: 18px; cursor: pointer; white-space: nowrap; }',
        '.dsku-seg button:hover:not([aria-pressed=true]) { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }',
        '.dsku-seg button[aria-pressed=true] { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-weight: 600; }',
        '.dsku-btn { background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-primary); border-radius: 8px; padding: 5px 12px; font: inherit; font-size: 12px; cursor: pointer; }',
        '.dsku-btn:hover:not(:disabled) { border-color: var(--dsw-alias-state-business-primary); }',
        '.dsku-btn:disabled { opacity: .55; cursor: default; }',
        '.dsku-seg button:focus-visible, .dsku-btn:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 1px; }',

        // 手动时间段：两个原生日期框 + 应用；深色主题交给 color-scheme 处理日历图标。
        '.dsku-custom { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }',
        '.dsku-date { box-sizing: border-box; height: 30px; padding: 0 8px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; }',
        '.dsku-date:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 1px; }',
        '[data-ds-dark-theme] .dsku-date { color-scheme: dark; }',
        '.dsku-hint { color: var(--dsw-alias-label-tertiary); font-size: 11px; }',
        '.dsku-inline-error { color: var(--dsw-alias-state-error-primary); font-size: 12px; }',
        '.dsku-warn-inline { color: var(--dsw-alias-state-warn-primary); font-size: 12px; }',

        // 平台令牌输入：页头「输入令牌」展开的一张卡，粘完保存即生效。
        '.dsku-tokenbox { display: flex; flex-direction: column; gap: 10px; }',
        '.dsku-token-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }',
        '.dsku-token-input { flex: 1 1 240px; min-width: 0; box-sizing: border-box; height: 30px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; font-family: var(--ds-font-family-code, Consolas, Menlo, monospace); }',
        '.dsku-token-input:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 1px; }',
        '.dsku-token-help { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 1.75; overflow-wrap: anywhere; }',
        '.dsku-token-help code { padding: 1px 4px; border-radius: 4px; background: var(--dsw-alias-bg-layer-2); font-family: var(--ds-font-family-code, Consolas, Menlo, monospace); font-size: 11px; }',
        '.dsku-warn-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; }',

        // Key 多选筛选：工具栏里一个按钮 + 绝对定位下拉面板。
        // 列表列的是全账号 key（宿主 list-keys），所以给足宽度、一次展开，不靠滚动/省略号。
        '.dsku-keyfilter { position: relative; display: inline-flex; }',
        '.dsku-keyfilter-btn { white-space: nowrap; }',
        '.dsku-keyfilter-panel { position: absolute; z-index: 20; top: calc(100% + 6px); left: 0; box-sizing: border-box; width: 460px; max-width: min(460px, calc(100vw - 48px)); padding: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); box-shadow: 0 10px 28px rgba(0, 0, 0, .18); }',
        '.dsku-keyfilter-actions { display: flex; align-items: center; gap: 8px; padding-bottom: 8px; margin-bottom: 6px; border-bottom: 1px solid var(--dsw-alias-border-l1); }',
        '.dsku-keyfilter-list { display: flex; flex-direction: column; gap: 1px; max-height: min(64vh, 640px); overflow: auto; }',
        '.dsku-keyfilter-item { display: flex; align-items: center; gap: 8px; padding: 5px 6px; border-radius: 6px; cursor: pointer; font-size: 12px; }',
        '.dsku-keyfilter-item:hover { background: var(--dsw-alias-bg-layer-2); }',
        '.dsku-keyfilter-item input { flex: none; margin: 0; accent-color: var(--dsw-alias-state-business-primary); }',
        '.dsku-keyfilter-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
        '.dsku-keyfilter-masked { flex: none; color: var(--dsw-alias-label-tertiary); font-family: var(--ds-font-family-code, Consolas, Menlo, monospace); font-size: 11px; }',
        '.dsku-keyfilter-invalid { flex: none; color: var(--dsw-alias-state-warn-primary); font-size: 11px; }',
        '.dsku-keyfilter-nodata { flex: none; color: var(--dsw-alias-label-tertiary); font-size: 11px; opacity: .8; }',
        '.dsku-keyfilter-empty { padding: 6px; }',

        // 账户余额：一行式卡片，金额大字 + 币种；多币种自动并排。
        '.dsku-balance { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 12px 18px; }',
        '.dsku-balance-main { display: flex; flex-wrap: wrap; align-items: baseline; gap: 14px; min-width: 0; }',
        '.dsku-balance-item { display: inline-flex; align-items: baseline; gap: 8px; }',
        '.dsku-balance-amount { font-size: 22px; font-weight: 650; line-height: 1.3; font-variant-numeric: tabular-nums; }',
        '.dsku-balance-currency { color: var(--dsw-alias-label-secondary); font-size: 12px; }',
        '.dsku-balance-sub { color: var(--dsw-alias-label-tertiary); font-size: 11px; font-variant-numeric: tabular-nums; }',
        '.dsku-balance-note { max-width: 100%; overflow-wrap: anywhere; line-height: 1.6; }',

        // 卡片与统计
        '.dsku-card { box-sizing: border-box; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; padding: 16px 18px; }',
        '.dsku-card-head { display: flex; align-items: baseline; flex-wrap: wrap; gap: 10px; }',
        '.dsku-section-head { display: flex; align-items: baseline; flex-wrap: wrap; gap: 10px; }',
        '.dsku-section-title { font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-secondary); }',
        '.dsku-title { font-size: 15px; font-weight: 600; }',
        '.dsku-muted { color: var(--dsw-alias-label-secondary); font-size: 12px; }',
        '.dsku-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }',
        '.dsku-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(168px, 1fr)); gap: 12px; }',
        '.dsku-stat { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; padding: 12px 14px; }',
        '.dsku-stat-label { color: var(--dsw-alias-label-secondary); font-size: 12px; }',
        '.dsku-stat-value { font-size: 22px; font-weight: 650; line-height: 1.35; font-variant-numeric: tabular-nums; }',
        '.dsku-stat-sub { color: var(--dsw-alias-label-secondary); font-size: 11px; }',
        '.dsku-up { color: var(--dsw-alias-state-error-primary); }',
        '.dsku-down { color: var(--dsw-alias-state-success-primary); }',

        // 宽屏两栏：左边趋势图占主位，右边花费排行。窄于 1080px 自动回单栏。
        '.dsku-grid { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(320px, 0.85fr); align-items: start; gap: 16px; }',
        '.dsku-grid > * { min-width: 0; }',
        '@media (max-width: 1080px) { .dsku-grid { grid-template-columns: minmax(0, 1fr); } }',

        // 图表
        '.dsku-chart { display: flex; align-items: flex-end; gap: 3px; height: 176px; padding-top: 8px; }',
        '.dsku-bar { flex: 1; display: flex; flex-direction: column-reverse; min-width: 2px; height: 100%; border-radius: 3px 3px 0 0; overflow: hidden; background: var(--dsw-alias-bg-layer-2); }',
        '.dsku-seg-hit { background: var(--dsw-alias-state-success-primary); }',
        '.dsku-seg-miss { background: var(--dsw-alias-state-business-primary); }',
        '.dsku-seg-out { background: var(--dsw-alias-state-warn-primary); }',
        '.dsku-costchart { display: flex; align-items: flex-end; gap: 3px; height: 64px; padding-top: 6px; }',
        '.dsku-costbar { flex: 1; min-width: 2px; border-radius: 3px 3px 0 0; background: var(--dsw-alias-state-business-primary); opacity: .8; }',
        '.dsku-axis { display: flex; gap: 3px; margin-top: 4px; }',
        '.dsku-axis span { flex: 1; overflow: visible; text-align: center; white-space: nowrap; font-size: 10px; color: var(--dsw-alias-label-secondary); }',
        '.dsku-legend { display: flex; align-items: center; flex-wrap: wrap; gap: 14px; margin-top: 8px; }',
        '.dsku-legend span { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--dsw-alias-label-secondary); }',
        '.dsku-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; }',
        '.dsku-divider { height: 1px; margin: 16px 0 12px; background: var(--dsw-alias-border-l1); }',

        // 表格：表头 sticky，key 多的时候纵向滚也不丢列名。
        '.dsku-tablewrap { margin-top: 10px; max-height: min(62vh, 640px); overflow: auto; border-radius: 8px; }',
        '.dsku-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 12px; }',
        '.dsku-table th, .dsku-table td { padding: 7px 10px; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; border-bottom: 1px solid var(--dsw-alias-border-l1); }',
        '.dsku-table th:first-child, .dsku-table td:first-child { text-align: left; }',
        '.dsku-table thead th { position: sticky; top: 0; z-index: 1; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-weight: 500; user-select: none; cursor: pointer; }',
        '.dsku-table thead th.nosort { cursor: default; }',
        '.dsku-table tbody tr.dsku-click:hover td { background: var(--dsw-alias-bg-layer-2); cursor: pointer; }',
        '.dsku-detail { background: var(--dsw-alias-bg-layer-2); border-radius: 8px; padding: 10px 12px; }',
        '.dsku-detail .dsku-table thead th { position: static; }',

        // 排行 / 占比条
        '.dsku-rank { display: inline-block; min-width: 18px; margin-right: 6px; padding: 0 5px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11px; text-align: center; }',
        '.dsku-rank.top { background: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-label-primary-inverted, #fff); }',
        '.dsku-bars { display: flex; flex-direction: column; gap: 8px; }',
        '.dsku-barrow { display: flex; align-items: center; gap: 10px; }',
        '.dsku-barlabel { flex: 0 0 84px; width: 84px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }',
        '.dsku-bartrack { flex: 1; height: 16px; border-radius: 5px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }',
        '.dsku-barfill { height: 100%; border-radius: 5px; background: var(--dsw-alias-state-business-primary); opacity: .85; }',
        '.dsku-barfill.cost { background: linear-gradient(90deg, var(--dsw-alias-state-business-primary), var(--dsw-alias-state-warn-primary)); }',
        '.dsku-barvalue { flex: 0 0 auto; min-width: 96px; text-align: right; font-size: 11px; font-variant-numeric: tabular-nums; }',
        '.dsku-share { position: relative; height: 14px; min-width: 70px; border-radius: 4px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }',
        '.dsku-share > i { position: absolute; top: 0; bottom: 0; left: 0; background: var(--dsw-alias-state-business-primary); opacity: .55; }',
        '.dsku-share > span { position: relative; font-size: 10px; line-height: 14px; padding: 0 4px; }',

        // 状态条
        '.dsku-error { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); border: 1px solid var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); border-radius: 10px; padding: 10px 12px; font-size: 12px; white-space: pre-wrap; word-break: break-word; }',
        '.dsku-warn { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent); border: 1px solid var(--dsw-alias-state-warn-primary); border-radius: 10px; padding: 10px 12px; font-size: 12px; line-height: 1.7; }',
        '.dsku-empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 32px 16px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 13px; }',
        '.dsku-loading { display: flex; flex-direction: column; gap: 10px; padding: 24px 18px; }',
        '@keyframes dsku-pulse { 0%, 100% { opacity: .45; } 50% { opacity: .9; } }',
        '.dsku-skel { height: 14px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2); animation: dsku-pulse 1.4s ease-in-out infinite; }',
        '.dsku-mono { font-family: var(--ds-font-family-code, Consolas, Menlo, monospace); }',
        '.dsku-help { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.75; }'
      ].join('\n');
      document.head.appendChild(style);
    }

    function removePanelStyle() {
      if (typeof document === 'undefined' || document === null) return;
      var el = typeof document.getElementById === 'function' ? document.getElementById(STYLE_ID) : null;
      if (el && el.parentNode) el.parentNode.removeChild(el);
    }

    function call(action, payload) {
      return fetch('/dsh-deepseek-usage/api', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(Object.assign({ action: action }, payload || {}))
      }).then(function (resp) {
        return resp.json().catch(function () { return { ok: false, error: 'HTTP ' + resp.status }; }).then(function (body) {
          if (!resp.ok && (!body || body.ok !== false)) return { ok: false, error: 'HTTP ' + resp.status };
          return body;
        });
      });
    }

    // ------------------------------------------------------------ 格式化

    function fmtInt(n) {
      var v = Number(n) || 0;
      return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    function fmtShort(n) {
      var v = Number(n) || 0;
      if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
      if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
      if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K';
      return String(Math.round(v));
    }

    function fmtMoney(n) {
      var v = Number(n) || 0;
      if (v === 0) return '0';
      if (v < 0.01) return v.toFixed(5);
      return v.toFixed(2);
    }

    function fmtPct(x) {
      var v = Number(x) || 0;
      return (v * 100).toFixed(1) + '%';
    }

    function fmtDelta(x) {
      if (x === null || x === undefined || !isFinite(x)) return '—';
      return (x >= 0 ? '+' : '') + (x * 100).toFixed(1) + '%';
    }

    function deltaClass(x) {
      if (x === null || x === undefined || !isFinite(x) || x === 0) return 'dsku-muted';
      return x > 0 ? 'dsku-up' : 'dsku-down';
    }

    // ------------------------------------------------------------ 「全部」范围口径
    //
    // preset='lifetime' 由宿主从账号最早有数据的一天拉到现在（按 ≤31 天分段），返回
    // range.lifetime=true 与可选的 lifetime 扫描统计。这里只负责换文案：不显示环比、
    // 费用卡改「累计费用」、日均改「全生命周期 N 天平均」。

    /** fetch-usage 的环比开关：「全部」范围不请求等长的上一个窗口（宿主不必再分段拉一遍）。 */
    function compareForTarget(target) {
      return !(target && target.preset === 'lifetime');
    }

    /** 是否「全部」范围：宿主返回 range.lifetime 才启用专用文案（老宿主 / 普通范围不误伤）。 */
    function isLifetimeRange(rangeId, data) {
      return rangeId === 'lifetime' && !!(data && data.range && data.range.lifetime);
    }

    /** 工具栏里的窗口说明：「全部」标注全部记录；其余保持原样（单天窗口标小时粒度）。 */
    function rangeMetaText(data, hourly, lifetime) {
      if (!data || !data.range) return '';
      var text = data.range.start + ' ~ ' + data.range.end;
      if (lifetime) return text + ' · 全部记录';
      return text + (hourly ? '（小时粒度）' : '');
    }

    /** 「全部」范围的全量扫描小字：全量扫描 N 段 · M 次请求 · Xs（宿主没给的字段跳过）。 */
    function lifetimeScanText(data) {
      var info = data && data.lifetime;
      if (!info || typeof info !== 'object') return '';
      var parts = [];
      var chunks = Number(info.chunks);
      if (isFinite(chunks) && chunks > 0) parts.push('全量扫描 ' + Math.round(chunks) + ' 段');
      var requests = Number(info.requests);
      if (isFinite(requests) && requests > 0) parts.push(Math.round(requests) + ' 次请求');
      var elapsedMs = Number(info.elapsedMs);
      if (isFinite(elapsedMs) && elapsedMs >= 0) parts.push((elapsedMs / 1000).toFixed(1) + 's');
      return parts.join(' · ');
    }

    /**
     * 概览统计卡：普通范围用「窗口费用」口径；「全部」范围用「累计费用」+ 全生命周期日均，
     * 并在费用卡小字里带宿主回报的分段扫描信息（缺失时留空）。
     * opts: { rangeId, cmpOk, noCompareLong }
     */
    function buildStatCards(data, opts) {
      var o = opts || {};
      var totals = data && data.totals;
      if (!totals) return null;
      var comparison = data.comparison;
      var cmpOk = o.cmpOk === true;
      var cmpNote = comparison && comparison.range
        ? '（对比 ' + comparison.range.start + ' ~ ' + comparison.range.end + '）'
        : '';
      var days = (data.range && data.range.days) || 0;
      var lifetime = isLifetimeRange(o.rangeId, data);
      if (lifetime) {
        return [
          { label: '累计费用（' + (data.currency || 'CNY') + '）', value: fmtMoney(totals.cost), delta: null, deltaNote: '', sub: lifetimeScanText(data) },
          { label: '总 Tokens', value: fmtShort(totals.tokens), delta: null, deltaNote: '', sub: '' },
          { label: '缓存命中率', value: fmtPct(totals.cacheHitRate), sub: '命中 ' + fmtShort(totals.hit) + ' / 未命中 ' + fmtShort(totals.miss) },
          { label: '日均费用', value: fmtMoney(totals.avgDailyCost), sub: '全生命周期 ' + days + ' 天平均' },
          { label: '均价', value: fmtMoney(totals.costPerMTok), sub: (data.currency || 'CNY') + ' / 百万 token' },
          { label: '活跃 Key / 模型', value: totals.keyCount + ' / ' + totals.modelCount, sub: '请求 ' + fmtInt(totals.req) + ' 次' }
        ];
      }
      return [
        { label: '窗口费用（' + (data.currency || 'CNY') + '）', value: fmtMoney(totals.cost), delta: cmpOk ? comparison.costDelta : null, deltaNote: cmpNote, sub: o.noCompareLong ? '环比对比不可用' : '' },
        { label: '总 Tokens', value: fmtShort(totals.tokens), delta: cmpOk ? comparison.tokenDelta : null, deltaNote: '', sub: o.noCompareLong ? '环比对比不可用' : '' },
        { label: '缓存命中率', value: fmtPct(totals.cacheHitRate), sub: '命中 ' + fmtShort(totals.hit) + ' / 未命中 ' + fmtShort(totals.miss) },
        { label: '日均费用', value: fmtMoney(totals.avgDailyCost), sub: days + ' 天平均' },
        { label: '均价', value: fmtMoney(totals.costPerMTok), sub: (data.currency || 'CNY') + ' / 百万 token' },
        { label: '活跃 Key / 模型', value: totals.keyCount + ' / ' + totals.modelCount, sub: '请求 ' + fmtInt(totals.req) + ' 次' }
      ];
    }

    /**
     * 概览标题右侧的对比说明：「全部」范围明确说不算环比；长窗口取不到等长窗口时也说明原因。
     */
    function overviewNoteText(data, rangeId, noCompareLong) {
      if (isLifetimeRange(rangeId, data)) return '全部范围不计算环比';
      var comparison = data && data.comparison;
      if (comparison && comparison.range) return '环比对比 ' + comparison.range.start + ' ~ ' + comparison.range.end;
      if (noCompareLong) return '环比对比不可用（本窗口取不到上一个等长窗口）';
      return '';
    }

    // ------------------------------------------------------------ Key 多选筛选
    //
    // 选某几个 key 看它们的合计开支：选中集合（tracking_id）存本浏览器，取数时作为 keys
    // 传给宿主（空数组 = 不过滤）。宿主返回的 availableKeys 只含「本窗口内出现过」的 key
    // （窗口级，不是账号级全量），所以跨窗口切范围时不能按「不在列表里」剪除选中项：
    // 只剪宿主明确标失效的，其余用本地元信息渲染成「当前窗口无数据」的占位行。

    /** 只保留非空字符串 id（state / localStorage 混进坏值时兜底）。 */
    function normalizeKeyIds(ids) {
      if (!Array.isArray(ids)) return [];
      return ids.filter(function (id) { return typeof id === 'string' && id !== ''; });
    }

    /** 勾选/取消一个 key，返回新数组（不改原数组）。 */
    function toggleKeyId(selected, id) {
      var list = normalizeKeyIds(selected).slice();
      var index = list.indexOf(id);
      if (index === -1) list.push(id); else list.splice(index, 1);
      return list;
    }

    /**
     * 只剪除宿主明确标记失效的 key（availableKeys 里存在且 valid===false）。
     * 不因「id 不在 availableKeys 里」而剪除：availableKeys 是窗口级列表，切到该 key
     * 无数据的窗口时选中项必须保留（否则切回长窗口后用户的选择也丢了）。
     */
    function pruneInvalidKeySelection(selected, availableKeys) {
      var list = normalizeKeyIds(selected);
      if (!Array.isArray(availableKeys)) return list;
      var invalid = {};
      availableKeys.forEach(function (k) {
        if (k && k.id && k.valid === false) invalid[String(k.id)] = true;
      });
      return list.filter(function (id) { return invalid[id] !== true; });
    }

    /**
     * 多选框候选：只列**本窗口有数据且有效**的 key。
     * · 已失效（valid === false）一律不出现（loadKeyCatalog 会把它从选中集合里也剪掉）；
     * · 本窗口没数据的 key 不出现，列表跟着时间范围走，不再有「无数据」噪音；
     * · 唯一例外：**已选中**但本窗口没数据的 key 仍然列出（否则勾选状态在界面上无影无踪、
     *   没法取消），这种行才会带 noData 标记。
     * 名称优先用目录/窗口给的，其次本地持久化元信息，最后 #id 前 8 位。
     */
    function keyFilterOptions(data, selected, meta, catalog) {
      var source = data && Array.isArray(data.availableKeys) ? data.availableKeys : null;
      if (source === null) source = data && Array.isArray(data.keys) ? data.keys : [];
      var known = meta && typeof meta === 'object' ? meta : {};
      var catalogList = Array.isArray(catalog) ? catalog : [];
      var selectedIds = normalizeKeyIds(selected);
      var selectedSet = {};
      selectedIds.forEach(function (id) { selectedSet[id] = true; });
      var options = [];
      var seen = {};
      var inWindow = {};
      var catalogById = {};
      source.forEach(function (k) {
        if (k && k.id) inWindow[String(k.id)] = true;
      });
      catalogList.forEach(function (k) {
        if (k && k.id) catalogById[String(k.id)] = k;
      });

      function push(entry, noData) {
        if (!entry || !entry.id) return;
        if (entry.valid === false) return;
        var id = String(entry.id);
        if (seen[id]) return;
        seen[id] = true;
        var saved = known[id] || {};
        options.push({
          id: id,
          name: entry.name ? String(entry.name) : (saved.name ? String(saved.name) : '#' + id.slice(0, 8)),
          masked: entry.masked ? String(entry.masked) : (saved.masked ? String(saved.masked) : ''),
          valid: true,
          noData: !!noData
        });
      }

      // 1) 目录顺序里「本窗口有数据」的有效 key；已选中的即使没数据也留（见函数注释）。
      catalogList.forEach(function (k) {
        if (!k || !k.id || k.valid === false) return;
        var id = String(k.id);
        if (!inWindow[id] && !selectedSet[id]) return;
        push(k, !inWindow[id]);
      });
      // 2) 窗口里有、目录还没收录的（目录缓存 10 分钟，期间新增的 key）。
      source.forEach(function (k) { push(k, false); });
      // 3) 已选中但两份都没有的（宿主已删 / 目录过期）：保留占位行才能取消勾选。
      selectedIds.forEach(function (id) {
        if (catalogById[id] && catalogById[id].valid === false) return;
        if (known[id] && known[id].valid === false) return;
        push({ id: id }, true);
      });
      // 有数据的排前面，个别「已选中但本窗口无数据」的占位行沉底（sort 稳定，不乱目录序）。
      options.sort(function (a, b) {
        return (a.noData ? 1 : 0) - (b.noData ? 1 : 0);
      });
      return options;
    }

    /** 筛选按钮文案：无筛选「全部 Key」，有筛选「已选 N 个 Key」。 */
    function keyFilterButtonLabel(selectedCount) {
      var n = Number(selectedCount) || 0;
      return n > 0 ? '已选 ' + n + ' 个 Key' : '全部 Key';
    }

    /** 有筛选时的摘要：只报本地选中数（不显示宿主 matched/total，避免跨窗口数字困惑）。 */
    function keyFilterSummary(selectedCount) {
      var n = Number(selectedCount) || 0;
      return n > 0 ? '已选 ' + n + ' 个 Key' : '';
    }

    /** 空态标题：有 Key 筛选时区分「所选 API Key 在该窗口内没有用量」。 */
    function emptyStateTitle(selectedCount) {
      return (Number(selectedCount) || 0) > 0 ? '所选 API Key 在该窗口内没有用量' : '该窗口内没有用量';
    }

    /** 读持久化的 Key 筛选（数组；坏 JSON / 非数组 / 非字符串元素都忽略）。 */
    function readStoredKeyFilter() {
      try {
        var raw = window.localStorage.getItem(KEY_FILTER_STORAGE_KEY);
        if (!raw) return [];
        var parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return normalizeKeyIds(parsed);
      } catch (error) {
        // 隐私模式 / 坏 JSON / 测试垫片：当作没有筛选
        return [];
      }
    }

    function storeKeyFilter(ids) {
      try {
        window.localStorage.setItem(KEY_FILTER_STORAGE_KEY, JSON.stringify(normalizeKeyIds(ids)));
      } catch (error) {
        // 存不下不影响筛选功能
      }
    }

    /** 读本地 Key 元信息缓存（id → { name, masked, valid }）；坏 JSON / 非对象回落空表。 */
    function readStoredKeyMeta() {
      try {
        var raw = window.localStorage.getItem(KEY_META_STORAGE_KEY);
        if (!raw) return {};
        var parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        var meta = {};
        Object.keys(parsed).forEach(function (id) {
          var entry = parsed[id];
          if (!id || !entry || typeof entry !== 'object' || Array.isArray(entry)) return;
          meta[id] = {
            name: typeof entry.name === 'string' ? entry.name : '',
            masked: typeof entry.masked === 'string' ? entry.masked : '',
            valid: entry.valid !== false
          };
        });
        return meta;
      } catch (error) {
        // 隐私模式 / 坏 JSON / 测试垫片：当作没有缓存
        return {};
      }
    }

    function storeKeyMeta(meta) {
      try {
        window.localStorage.setItem(KEY_META_STORAGE_KEY, JSON.stringify(meta || {}));
      } catch (error) {
        // 存不下不影响筛选功能（占位行名称退化成 #id）
      }
    }

    /**
     * 把宿主返回的 availableKeys 并入本地元信息（只存元信息、不存用量）：
     * 新数据在前、旧缓存补位，最多保留 KEY_META_LIMIT 条防 localStorage 膨胀。
     */
    function mergeKeyMeta(previous, availableKeys) {
      var base = previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {};
      var merged = {};
      var count = 0;
      function add(id, entry) {
        if (!id || count >= KEY_META_LIMIT || merged[id]) return;
        var saved = base[id] || {};
        var source = entry && typeof entry === 'object' ? entry : {};
        merged[id] = {
          name: source.name ? String(source.name) : (saved.name ? String(saved.name) : ''),
          masked: source.masked ? String(source.masked) : (saved.masked ? String(saved.masked) : ''),
          valid: (source.valid === false ? false : saved.valid !== false)
        };
        count += 1;
      }
      (Array.isArray(availableKeys) ? availableKeys : []).forEach(function (k) {
        if (k && k.id) add(String(k.id), k);
      });
      Object.keys(base).forEach(function (id) {
        if (!merged[id]) add(id, base[id]);
      });
      return merged;
    }

    /** 两份元信息是否有实际变化（决定要不要 setState + 写 localStorage）。 */
    function sameKeyMeta(left, right) {
      var leftIds = Object.keys(left || {});
      var rightIds = Object.keys(right || {});
      if (leftIds.length !== rightIds.length) return false;
      return leftIds.every(function (id) {
        var a = left[id];
        var b = right[id];
        return !!b && a.name === b.name && a.masked === b.masked && a.valid === b.valid;
      });
    }

    /** fetch-usage 的最终入参：环比开关 + 时间范围 + Key 筛选（没有选中时不传 keys）。 */
    function buildUsageRequest(target, selectedKeys) {
      var payload = Object.assign({ compare: compareForTarget(target) }, target);
      var ids = normalizeKeyIds(selectedKeys);
      if (ids.length > 0 && !Array.isArray(payload.keys)) payload.keys = ids;
      return payload;
    }

    /** 上次看的时间范围（localStorage 不可用时回落「今天」）。 */
    function readStoredRange() {
      try {
        var stored = window.localStorage.getItem(RANGE_STORAGE_KEY);
        for (var i = 0; i < RANGES.length; i += 1) {
          if (RANGES[i].id === stored) return stored;
        }
      } catch (error) {
        // 隐私模式 / 测试环境没有 localStorage：用默认值即可
      }
      return 'today';
    }

    function storeRange(id) {
      try {
        window.localStorage.setItem(RANGE_STORAGE_KEY, id);
      } catch (error) {
        // 存不下不影响功能
      }
    }

    /**
     * 请求归属判定：只有「仍然是最后一次请求」且组件还挂载着，才允许写 state。
     * 快速切换时间范围时，先发出的响应即使晚到也不会覆盖后发的结果。
     */
    function isLatestRequest(seq, latestSeq, alive) {
      return alive === true && seq === latestSeq;
    }

    // ------------------------------------------------------------ 手动时间段

    function pad2(n) {
      return (n < 10 ? '0' : '') + n;
    }

    /** 本机时区的今天，YYYY-MM-DD。 */
    function todayYmd(date) {
      var d = date || new Date();
      return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }

    /** 在 YYYY-MM-DD 上加减天数（按 UTC 日历算，不受夏令时影响）。 */
    function shiftYmdDay(ymd, days) {
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
      if (m === null) return ymd;
      var base = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + days * 86400000;
      var d = new Date(base);
      return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
    }

    /** 手动时间段：默认「近 7 天」，读浏览器里存过的那份（缺失/非法都回落默认）。 */
    function readStoredCustomRange() {
      var fallbackEnd = todayYmd();
      var fallback = { start: shiftYmdDay(fallbackEnd, -6), end: fallbackEnd };
      try {
        var raw = window.localStorage.getItem(CUSTOM_RANGE_STORAGE_KEY);
        if (!raw) return fallback;
        var parsed = JSON.parse(raw);
        if (parsed && isValidYmd(parsed.start) && isValidYmd(parsed.end) && parsed.end >= parsed.start) {
          return { start: parsed.start, end: parsed.end };
        }
      } catch (error) {
        // 隐私模式 / 坏 JSON / 测试垫片：用默认值
      }
      return fallback;
    }

    function storeCustomRange(start, end) {
      try {
        window.localStorage.setItem(CUSTOM_RANGE_STORAGE_KEY, JSON.stringify({ start: start, end: end }));
      } catch (error) {
        // 存不下不影响功能
      }
    }

    /** 严格校验 YYYY-MM-DD，且必须是真实存在的日历日（2026-02-30 不算）。 */
    function isValidYmd(value) {
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
      if (m === null) return false;
      var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
      return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
    }

    /**
     * 手选区间校验：日历日、先后、不晚于今天、最长 MAX_RANGE_DAYS 天。
     * 宿主 resolveRange 会把超长区间静默钳制、把不存在的日期归一化，所以这里先拦住。
     * @returns {{ok: boolean, days?: number, error?: string}}
     */
    function validateCustomRange(start, end) {
      if (!isValidYmd(start) || !isValidYmd(end)) return { ok: false, error: '请选择有效的开始与结束日期' };
      if (end < start) return { ok: false, error: '结束日期不能早于开始日期' };
      if (end > todayYmd()) return { ok: false, error: '结束日期不能晚于今天' };
      var days = Math.round((Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / 86400000) + 1;
      if (!isFinite(days) || days < 1) return { ok: false, error: '日期不合法' };
      if (days > MAX_RANGE_DAYS) return { ok: false, error: '最长 ' + MAX_RANGE_DAYS + ' 天（当前 ' + days + ' 天）' };
      return { ok: true, days: days };
    }

    /** 余额金额：接口给的是定点字符串，展示统一两位小数；空值/非数字显示「—」而不是 0.00。 */
    function fmtBalanceAmount(value) {
      if (value === null || value === undefined || String(value).trim() === '') return '—';
      var n = Number(value);
      if (!isFinite(n)) return String(value);
      return n.toFixed(2);
    }

    function balancePrefix(currency) {
      if (currency === 'CNY') return '¥ ';
      if (currency === 'USD') return '$ ';
      return '';
    }

    // ------------------------------------------------------------ 小部件

    function BarList(props) {
      var items = props.items || [];
      if (!items.length) return React.createElement('div', { className: 'dsku-muted' }, props.empty || '暂无数据');
      var max = 0;
      items.forEach(function (it) { if (it.value > max) max = it.value; });
      return React.createElement('div', { className: 'dsku-bars' }, items.map(function (it, i) {
        var pct = max > 0 ? Math.max(it.value > 0 ? 2 : 0, (it.value / max) * 100) : 0;
        return React.createElement('div', { className: 'dsku-barrow', key: String(i), title: it.title || '' },
          React.createElement('div', { className: 'dsku-barlabel' }, it.label),
          React.createElement('div', { className: 'dsku-bartrack' },
            React.createElement('div', { className: 'dsku-barfill' + (props.costStyle ? ' cost' : ''), style: { width: pct + '%' } })),
          React.createElement('div', { className: 'dsku-barvalue' }, it.text)
        );
      }));
    }

    function ShareCell(props) {
      var pct = Math.max(0, Math.min(1, Number(props.value) || 0));
      return React.createElement('div', { className: 'dsku-share', title: fmtPct(pct) },
        React.createElement('i', { style: { width: (pct * 100).toFixed(1) + '%' } }),
        React.createElement('span', null, fmtPct(pct))
      );
    }

    function StatCard(props) {
      return React.createElement('div', { className: 'dsku-stat' },
        React.createElement('div', { className: 'dsku-stat-label' }, props.label),
        React.createElement('div', { className: 'dsku-stat-value' }, props.value),
        props.delta !== undefined && props.delta !== null
          ? React.createElement('div', { className: 'dsku-stat-sub', title: props.deltaNote || '' },
              '环比 ', React.createElement('span', { className: deltaClass(props.delta) }, fmtDelta(props.delta)))
          : React.createElement('div', { className: 'dsku-stat-sub' }, props.sub || '')
      );
    }

    function LoadingCard() {
      return React.createElement('div', { className: 'dsku-card dsku-loading', 'aria-busy': 'true' },
        React.createElement('div', { className: 'dsku-skel', style: { width: '38%' } }),
        React.createElement('div', { className: 'dsku-skel', style: { width: '64%', height: '96px' } }),
        React.createElement('div', { className: 'dsku-skel', style: { width: '52%' } }),
        React.createElement('div', { className: 'dsku-muted' }, '正在读取平台用量…')
      );
    }

    /**
     * 账户余额卡：正常 / 读取中 / 缺 Key / 失败 四种状态。
     * 余额走 api.deepseek.com 公开接口（需要 sk- API Key），与页面用量的平台网页令牌是两套凭据。
     */
    function BalanceCard(props) {
      var balance = props.balance || {};
      var data = balance.data;
      var content;
      if (balance.loading && !data) {
        content = React.createElement('span', { className: 'dsku-muted' }, '读取中…');
      } else if (balance.error) {
        content = React.createElement(React.Fragment, null,
          React.createElement('span', { className: 'dsku-muted dsku-balance-note' }, balance.error),
          balance.needKey
            ? React.createElement('span', { className: 'dsku-muted dsku-balance-note' },
                '配置方法：在 DSH 凭据里设置 DEEPSEEK_API_KEY（或启动环境变量），然后点「刷新」。')
            : null
        );
      } else if (data) {
        var rows = (data.balances || []).map(function (b) {
          return React.createElement('span', {
            className: 'dsku-balance-item',
            key: b.currency || 'default'
          },
            React.createElement('span', { className: 'dsku-balance-amount' }, balancePrefix(b.currency) + fmtBalanceAmount(b.total)),
            React.createElement('span', { className: 'dsku-balance-currency' }, b.currency || ''),
            React.createElement('span', { className: 'dsku-balance-sub' },
              '赠送 ' + fmtBalanceAmount(b.granted) + ' · 充值 ' + fmtBalanceAmount(b.toppedUp))
          );
        });
        content = React.createElement(React.Fragment, null,
          rows.length > 0 ? rows : React.createElement('span', { className: 'dsku-muted' }, '接口没有返回余额信息'),
          data.isAvailable === false ? React.createElement('span', { className: 'dsku-warn-inline' }, '账户当前不可用') : null
        );
      } else {
        content = React.createElement('span', { className: 'dsku-muted' }, '暂无余额数据');
      }
      return React.createElement('section', { className: 'dsku-card dsku-balance' },
        React.createElement('span', { className: 'dsku-title' }, '账户余额'),
        React.createElement('div', { className: 'dsku-balance-main' }, content),
        React.createElement('span', { className: 'dsku-grow' }),
        balance.keySource ? React.createElement('span', { className: 'dsku-muted' }, '凭据：' + balance.keySource) : null,
        balance.updatedAt ? React.createElement('span', { className: 'dsku-muted' }, '更新于 ' + new Date(balance.updatedAt).toLocaleTimeString()) : null
      );
    }

    /**
     * 平台令牌输入卡（纯展示；输入状态与保存请求都在 Panel 里）。
     * props: { value, busy, error, currentHint, canClear, onChange, onKeyDown,
     *          onSubmit, onClear, onClose }
     *
     * 令牌存到宿主侧 $DSH_HOME/dsh-deepseek-usage-token（mode 600），保存后立即生效；
     * 与账户余额用的 sk- API Key（DEEPSEEK_API_KEY）不是同一套凭据。
     */
    function TokenBox(props) {
      var p = props || {};
      var current = p.currentHint ? String(p.currentHint) : '';
      return React.createElement('section', { className: 'dsku-card dsku-tokenbox' },
        React.createElement('div', { className: 'dsku-card-head' },
          React.createElement('span', { className: 'dsku-title' }, '输入平台令牌'),
          current ? React.createElement('span', { className: 'dsku-muted' }, '当前：' + current) : null
        ),
        React.createElement('div', { className: 'dsku-token-row' },
          React.createElement('input', {
            className: 'dsku-token-input',
            type: 'password',
            autoComplete: 'off',
            spellCheck: false,
            autoFocus: true,
            'aria-label': 'DeepSeek 平台令牌',
            placeholder: '粘贴 platform.deepseek.com 的 userToken',
            value: p.value || '',
            onChange: p.onChange,
            onKeyDown: p.onKeyDown
          }),
          React.createElement('button', {
            className: 'dsku-btn',
            type: 'button',
            onClick: p.onSubmit,
            disabled: p.busy === true
          }, p.busy === true ? '保存中…' : '保存并刷新'),
          p.canClear === true ? React.createElement('button', {
            className: 'dsku-btn',
            type: 'button',
            onClick: p.onClear,
            disabled: p.busy === true
          }, '清除已存令牌') : null,
          React.createElement('button', { className: 'dsku-btn', type: 'button', onClick: p.onClose, disabled: p.busy === true }, '收起')
        ),
        p.error ? React.createElement('div', { className: 'dsku-inline-error' }, p.error) : null,
        React.createElement('div', { className: 'dsku-token-help' },
          '获取方式：登录 platform.deepseek.com → 按 F12 打开控制台 → 执行 ',
          React.createElement('code', null, 'JSON.parse(localStorage.getItem("userToken")).value'),
          ' → 复制结果粘进来。令牌只写到本机 ',
          React.createElement('code', null, '$DSH_HOME/dsh-deepseek-usage-token'),
          '（文件权限 600），不会上传；保存后自动按当前时间范围刷新。'
        )
      );
    }

    /**
     * Key 多选下拉面板（纯展示；选中状态与 300ms 防抖取数在 Panel 里）。
     * props: { options, selected, onToggle, onSelectAll, onClear }
     */
    function KeyFilterPanel(props) {
      var options = props.options || [];
      var selected = props.selected || [];
      var onToggle = props.onToggle || function () {};
      var onSelectAll = props.onSelectAll || function () {};
      var onClear = props.onClear || function () {};
      return React.createElement('div', { className: 'dsku-keyfilter-panel', role: 'group', 'aria-label': 'API Key 筛选' },
        React.createElement('div', { className: 'dsku-keyfilter-actions' },
          React.createElement('span', { className: 'dsku-muted', style: { flex: 1, fontSize: '11px' } },
            selected.length === 0 ? '当前显示全部 API Key' : ('已筛选 ' + selected.length + ' 个 Key')),
          React.createElement('button', { className: 'dsku-btn', type: 'button', onClick: onClear, disabled: selected.length === 0 }, '显示全部')
        ),
        options.length === 0
          ? React.createElement('div', { className: 'dsku-keyfilter-empty dsku-muted' }, '暂无 Key 列表')
          : React.createElement('div', { className: 'dsku-keyfilter-list' },
              options.map(function (option) {
                var checked = selected.indexOf(option.id) !== -1;
                return React.createElement('label', { className: 'dsku-keyfilter-item', key: option.id },
                  React.createElement('input', {
                    type: 'checkbox',
                    checked: checked,
                    onChange: function () { onToggle(option.id); }
                  }),
                  React.createElement('span', { className: 'dsku-keyfilter-name', title: option.name }, option.name),
                  option.masked ? React.createElement('span', { className: 'dsku-keyfilter-masked' }, option.masked) : null,
                  option.valid === false ? React.createElement('span', { className: 'dsku-keyfilter-invalid' }, '已失效') : null,
                  option.noData ? React.createElement('span', { className: 'dsku-keyfilter-nodata', title: '当前时间窗口内没有这个 Key 的用量' }, '无数据') : null
                );
              })
            )
      );
    }

    // ------------------------------------------------------------ 页面

    /**
     * 全局面板页（sidebar.panellist id = main key = PANEL_ID）。
     * 进面板就按上次的时间范围取一次数；刷新保留当前范围；快速切换范围时只认最后一次请求。
     */
    function Panel() {
      var s1 = React.useState(readStoredRange); var range = s1[0]; var setRange = s1[1];
      var s2 = React.useState(null); var status = s2[0]; var setStatus = s2[1];
      var s3 = React.useState(null); var data = s3[0]; var setData = s3[1];
      var s4 = React.useState(true); var loading = s4[0]; var setLoading = s4[1];
      var s5 = React.useState(null); var error = s5[0]; var setError = s5[1];
      var s6 = React.useState(null); var tokenSource = s6[0]; var setTokenSource = s6[1];
      var s9 = React.useState(null); var expanded = s9[0]; var setExpanded = s9[1];
      var s10 = React.useState('cost'); var sortKey = s10[0]; var setSortKey = s10[1];
      var s11 = React.useState('desc'); var sortDir = s11[0]; var setSortDir = s11[1];
      var s12 = React.useState(null); var updatedAt = s12[0]; var setUpdatedAt = s12[1];
      var s14 = React.useState(null); var openModel = s14[0]; var setOpenModel = s14[1];
      // 手动时间段：默认近 7 天，读本浏览器里存过的起止日。
      var sc1 = React.useState(function () { return readStoredCustomRange().start }); var customStart = sc1[0]; var setCustomStart = sc1[1];
      var sc2 = React.useState(function () { return readStoredCustomRange().end }); var customEnd = sc2[0]; var setCustomEnd = sc2[1];
      var sc3 = React.useState(null); var customError = sc3[0]; var setCustomError = sc3[1];
      // Key 多选筛选：选中集合读本浏览器存的那份；下拉面板开关是纯 UI 状态。
      var sk1 = React.useState(readStoredKeyFilter); var selectedKeys = sk1[0]; var setSelectedKeys = sk1[1];
      var sk2 = React.useState(false); var keyFilterOpen = sk2[0]; var setKeyFilterOpen = sk2[1];
      // Key 元信息缓存（id → { name, masked, valid }）：availableKeys 是窗口级的，跨窗口时靠
      // 这份本地缓存把暂时无数据的选中 key 渲染成占位行。
      var sm1 = React.useState(readStoredKeyMeta); var keyMeta = sm1[0]; var setKeyMeta = sm1[1];
      // 全账号 Key 目录（宿主 list-keys）：下拉候选的权威来源，不随窗口缩水。
      var sk3 = React.useState([]); var keyCatalog = sk3[0]; var setKeyCatalog = sk3[1];
      // 账户余额：独立状态，与用量分开加载（两者凭据不同，一个失败不影响另一个）。
      var sb = React.useState({ loading: true, data: null, error: null, needKey: false, keySource: null, updatedAt: null });
      var balance = sb[0]; var setBalance = sb[1];
      // 平台令牌输入卡：展开状态、草稿、保存中与错误（入口在页头「输入令牌」）。
      var st1 = React.useState(false); var tokenOpen = st1[0]; var setTokenOpen = st1[1];
      var st2 = React.useState(''); var tokenDraft = st2[0]; var setTokenDraft = st2[1];
      var st3 = React.useState(false); var tokenBusy = st3[0]; var setTokenBusy = st3[1];
      var st4 = React.useState(null); var tokenError = st4[0]; var setTokenError = st4[1];

      // 卸载后不再写 state；快速切范围时用自增序号丢掉过期响应。
      var alive = React.useRef(true);
      var requestSeq = React.useRef(0);
      React.useEffect(function () {
        alive.current = true;
        return function () { alive.current = false; };
      }, []);

      // 筛选异步收敛时读最新选中值（请求回调里的闭包可能已过期）。
      var selectedKeysRef = React.useRef(selectedKeys);
      selectedKeysRef.current = selectedKeys;
      var keyMetaRef = React.useRef(keyMeta);
      keyMetaRef.current = keyMeta;
      var keyFilterRef = React.useRef(null);
      // 首次挂载由下面的 mount effect 取数，筛选防抖 effect 不要在挂载时再发一次。
      var filterDebounceReady = React.useRef(false);

      /** 当前范围对应的 fetch-usage 入参：preset 或 { start, end }。 */
      function currentTarget() {
        if (range === 'custom') return { start: customStart, end: customEnd };
        return { preset: range };
      }

      /** target: { preset } 或 { start, end }（宿主 resolveRange 两种都认）。 */
      function loadTarget(target, opts) {
        var o = opts || {};
        var seq = requestSeq.current + 1;
        requestSeq.current = seq;
        if (!o.silent) setLoading(true);
        setError(null);
        return call('get-status').then(function (st) {
          if (!isLatestRequest(seq, requestSeq.current, alive.current)) return null;
          setStatus(st);
          if (!st || !st.hasToken) {
            setData(null);
            setTokenSource(null);
            setLoading(false);
            return null;
          }
          // 环比开关与 Key 筛选在这里统一合并：切范围 / 改筛选 / 刷新共用同一条取数路径。
          return call('fetch-usage', buildUsageRequest(target, selectedKeysRef.current)).then(function (res) {
            if (!isLatestRequest(seq, requestSeq.current, alive.current)) return;
            if (res && res.ok) {
              setData(res.data);
              setTokenSource(res.tokenSource || (st && st.source) || null);
              setUpdatedAt(Date.now());
              syncKeyFilter(res.data);
            } else {
              setData(null);
              setError((res && res.error) || '取数失败');
              if (res && res.tokenSource) setTokenSource(res.tokenSource);
            }
            setLoading(false);
          });
        }).catch(function (e) {
          if (!isLatestRequest(seq, requestSeq.current, alive.current)) return;
          setError('调用 DSH 本地接口失败：' + String(e && e.message ? e.message : e));
          setLoading(false);
        });
      }

      /**
       * 数据回来后：
       * · 宿主明确标记失效的 key 从选中集合剪掉（不剪「本窗口无数据」的，否则切窗口丢选择）；
       * · 把 availableKeys 并入本地元信息缓存，供跨窗口占位行显示名称。
       */
      function syncKeyFilter(nextData) {
        if (!nextData || !Array.isArray(nextData.availableKeys)) return;
        var merged = mergeKeyMeta(keyMetaRef.current, nextData.availableKeys);
        if (!sameKeyMeta(keyMetaRef.current, merged)) {
          keyMetaRef.current = merged;
          setKeyMeta(merged);
          storeKeyMeta(merged);
        }
        var current = selectedKeysRef.current;
        var pruned = pruneInvalidKeySelection(current, nextData.availableKeys);
        if (pruned.length !== current.length || pruned.some(function (id, index) { return id !== current[index]; })) {
          selectedKeysRef.current = pruned;
          setSelectedKeys(pruned);
          storeKeyFilter(pruned);
        }
      }

      /**
       * 全账号 Key 目录：只补下拉候选，失败静默（列表退回窗口内 key，不影响主数据）。
       * · 失效 key 不进本地元信息缓存（省 localStorage，也免得占位行冒出已删的 key）；
       * · 目录里标了失效的 key 同步从选中集合剪掉 —— 列表不显示它了，再留着会让数据只统计它。
       */
      function loadKeyCatalog() {
        return call('list-keys').then(function (res) {
          if (!alive.current || !res || !res.ok || !Array.isArray(res.keys)) return;
          setKeyCatalog(res.keys);
          var usable = res.keys.filter(function (k) { return k && k.id && k.valid !== false; });
          var merged = mergeKeyMeta(keyMetaRef.current, usable);
          if (!sameKeyMeta(keyMetaRef.current, merged)) {
            keyMetaRef.current = merged;
            setKeyMeta(merged);
            storeKeyMeta(merged);
          }
          var current = selectedKeysRef.current;
          var pruned = pruneInvalidKeySelection(current, res.keys);
          if (pruned.length !== current.length || pruned.some(function (id, index) { return id !== current[index]; })) {
            selectedKeysRef.current = pruned;
            setSelectedKeys(pruned);
            storeKeyFilter(pruned);
          }
        }).catch(function () {
          // 目录拿不到就算了：下拉还有 availableKeys 兜底
        });
      }

      /** 账户余额：独立请求，失败只影响余额卡本身。 */
      function loadBalance() {
        setBalance(function (prev) { return Object.assign({}, prev, { loading: true, error: null }); });
        return call('get-balance').then(function (res) {
          if (!alive.current) return;
          if (res && res.ok) {
            setBalance({ loading: false, data: res.data, error: null, needKey: false, keySource: res.keySource || null, updatedAt: res.fetchedAt || Date.now() });
          } else {
            setBalance({ loading: false, data: null, error: (res && res.error) || '读取余额失败', needKey: !!(res && res.needKey), keySource: (res && res.keySource) || null, updatedAt: null });
          }
        }).catch(function (e) {
          if (!alive.current) return;
          setBalance({ loading: false, data: null, error: '调用 DSH 本地接口失败：' + String(e && e.message ? e.message : e), needKey: false, keySource: null, updatedAt: null });
        });
      }

      React.useEffect(function () { loadTarget(currentTarget()); loadBalance(); loadKeyCatalog(); }, []);

      // Key 筛选变化：300ms 防抖后重取（连续勾选只发一次请求，不逐个 checkbox 发）。
      // 首次挂载由上面的 mount effect 负责，这里跳过。
      React.useEffect(function () {
        if (!filterDebounceReady.current) { filterDebounceReady.current = true; return undefined; }
        var timer = setTimeout(function () {
          if (alive.current) loadTarget(currentTarget());
        }, KEY_FILTER_DEBOUNCE_MS);
        return function () { clearTimeout(timer); };
      }, [selectedKeys]);

      // 点面板外部 / 按 Escape 收起 Key 下拉（document 捕获阶段，和两个胶囊弹层同一套经验）。
      React.useEffect(function () {
        if (!keyFilterOpen) return undefined;
        function onPointerDown(event) {
          var root = keyFilterRef.current;
          if (root && typeof root.contains === 'function' && root.contains(event.target)) return;
          setKeyFilterOpen(false);
        }
        function onKeyDown(event) {
          if (event.key === 'Escape') setKeyFilterOpen(false);
        }
        document.addEventListener('mousedown', onPointerDown, true);
        document.addEventListener('keydown', onKeyDown, true);
        return function () {
          document.removeEventListener('mousedown', onPointerDown, true);
          document.removeEventListener('keydown', onKeyDown, true);
        };
      }, [keyFilterOpen]);

      /** 页头「刷新」：用量与余额一起重取（余额失败不影响用量）。 */
      function refresh() {
        loadTarget(currentTarget());
        loadBalance();
      }

      // ---------------------------------------------------------- 平台令牌
      function openTokenBox() { setTokenOpen(true); setTokenError(null); }

      function closeTokenBox() {
        if (tokenBusy) return;
        setTokenOpen(false);
        setTokenDraft('');
        setTokenError(null);
      }

      /**
       * 保存令牌：宿主写 $DSH_HOME/dsh-deepseek-usage-token（mode 600）并立即生效。
       * 成功后清掉旧数据按当前范围重取；Key 目录也重扫（换了账号时缓存不能沿用）。
       */
      function submitToken() {
        var token = tokenDraft.trim().replace(/^Bearer\s+/i, '');
        if (!token) { setTokenError('请先粘贴令牌'); return; }
        setTokenBusy(true);
        setTokenError(null);
        call('set-token', { token: token }).then(function (res) {
          if (!alive.current) return;
          setTokenBusy(false);
          if (!res || !res.ok) { setTokenError((res && res.error) || '保存失败'); return; }
          setTokenDraft('');
          setTokenOpen(false);
          setData(null);
          setError(null);
          refresh();
          loadKeyCatalog();
        }).catch(function (e) {
          if (!alive.current) return;
          setTokenBusy(false);
          setTokenError('调用 DSH 本地接口失败：' + String(e && e.message ? e.message : e));
        });
      }

      /** 清除本机保存的令牌：之后回退到环境变量 / DSH 凭据 / Claude 配置。 */
      function clearToken() {
        setTokenBusy(true);
        setTokenError(null);
        call('clear-token').then(function (res) {
          if (!alive.current) return;
          setTokenBusy(false);
          if (!res || !res.ok) { setTokenError((res && res.error) || '清除失败'); return; }
          setTokenDraft('');
          setTokenSource(null);
          setData(null);
          refresh();
          loadKeyCatalog();
        }).catch(function (e) {
          if (!alive.current) return;
          setTokenBusy(false);
          setTokenError('调用 DSH 本地接口失败：' + String(e && e.message ? e.message : e));
        });
      }

      function switchRange(id) {
        if (id === range) return;
        setExpanded(null);
        setOpenModel(null);
        if (id === 'custom') {
          setRange(id);
          storeRange(id);
          var check = validateCustomRange(customStart, customEnd);
          // 校验不过：保留旧数据，只把错误显示出来；用户改好再点「应用」。
          if (!check.ok) { setCustomError(check.error); return; }
          setCustomError(null);
          storeCustomRange(customStart, customEnd);
          loadTarget({ start: customStart, end: customEnd });
          return;
        }
        setRange(id);
        storeRange(id);
        loadTarget({ preset: id });
      }

      /** 「应用」手选区间：校验 → 记住 → 重取。 */
      function applyCustom() {
        var check = validateCustomRange(customStart, customEnd);
        if (!check.ok) { setCustomError(check.error); return; }
        setCustomError(null);
        storeCustomRange(customStart, customEnd);
        if (range !== 'custom') { setRange('custom'); storeRange('custom'); }
        setExpanded(null);
        setOpenModel(null);
        loadTarget({ start: customStart, end: customEnd });
      }

      /** 勾选/取消一个 key：按钮与摘要即时更新，300ms 防抖后统一重取。 */
      function toggleKey(id) {
        var next = toggleKeyId(selectedKeys, id);
        setSelectedKeys(next);
        storeKeyFilter(next);
      }

      /** 「全选」= 清空筛选（等价不过滤）：窗口级候选列表逐个勾选既慢又容易误选。 */
      function selectAllKeys() {
        clearKeyFilter();
      }

      /** 清空/清除筛选：恢复「全部 Key」，防抖后重取。 */
      function clearKeyFilter() {
        setSelectedKeys([]);
        storeKeyFilter([]);
      }

      function toggleSort(key) {
        if (key === 'share') key = 'cost';
        if (sortKey === key) setSortDir(sortDir === 'desc' ? 'asc' : 'desc');
        else { setSortKey(key); setSortDir('desc'); }
      }

      // ------------------------------ 数据整理

      var keys = (data && Array.isArray(data.keys)) ? data.keys.slice() : [];
      var models = (data && Array.isArray(data.models)) ? data.models : [];
      var timeline = (data && Array.isArray(data.timeline)) ? data.timeline : [];
      var totalCost = data && data.totals ? Number(data.totals.cost) || 0 : 0;
      var hourly = !!(data && data.bucketSec && data.bucketSec < 86400);

      var sortText = sortKey === 'name' || sortKey === 'masked';
      keys.sort(function (a, b) {
        var av = a[sortKey];
        var bv = b[sortKey];
        var cmp;
        if (sortText) cmp = String(av || '').localeCompare(String(bv || ''), 'zh-CN');
        else cmp = (Number(av) || 0) - (Number(bv) || 0);
        return sortDir === 'desc' ? -cmp : cmp;
      });

      var maxTokens = 0;
      var maxCost = 0;
      timeline.forEach(function (d) {
        var t = d.hit + d.miss + d.out;
        if (t > maxTokens) maxTokens = t;
        if (d.cost > maxCost) maxCost = d.cost;
      });
      var labelEvery = Math.max(1, Math.ceil(timeline.length / (hourly ? 12 : 14)));

      var chartBars = timeline.map(function (d, idx) {
        var total = d.hit + d.miss + d.out;
        function seg(v, cls) {
          if (v <= 0 || maxTokens <= 0) return null;
          return React.createElement('div', { key: cls, className: 'dsku-seg-' + cls, style: { height: Math.round((v / maxTokens) * 100) + '%' } });
        }
        return React.createElement('div', {
          key: String(idx),
          className: 'dsku-bar',
          title: d.key + '\n缓存命中: ' + fmtInt(d.hit) + '\n未命中: ' + fmtInt(d.miss) + '\n输出: ' + fmtInt(d.out) +
            '\n合计: ' + fmtInt(total) + ' tokens\n请求: ' + fmtInt(d.req) + '\n费用: ' + fmtMoney(d.cost)
        }, seg(d.hit, 'hit'), seg(d.miss, 'miss'), seg(d.out, 'out'));
      });

      var costBars = timeline.map(function (d, idx) {
        var pct = maxCost > 0 ? Math.max(d.cost > 0 ? 3 : 0, Math.round((d.cost / maxCost) * 100)) : 0;
        return React.createElement('div', {
          key: String(idx), className: 'dsku-costbar', style: { height: pct + '%' },
          title: d.key + ' 费用: ' + fmtMoney(d.cost) + (data ? ' ' + data.currency : '')
        });
      });

      var axis = timeline.map(function (d, idx) {
        var show = idx % labelEvery === 0 || idx === timeline.length - 1;
        return React.createElement('span', { key: String(idx) }, show ? d.label : '');
      });

      var rankItems = keys.slice().sort(function (a, b) { return b.cost - a.cost; }).slice(0, 10).map(function (k) {
        var share = totalCost > 0 ? k.cost / totalCost : 0;
        return {
          label: k.name,
          value: k.cost,
          text: fmtMoney(k.cost) + ' ' + (data.currency || 'CNY') + '  (' + fmtPct(share) + ')',
          title: k.name + '\n费用 ' + fmtMoney(k.cost) + '\n占总费用 ' + fmtPct(share) + '\ntokens ' + fmtInt(k.tokens) + '\n环比 ' + fmtDelta(k.costDelta)
        };
      });

      var headCells = KEY_COLUMNS.map(function (col) {
        var arrow = '';
        var key = col.key === 'share' ? 'cost' : col.key;
        var sortState = 'none';
        if (!col.nosort && key === sortKey) { arrow = sortDir === 'desc' ? ' ↓' : ' ↑'; sortState = sortDir === 'desc' ? 'descending' : 'ascending'; }
        var text = col.key === 'cost' && data ? col.label + '（' + (data.currency || 'CNY') + '）' : col.label;
        return React.createElement('th', {
          key: col.key,
          className: col.nosort ? 'nosort' : '',
          'aria-sort': col.nosort ? undefined : sortState,
          onClick: col.nosort ? undefined : function () { toggleSort(col.key); }
        }, text + arrow);
      });

      var bodyRows = [];
      keys.forEach(function (k) {
        var share = totalCost > 0 ? k.cost / totalCost : 0;
        bodyRows.push(React.createElement('tr', {
          key: k.id,
          className: 'dsku-click',
          onClick: function () { setExpanded(expanded === k.id ? null : k.id); }
        },
          React.createElement('td', null,
            React.createElement('span', { className: 'dsku-rank' + (k.rank <= 3 ? ' top' : '') }, '#' + k.rank),
            (expanded === k.id ? '▾ ' : '▸ ') + k.name + (k.valid ? '' : '（已失效）')),
          React.createElement('td', { className: 'dsku-mono' }, k.masked || ''),
          React.createElement('td', null, fmtInt(k.req)),
          React.createElement('td', null, fmtShort(k.tokens)),
          React.createElement('td', null, fmtPct(k.cacheHitRate)),
          React.createElement('td', null, fmtMoney(k.costPerMTok)),
          React.createElement('td', null, fmtMoney(k.cost)),
          React.createElement('td', { className: deltaClass(k.costDelta) }, fmtDelta(k.costDelta)),
          React.createElement('td', null, React.createElement(ShareCell, { value: share }))
        ));

        if (expanded !== k.id) return;

        var modelRows = (k.models || []).filter(function (m) { return m.tokens > 0 || m.cost > 0; }).map(function (m) {
          var mshare = k.cost > 0 ? m.cost / k.cost : 0;
          return React.createElement('tr', { key: k.id + '-' + m.model },
            React.createElement('td', null, m.model),
            React.createElement('td', null, ''),
            React.createElement('td', null, fmtInt(m.req)),
            React.createElement('td', null, fmtShort(m.tokens)),
            React.createElement('td', null, fmtPct(m.cacheHitRate)),
            React.createElement('td', null, fmtMoney(m.tokens > 0 ? m.cost / (m.tokens / 1e6) : 0)),
            React.createElement('td', null, fmtMoney(m.cost)),
            React.createElement('td', null, ''),
            React.createElement('td', null, React.createElement(ShareCell, { value: mshare }))
          );
        });

        var kd = k.daily || [];
        var kmax = 0;
        kd.forEach(function (d) { var t = d.hit + d.miss + d.out; if (t > kmax) kmax = t; });
        var miniBars = kd.map(function (d, idx) {
          var total = d.hit + d.miss + d.out;
          function seg2(v, cls) {
            if (v <= 0 || kmax <= 0) return null;
            return React.createElement('div', { key: cls, className: 'dsku-seg-' + cls, style: { height: Math.round((v / kmax) * 100) + '%' } });
          }
          return React.createElement('div', {
            key: String(idx), className: 'dsku-bar',
            title: d.date + '\n命中 ' + fmtInt(d.hit) + ' / 未命中 ' + fmtInt(d.miss) + ' / 输出 ' + fmtInt(d.out) + '\n费用 ' + fmtMoney(d.cost)
          }, seg2(d.hit, 'hit'), seg2(d.miss, 'miss'), seg2(d.out, 'out'));
        });

        bodyRows.push(React.createElement('tr', { key: k.id + '-detail' },
          React.createElement('td', { colSpan: KEY_COLUMNS.length, className: 'dsku-detail' },
            React.createElement('div', { className: 'dsku-row' },
              React.createElement('span', { className: 'dsku-muted' },
                '最后活跃 ' + (k.lastActive || '—') + '　活跃 ' + k.activeDays + '/' + ((data.range && data.range.days) || kd.length) + ' 天' +
                '　日均 ' + fmtMoney(k.avgDailyCost) + ' ' + (data.currency || 'CNY') +
                '　单请求均价 ' + fmtMoney(k.avgCostPerReq) + ' ' + (data.currency || 'CNY') +
                '　上期费用 ' + fmtMoney(k.prevCost === undefined ? 0 : k.prevCost))
            ),
            React.createElement('div', { className: 'dsku-chart', style: { height: '60px' } }, miniBars),
            React.createElement('div', { style: { marginTop: '8px', overflowX: 'auto' } },
              modelRows.length
                ? React.createElement('table', { className: 'dsku-table' },
                    React.createElement('thead', null, React.createElement('tr', null,
                      React.createElement('th', { className: 'nosort' }, '模型'),
                      React.createElement('th', { className: 'nosort' }, ''),
                      React.createElement('th', { className: 'nosort' }, '请求'),
                      React.createElement('th', { className: 'nosort' }, '总 Tokens'),
                      React.createElement('th', { className: 'nosort' }, '命中率'),
                      React.createElement('th', { className: 'nosort' }, '元/百万 tok'),
                      React.createElement('th', { className: 'nosort' }, '费用'),
                      React.createElement('th', { className: 'nosort' }, ''),
                      React.createElement('th', { className: 'nosort' }, '占该 key')
                    )),
                    React.createElement('tbody', null, modelRows))
                : React.createElement('div', { className: 'dsku-muted' }, '该 key 在此窗口内没有模型明细'))
          )
        ));
      });

      var modelRows2 = [];
      models.forEach(function (m) {
        var share = totalCost > 0 ? m.cost / totalCost : 0;
        var tokenShare = data.totals.tokens > 0 ? m.tokens / data.totals.tokens : 0;
        modelRows2.push(React.createElement('tr', {
          key: m.model,
          className: 'dsku-click',
          onClick: function () { setOpenModel(openModel === m.model ? null : m.model); }
        },
          React.createElement('td', null, (openModel === m.model ? '▾ ' : '▸ ') + m.model),
          React.createElement('td', null, fmtInt(m.req)),
          React.createElement('td', null, fmtShort(m.tokens)),
          React.createElement('td', null, fmtPct(m.cacheHitRate)),
          React.createElement('td', null, fmtMoney(m.costPerMTok)),
          React.createElement('td', null, fmtMoney(m.cost)),
          React.createElement('td', null, React.createElement(ShareCell, { value: share })),
          React.createElement('td', null, React.createElement(ShareCell, { value: tokenShare }))
        ));
        if (openModel !== m.model) return;
        (m.keys || []).forEach(function (k) {
          modelRows2.push(React.createElement('tr', { key: m.model + '-' + k.id },
            React.createElement('td', { className: 'dsku-muted' }, '　└ ' + k.name),
            React.createElement('td', null, fmtInt(k.req)),
            React.createElement('td', null, fmtShort(k.tokens)),
            React.createElement('td', null, fmtPct(k.cacheHitRate)),
            React.createElement('td', null, fmtMoney(k.tokens > 0 ? k.cost / (k.tokens / 1e6) : 0)),
            React.createElement('td', null, fmtMoney(k.cost)),
            React.createElement('td', null, React.createElement(ShareCell, { value: m.cost > 0 ? k.cost / m.cost : 0 })),
            React.createElement('td', null, '')
          ));
        });
      });

      // ------------------------------ 渲染

      var totals = data ? data.totals : null;
      var comparison = data ? data.comparison : null;
      var cmpOk = comparison && !comparison.error;
      var lifetimeRange = isLifetimeRange(range, data);
      // 宿主按段拉取长窗口并做环比；真拿不到对比数据时也别让「空白」看起来像坏了。
      // 「全部」范围本来就不请求环比（compare:false），不按「长窗口取不到」处理。
      var noCompareLong = !lifetimeRange && !!(data && data.range && Number(data.range.days) > 31 && !cmpOk);
      var overviewNote = overviewNoteText(data, range, noCompareLong);
      var needsToken = status && !status.hasToken;
      // Key 筛选：按钮文案 / 候选列表（全账号目录 + 本窗口 + 选中占位）/ 摘要 / 空态标题。
      var keyOptions = keyFilterOptions(data, selectedKeys, keyMeta, keyCatalog);
      var keyFilterLabel = keyFilterButtonLabel(selectedKeys.length);
      var keyFilterSummaryText = keyFilterSummary(selectedKeys.length);
      var emptyTitle = emptyStateTitle(selectedKeys.length);

      var rawStatCards = buildStatCards(data, { rangeId: range, cmpOk: cmpOk, noCompareLong: noCompareLong });
      var statCards = rawStatCards ? rawStatCards.map(function (c, i) {
        return React.createElement(StatCard, { key: String(i), label: c.label, value: c.value, sub: c.sub, delta: c.delta, deltaNote: c.deltaNote });
      }) : null;

      var showCharts = timeline.length > 0;
      var showRank = rankItems.length > 0;

      return React.createElement('div', { className: 'dsku-page' },
        React.createElement('div', { className: 'dsku-shell' },

          // 页头：标题 + 一句话说明，右侧刷新与更新时间
          React.createElement('header', { className: 'dsku-head' },
            React.createElement('div', { className: 'dsku-head-main' },
              React.createElement('h1', { className: 'dsku-heading' }, 'DeepSeek 用量'),
              React.createElement('p', { className: 'dsku-intro' },
                '按 API Key / 模型 / 日统计多个 Key 的用量与费用；数据取自 platform.deepseek.com 网页控制台接口')
            ),
            React.createElement('div', { className: 'dsku-head-actions' },
              loading ? React.createElement('span', { className: 'dsku-meta' }, '加载中…') : null,
              updatedAt ? React.createElement('span', { className: 'dsku-meta' }, '更新于 ' + new Date(updatedAt).toLocaleTimeString()) : null,
              React.createElement('button', {
                className: 'dsku-btn',
                type: 'button',
                onClick: function () { tokenOpen ? closeTokenBox() : openTokenBox(); },
                'aria-expanded': tokenOpen
              }, tokenOpen ? '收起令牌' : '输入令牌'),
              React.createElement('button', {
                className: 'dsku-btn',
                onClick: function () { refresh(); },
                disabled: loading
              }, '刷新')
            )
          ),

          // 平台令牌输入卡：页头「输入令牌」展开，保存后自动按当前范围刷新。
          tokenOpen ? React.createElement(TokenBox, {
            value: tokenDraft,
            busy: tokenBusy,
            error: tokenError,
            currentHint: status && status.tokenHint ? status.tokenHint : null,
            canClear: !!(status && (typeof status.canClear === 'boolean' ? status.canClear : (status.source === '本地已保存' || status.source === '插件本地保存'))),
            onChange: function (event) { setTokenDraft(event.target.value); if (tokenError) setTokenError(null); },
            onKeyDown: function (event) {
              if (event.key === 'Enter') { event.preventDefault(); submitToken(); }
              else if (event.key === 'Escape') { event.preventDefault(); closeTokenBox(); }
            },
            onSubmit: submitToken,
            onClear: clearToken,
            onClose: closeTokenBox
          }) : null,

          // 工具栏：时间范围
          React.createElement('div', { className: 'dsku-toolbar' },
            React.createElement('div', { className: 'dsku-seg', role: 'group', 'aria-label': '时间范围' },
              RANGES.map(function (r) {
                return React.createElement('button', {
                  key: r.id,
                  type: 'button',
                  'aria-pressed': range === r.id,
                  onClick: function () { switchRange(r.id); },
                  disabled: loading && range !== r.id
                }, r.label);
              })
            ),
            // Key 多选筛选：按钮 + 绝对定位下拉，与时间范围组合取数。
            React.createElement('div', { className: 'dsku-keyfilter', ref: keyFilterRef },
              React.createElement('button', {
                className: 'dsku-btn dsku-keyfilter-btn',
                type: 'button',
                'aria-expanded': keyFilterOpen,
                'aria-haspopup': 'true',
                onClick: function () { setKeyFilterOpen(!keyFilterOpen); }
              }, keyFilterLabel + ' ▾'),
              keyFilterOpen
                ? React.createElement(KeyFilterPanel, {
                    options: keyOptions,
                    selected: selectedKeys,
                    onToggle: toggleKey,
                    onSelectAll: selectAllKeys,
                    onClear: clearKeyFilter
                  })
                : null
            ),
            data && data.range ? React.createElement('span', { className: 'dsku-meta' }, rangeMetaText(data, hourly, lifetimeRange)) : null,
            range === 'custom' ? React.createElement('div', { className: 'dsku-custom' },
              React.createElement('span', { className: 'dsku-hint' }, '从'),
              React.createElement('input', {
                className: 'dsku-date',
                type: 'date',
                'aria-label': '开始日期',
                value: customStart,
                max: customEnd,
                onChange: function (event) { setCustomStart(event.target.value); setCustomError(null); }
              }),
              React.createElement('span', { className: 'dsku-hint' }, '到'),
              React.createElement('input', {
                className: 'dsku-date',
                type: 'date',
                'aria-label': '结束日期',
                value: customEnd,
                min: customStart,
                onChange: function (event) { setCustomEnd(event.target.value); setCustomError(null); }
              }),
              React.createElement('button', { className: 'dsku-btn', onClick: applyCustom, disabled: loading }, '应用'),
              React.createElement('span', { className: 'dsku-hint' }, '最长 ' + MAX_RANGE_DAYS + ' 天'),
              customError ? React.createElement('span', { className: 'dsku-inline-error' }, customError) : null
            ) : null,
            React.createElement('span', { className: 'dsku-grow' }),
            keyFilterSummaryText ? React.createElement('span', { className: 'dsku-meta' }, keyFilterSummaryText) : null,
            keyFilterSummaryText ? React.createElement('button', { className: 'dsku-btn', type: 'button', onClick: clearKeyFilter }, '清除筛选') : null,
            tokenSource ? React.createElement('span', { className: 'dsku-meta' }, '令牌来源：' + tokenSource) : null
          ),

          needsToken ? React.createElement('div', { className: 'dsku-warn' },
            '还没有平台令牌。点「输入令牌」粘贴 platform.deepseek.com 的 userToken，保存后立即生效；也可以写 $DSH_HOME/dsh-deepseek-usage-token 或设置环境变量 DEEPSEEK_PLATFORM_TOKEN。',
            React.createElement('div', { className: 'dsku-warn-actions' },
              React.createElement('button', { className: 'dsku-btn', type: 'button', onClick: openTokenBox }, '输入令牌')
            )
          ) : null,

          error ? React.createElement('div', { className: 'dsku-error' }, error) : null,

          // 账户余额（独立数据源：api.deepseek.com 公开接口，失败不影响用量区）
          React.createElement(BalanceCard, { balance: balance }),

          statCards ? React.createElement('div', { className: 'dsku-section-head' },
            React.createElement('span', { className: 'dsku-section-title' }, '概览'),
            overviewNote ? React.createElement('span', { className: 'dsku-muted' }, overviewNote) : null
          ) : null,
          statCards ? React.createElement('div', { className: 'dsku-stats' }, statCards) : null,

          // 趋势图（左）+ 花费排行（右）：宽屏两栏，窄屏自动堆叠
          (showCharts || showRank) ? React.createElement('div', { className: 'dsku-grid' },
            showCharts ? React.createElement('section', { className: 'dsku-card' },
              React.createElement('div', { className: 'dsku-card-head' },
                React.createElement('span', { className: 'dsku-title' }, hourly ? '今日各小时 Token 用量' : '每日 Token 用量'),
                React.createElement('span', { className: 'dsku-grow' }),
                React.createElement('span', { className: 'dsku-muted' }, '柱高 = ' + (hourly ? '当小时' : '当日') + '总 tokens')
              ),
              React.createElement('div', { className: 'dsku-chart' }, chartBars),
              React.createElement('div', { className: 'dsku-axis' }, axis),
              React.createElement('div', { className: 'dsku-legend' },
                React.createElement('span', null, React.createElement('i', { style: { background: 'var(--dsw-alias-state-success-primary)' } }), '缓存命中'),
                React.createElement('span', null, React.createElement('i', { style: { background: 'var(--dsw-alias-state-business-primary)' } }), '缓存未命中'),
                React.createElement('span', null, React.createElement('i', { style: { background: 'var(--dsw-alias-state-warn-primary)' } }), '输出'),
                React.createElement('span', { style: { marginLeft: 'auto' } }, '悬停单柱看明细')
              ),
              React.createElement('div', { className: 'dsku-divider' }),
              React.createElement('div', { className: 'dsku-card-head' },
                React.createElement('span', { className: 'dsku-title' }, hourly ? '各小时费用' : '每日费用'),
                React.createElement('span', { className: 'dsku-grow' }),
                React.createElement('span', { className: 'dsku-muted' }, '峰值 ' + fmtMoney(maxCost) + ' ' + (data.currency || 'CNY') +
                  (totals ? '　窗口合计 ' + fmtMoney(totals.cost) : ''))
              ),
              React.createElement('div', { className: 'dsku-costchart' }, costBars)
            ) : null,

            showRank ? React.createElement('section', { className: 'dsku-card' },
              React.createElement('div', { className: 'dsku-card-head' },
                React.createElement('span', { className: 'dsku-title' }, '花费排行 · 按 API Key'),
                React.createElement('span', { className: 'dsku-grow' }),
                React.createElement('span', { className: 'dsku-muted' }, 'Top ' + rankItems.length + '（按费用）')
              ),
              React.createElement('div', { style: { marginTop: '12px' } },
                React.createElement(BarList, { items: rankItems, costStyle: true }))
            ) : null
          ) : null,

          // 按 API Key 明细（首屏加载时由下面的 LoadingCard 占位，避免空表头闪一下）
          keys.length > 0 ? React.createElement('section', { className: 'dsku-card' },
            React.createElement('div', { className: 'dsku-card-head' },
              React.createElement('span', { className: 'dsku-title' }, '按 API Key'),
              React.createElement('span', { className: 'dsku-grow' }),
              React.createElement('span', { className: 'dsku-muted' }, '点表头排序，点行展开模型与逐日明细')
            ),
            React.createElement('div', { className: 'dsku-tablewrap' },
              React.createElement('table', { className: 'dsku-table' },
                React.createElement('thead', null, React.createElement('tr', null, headCells)),
                React.createElement('tbody', null, bodyRows)
              )
            )
          ) : null,

          // 模型统计
          modelRows2.length ? React.createElement('section', { className: 'dsku-card' },
            React.createElement('div', { className: 'dsku-card-head' },
              React.createElement('span', { className: 'dsku-title' }, '模型统计'),
              React.createElement('span', { className: 'dsku-grow' }),
              React.createElement('span', { className: 'dsku-muted' }, '点行展开该模型下各 key 的用量')
            ),
            React.createElement('div', { style: { marginTop: '10px', overflowX: 'auto' } },
              React.createElement('table', { className: 'dsku-table' },
                React.createElement('thead', null, React.createElement('tr', null,
                  React.createElement('th', { className: 'nosort' }, '模型'),
                  React.createElement('th', { className: 'nosort' }, '请求'),
                  React.createElement('th', { className: 'nosort' }, '总 Tokens'),
                  React.createElement('th', { className: 'nosort' }, '命中率'),
                  React.createElement('th', { className: 'nosort' }, '元/百万 tok'),
                  React.createElement('th', { className: 'nosort' }, '费用（' + (data.currency || 'CNY') + '）'),
                  React.createElement('th', { className: 'nosort' }, '费用占比'),
                  React.createElement('th', { className: 'nosort' }, 'Token 占比')
                )),
                React.createElement('tbody', null, modelRows2)
              )
            )
          ) : null,

          // 首屏加载 / 空窗口
          (loading && !data) ? React.createElement(LoadingCard) : null,
          (!loading && !error && !needsToken && data && keys.length === 0 && timeline.length === 0)
            ? React.createElement('div', { className: 'dsku-card' },
                React.createElement('div', { className: 'dsku-empty' },
                  React.createElement('div', { className: 'dsku-title' }, emptyTitle),
                  React.createElement('div', null, selectedKeys.length > 0
                    ? '换一个时间范围或调整 Key 筛选试试；跨天的窗口按日聚合，单天窗口按小时聚合。'
                    : '换一个时间范围试试；跨天的窗口按日聚合，单天窗口按小时聚合。')
                )
              )
            : null,

          // 脚注：口径说明（可折叠）
          React.createElement('details', { className: 'dsku-muted', style: { fontSize: '11.5px', lineHeight: 1.6 } },
            React.createElement('summary', { style: { cursor: 'pointer', userSelect: 'none' } }, '数据口径与统计说明'),
            React.createElement('div', { style: { marginTop: '6px' } },
              '用量按本地时区日界聚合，单天窗口自动切换小时粒度，自定义区间最长 ' + MAX_RANGE_DAYS + ' 天；' +
              '环比与同长度前一周期对比；账户余额使用 DEEPSEEK_API_KEY 查询。')
          )
        )
      );
    }

    module.exports = {
      name: 'dsh-deepseek-usage-keys-client',
      inject: ['slots'],
      apply: function (ctx) {
        ensureStyle();
        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register(
            { name: 'sidebar.panellist', id: PANEL_ID, order: 20, label: PANEL_LABEL },
            PanelIcon
          );
        });
        ctx.slots.inject('main', function () {
          return ctx.slots.register(
            { name: 'main', key: PANEL_ID },
            Panel
          );
        });
        if (typeof ctx.effect === 'function') {
          ctx.effect(function () {
            return function () {
              removePanelStyle();
            };
          });
        }
      },
      internals: {
        panelId: PANEL_ID,
        panelLabel: PANEL_LABEL,
        rangeStorageKey: RANGE_STORAGE_KEY,
        customRangeStorageKey: CUSTOM_RANGE_STORAGE_KEY,
        keyFilterStorageKey: KEY_FILTER_STORAGE_KEY,
        keyFilterDebounceMs: KEY_FILTER_DEBOUNCE_MS,
        keyMetaStorageKey: KEY_META_STORAGE_KEY,
        keyMetaLimit: KEY_META_LIMIT,
        maxRangeDays: MAX_RANGE_DAYS,
        ranges: RANGES,
        compareForTarget: compareForTarget,
        isLifetimeRange: isLifetimeRange,
        rangeMetaText: rangeMetaText,
        lifetimeScanText: lifetimeScanText,
        buildStatCards: buildStatCards,
        overviewNoteText: overviewNoteText,
        readStoredKeyFilter: readStoredKeyFilter,
        storeKeyFilter: storeKeyFilter,
        readStoredKeyMeta: readStoredKeyMeta,
        storeKeyMeta: storeKeyMeta,
        mergeKeyMeta: mergeKeyMeta,
        sameKeyMeta: sameKeyMeta,
        toggleKeyId: toggleKeyId,
        pruneInvalidKeySelection: pruneInvalidKeySelection,
        keyFilterOptions: keyFilterOptions,
        keyFilterButtonLabel: keyFilterButtonLabel,
        keyFilterSummary: keyFilterSummary,
        emptyStateTitle: emptyStateTitle,
        buildUsageRequest: buildUsageRequest,
        readStoredRange: readStoredRange,
        storeRange: storeRange,
        readStoredCustomRange: readStoredCustomRange,
        storeCustomRange: storeCustomRange,
        validateCustomRange: validateCustomRange,
        isValidYmd: isValidYmd,
        todayYmd: todayYmd,
        shiftYmdDay: shiftYmdDay,
        fmtBalanceAmount: fmtBalanceAmount,
        balancePrefix: balancePrefix,
        isLatestRequest: isLatestRequest,
        balanceCard: BalanceCard,
        tokenBox: TokenBox,
        keyFilterPanel: KeyFilterPanel,
        panelIcon: PanelIcon,
        panel: Panel,
        ensureStyle: ensureStyle,
        styleRev: STYLE_REV,
        keysStyleId: STYLE_ID,
        apiRoute: '/dsh-deepseek-usage/api'
      }
    };

      return module.exports
    })()

    // ------------------------------------------------------------ 插件体

    module.exports = {
      name: 'dsh-deepseek-usage-client',
      inject: ['slots'],
      apply: function (ctx) {
        spendModule.apply(ctx)
        usageModule.apply(ctx)
      },
      // 自测入口（tools/selftest-client.mjs 直接跑这些纯函数/组件，运行时不用）：
      // 沿用原 dsh-turn-cost 的扁平 internals 字段名，另加 keys 侧的最小导出。
      internals: Object.assign({}, spendModule.internals || {}, {
        keysStyleId: 'dsh-deepseek-usage-keys-style',
        apiRoute: '/dsh-deepseek-usage/api',
        panelId: usageModule.internals.panelId,
        panelLabel: usageModule.internals.panelLabel,
        rangeStorageKey: usageModule.internals.rangeStorageKey,
        customRangeStorageKey: usageModule.internals.customRangeStorageKey,
        keyFilterStorageKey: usageModule.internals.keyFilterStorageKey,
        keyFilterDebounceMs: usageModule.internals.keyFilterDebounceMs,
        keyMetaStorageKey: usageModule.internals.keyMetaStorageKey,
        keyMetaLimit: usageModule.internals.keyMetaLimit,
        maxRangeDays: usageModule.internals.maxRangeDays,
        ranges: usageModule.internals.ranges,
        compareForTarget: usageModule.internals.compareForTarget,
        isLifetimeRange: usageModule.internals.isLifetimeRange,
        rangeMetaText: usageModule.internals.rangeMetaText,
        lifetimeScanText: usageModule.internals.lifetimeScanText,
        buildStatCards: usageModule.internals.buildStatCards,
        overviewNoteText: usageModule.internals.overviewNoteText,
        readStoredKeyFilter: usageModule.internals.readStoredKeyFilter,
        storeKeyFilter: usageModule.internals.storeKeyFilter,
        readStoredKeyMeta: usageModule.internals.readStoredKeyMeta,
        storeKeyMeta: usageModule.internals.storeKeyMeta,
        mergeKeyMeta: usageModule.internals.mergeKeyMeta,
        sameKeyMeta: usageModule.internals.sameKeyMeta,
        toggleKeyId: usageModule.internals.toggleKeyId,
        pruneInvalidKeySelection: usageModule.internals.pruneInvalidKeySelection,
        keyFilterOptions: usageModule.internals.keyFilterOptions,
        keyFilterButtonLabel: usageModule.internals.keyFilterButtonLabel,
        keyFilterSummary: usageModule.internals.keyFilterSummary,
        emptyStateTitle: usageModule.internals.emptyStateTitle,
        buildUsageRequest: usageModule.internals.buildUsageRequest,
        keyFilterPanel: usageModule.internals.keyFilterPanel,
        tokenBox: usageModule.internals.tokenBox,
        panelIcon: usageModule.internals.panelIcon,
        panel: usageModule.internals.panel,
        balanceCard: usageModule.internals.balanceCard,
        readStoredRange: usageModule.internals.readStoredRange,
        storeRange: usageModule.internals.storeRange,
        readStoredCustomRange: usageModule.internals.readStoredCustomRange,
        storeCustomRange: usageModule.internals.storeCustomRange,
        validateCustomRange: usageModule.internals.validateCustomRange,
        isValidYmd: usageModule.internals.isValidYmd,
        todayYmd: usageModule.internals.todayYmd,
        shiftYmdDay: usageModule.internals.shiftYmdDay,
        fmtBalanceAmount: usageModule.internals.fmtBalanceAmount,
        balancePrefix: usageModule.internals.balancePrefix,
        isLatestRequest: usageModule.internals.isLatestRequest,
        ensureStyle: usageModule.internals.ensureStyle,
        styleRev: usageModule.internals.styleRev
      })
    }

    return module.exports
