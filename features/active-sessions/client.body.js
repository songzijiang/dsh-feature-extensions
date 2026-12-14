// 由 tools/sync-upstream.mjs 从 dsh-active-sessions/lib/client.js 机械切出。
// 这是一个**函数体**：调用方负责包成 function createXxx(require) { ... }。
// 改这里 = 改该功能的客户端实现；上游目录只作为对照，不参与构建。

    var module = { exports: {} }
    var exports = module.exports

    var React = require('react')
    var ReactDOMClient = require('react-dom/client')

    var STYLE_ID = 'dsh-active-sessions-style'
    var ROOT_CLASS = 'dsas-root'
    var SLOT_SELECTOR = '[data-slot="sidebar.workspaces"]'
    // 「面板 / 活动中对话」选项卡条：官方顶部那几行页面入口（插件 / 自动化任务 /
    // MCP 连接器…）与「活动中对话」区合成**一行** —— 左边两个标签切换，右边一个共用的
    // 折叠箭头，收起时整块只剩这一行。那几行本身是 ui-sidebar 渲染的 nav.panelList，
    // 切到「活动中对话」标签或收起时只给它打一个 data 属性 + 一条 CSS 关显示：官方节点
    // 一个都不搬、不删（搬走会让 React 在 re-render 时对着原父节点 insertBefore/removeChild
    // 抛 NotFoundError，把整个侧边栏搞崩）。
    var TABBAR_CLASS = 'dsas-tabbar'
    var TABBAR_ROOT_CLASS = 'dsas-tabbar-root'
    var TABBAR_FOLD_KEY = 'dsh-active-sessions:tabbar-folded'
    var TABBAR_TAB_KEY = 'dsh-active-sessions:tabbar-tab'
    var TAB_PANELS = 'panels'
    var TAB_SESSIONS = 'sessions'
    var PANELBAR_ATTR = 'data-dsas-panelbar'
    // 列表分页步长：默认显示 PAGE_STEP 行（运行中 / 未读先占位，剩下的空位才给
    // 「最近已读」），点一次「展示更多」再多放 PAGE_STEP 行历史。列表区高度固定成
    // 这个步长，所以行变多时组件不会变长，多出来的行在列表内部滚动。
    var PAGE_STEP = 4
    var REFRESH_MS = 20000
    // 诊断用：显示在「活动中对话」标签的 tooltip 里。页面加载的是哪一版 bundle，
    // hover 一下标签就知道（排查「改了却没生效」时省得猜）。
    var CLIENT_VERSION = '0.4.8'

    // 官方 StateDot 的 ongoing 圆环尺寸（size 默认 14；实心点是 10）。
    var SPINNER_SIZE = 14
    // 官方 workspace 列表的 pendingInteraction 文案（status.waiting*）。
    var PENDING_LABELS = { approval: '等待审批', 'plan-review': '计划待审', question: '等待回答' }
    // 官方 status.running / status.completed。
    var RUNNING_LABEL = '进行中'
    var DONE_LABEL = '已完成'
    // 行内动作：与官方工作区会话行的 ⋯ 菜单同一组、同一套文案。
    var MENU_ITEMS = [
      { id: 'rename', label: '重命名' },
      { id: 'fork', label: '分叉会话' },
      { id: 'archive', label: '归档会话' }
    ]

    /**
     * 行内菜单的落点：按触发按钮的视口矩形现算（菜单用 position: fixed 渲染，
     * 见 CSS 里 .dsas-menu 的注释 —— 不能再让它被 .dsas-list 的 overflow 裁掉）。
     * 返回 { top, right }，right 是相对视口右边界的距离，窗口再窄也至少留 4px。
     */
    function menuAnchor(button) {
      var rect = button !== null && button !== undefined && typeof button.getBoundingClientRect === 'function'
        ? button.getBoundingClientRect()
        : { right: 0, bottom: 0 }
      var viewportRight = window.innerWidth || (document.documentElement !== null && document.documentElement !== undefined ? document.documentElement.clientWidth : 0) || 0
      return {
        top: Math.round(rect.bottom + 2),
        right: Math.max(4, Math.round(viewportRight - rect.right - 4))
      }
    }

    // ------------------------------------------------------------ 样式
    //
    // 全部变量都用官方主题 token（--dsw-alias-* / --dsw-static-*），跟随深浅色与皮肤。
    // 命中官方锚点时按锚点内的间距收紧，未命中时退回自带内边距。

    var CSS = [
      // 度量全部照官方工作区列表取值（Rows 的 sessionRow / WorkspaceBrowser 的
      // sectionHeader）：标题行 36px、会话行 32px、行距 2px、状态点槽 16×20。
      // --dsas-row-h 同时给 .dsas-row 的固定高度和列表区 max-height 用。
      // 本区在 regionArea（flex 列）里**允许被压缩**（flex: 0 1 auto + min-height: 0）。
      // 原来写的是 flex: 0 0 auto（不收缩）：窗口一矮，本区就整块撑到内容区边界之外，
      // 列表下面的按钮行被裁掉、滚轮也救不回来 —— 因为列表 max-height 里的 60vh 是按
      // **视口**算的，跟侧边栏真正能用的高度（还要扣掉顶部导航与底部账号栏）对不上。
      // 改成可收缩 + 内部按列排布后，空间不够时被压的是列表（它自己 overflow-y: auto
      // 能滚），标题行与按钮行（都是 flex: none）始终留在可视区里。
      '.dsas-root { --dsas-row-h: 32px; --dsas-row-gap: 2px; position: relative; display: flex; flex-direction: column; flex: 0 1 auto; min-height: 0; min-width: 0; padding: 2px 8px 6px; }',
      // 左右边界：官方 regionArea 已经把两侧都拉到侧边栏内容边界（左侧 -4/+4 抵消、
      // 右侧直接抵消掉 sidebar 的 inline padding），本区就插在同一个 regionArea 里，
      // 所以 root 不能再加水平内边距 —— 加一层整块就比官方列表缩进 12px、右侧时间也跟着内缩。
      '[data-slot="sidebar.workspaces"] > .dsas-root { padding: 2px 0; }',
      '.dsas-root.is-first-in-region { padding-top: 4px; }',
      // 选项卡条 = 原来两条标题行合并成的一条：36px 高、左右各 2px 外边距（与官方 panelRow
      // 同一个盒子），左边两个标签切换「面板 / 活动中对话」，右边一个共用的折叠箭头。
      // 整块收起后只剩这一行，高度全让给下面的官方「工作区」列表。
      '.dsas-tabbar { flex: none; box-sizing: border-box; display: flex; align-items: center; gap: 2px; height: 36px; margin: 2px 2px 2px; padding: 0 2px; border-radius: var(--dsw-radius-md); user-select: none; }',
      // 标签：选中态用官方 panelRow 选中那句同色（--dsw-alias-interactive-bg-hover），
      // 未选中只是 tertiary 文字，鼠标悬停给一点点反馈。
      '.dsas-tab { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; border: 0; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-tertiary); font: inherit; font-size: 14px; line-height: 20px; cursor: pointer; white-space: nowrap; }',
      '.dsas-tab:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }',
      '.dsas-tab.is-active { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }',
      '.dsas-tab:focus-visible { outline: 1px solid var(--dsw-alias-brand-primary); outline-offset: -1px; }',
      // 标签里的数量徽标：选中时更亮一点，未选中保持 tertiary（不抢戏）。
      '.dsas-tab.is-active .dsas-badge { color: var(--dsw-alias-label-secondary); }',
      // 行尾共用的折叠箭头：展开朝下、收起朝右；只切换收起状态，不切标签。
      '.dsas-tabbar-fold { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; }',
      '.dsas-tabbar-fold:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }',
      '.dsas-tabbar-fold:focus-visible { outline: 1px solid var(--dsw-alias-brand-primary); outline-offset: -1px; }',
      // 行尾的折叠箭头本体：展开时朝下，收起时朝右。
      '.dsas-fold { flex: none; color: currentColor; transition: transform .15s var(--ds-ease-in-out, ease-in-out); }',
      '.dsas-tabbar.is-folded .dsas-fold { transform: rotate(-90deg); }',
      '.dsas-badge { flex: none; min-width: 16px; padding: 0 5px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 16px; text-align: center; font-variant-numeric: tabular-nums; }',
      '.dsas-spacer { flex: 1 1 auto; min-width: 4px; }',
      '.dsas-action { flex: none; display: inline-flex; align-items: center; height: 28px; padding: 0 8px; border: 0; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 20px; cursor: pointer; white-space: nowrap; }',
      '.dsas-action:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }',
      // 列表的兜底高度 = PAGE_STEP 行 + (PAGE_STEP-1) 个行间距（这里的 4 / 3 就是 JS 里的
      // PAGE_STEP，改步长时两处一起改）。实际高度由 Panel 按「当前显示了几行」写成 inline
      // style：点「展示更多」列表就真的长一屏，上限视口 60%，再多在列表内部滚。
      // .dsas-body 与 .dsas-list 都写成可收缩的 flex 项（min-height: 0）：侧边栏高度不够时
      // 让列表先让出空间，标题行和按钮行（flex: none）不会被裁掉。
      '.dsas-body { display: flex; flex-direction: column; min-width: 0; min-height: 0; flex: 0 1 auto; }',
      '.dsas-list { display: flex; flex-direction: column; gap: var(--dsas-row-gap); flex: 0 1 auto; min-height: 0; max-height: calc(var(--dsas-row-h) * 4 + var(--dsas-row-gap) * 3); overflow-y: auto; overflow-x: hidden; scrollbar-gutter: stable; }',
      // 滚动条宽度跟官方的 --dsh-session-list-scrollbar-width（5px）一致，免得行被多压窄。
      '.dsas-list::-webkit-scrollbar { width: 5px; }',
      '.dsas-list::-webkit-scrollbar-track { background: transparent; }',
      '.dsas-list::-webkit-scrollbar-thumb { background: var(--dsw-alias-scrollbar-bg-l2, rgba(128, 128, 128, .35)); border-radius: 3px; }',
      // 会话行 = 官方 sessionRow：32px 高、左右各 8px、gap 0、radius md、hover/选中同色。
      // `flex: none` 是必须的：.dsas-list 是一屏固定高的 flex 列容器，行默认 flex-shrink:1，
      // 点「展示更多」行数超过一屏时负剩余空间会把每行从 32px 压到内容高度（约 20px）——
      // 表现就是行间距突然变短。写死 flex: none 后行高恒定，多出来的行交给列表自己滚。
      '.dsas-row { position: relative; display: flex; align-items: center; gap: 0; box-sizing: border-box; height: var(--dsas-row-h); flex: none; padding: 0 8px; border-radius: var(--dsw-radius-md); border: 0; background: transparent; color: var(--dsw-alias-label-primary); text-align: left; cursor: pointer; user-select: none; width: 100%; font: inherit; }',
      '.dsas-row:hover { background: var(--dsw-alias-interactive-bg-hover); }',
      // 选中态：与官方工作区会话行完全同一条声明（官方是
      // `.sessionRow:hover,.sessionRow.selected{background:var(--dsw-alias-interactive-bg-hover)}`）。
      '.dsas-row.is-current { background: var(--dsw-alias-interactive-bg-hover); }',
      '.dsas-row:focus-visible { outline: 1px solid var(--dsw-alias-brand-primary); outline-offset: -1px; }',
      // 状态点槽位 = 官方 `.slot`（16×20）：已读行留空，标题与带点的行左对齐。
      '.dsas-slot { flex: none; width: 16px; height: 20px; display: inline-flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-tertiary); }',
      // 「进行中」= 官方 StateDot 的 ongoing：14px 圆环（track + 呼吸弧线），
      // 1.5s 一个周期，旋转与弧线共用同一周期所以始终同步。数值逐字抄 StateDot.module.css。
      '.dsas-spinner { flex: none; color: var(--dsw-alias-label-tertiary); }',
      '.dsas-spinner-motion { transform-origin: center; animation: dsas-spin 1.5s linear infinite; }',
      '.dsas-spinner-track, .dsas-spinner-arc { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }',
      '.dsas-spinner-track { opacity: .25; }',
      '.dsas-spinner-arc { stroke-dasharray: 12 150; animation: dsas-dash 1.5s ease-in-out infinite; }',
      '@keyframes dsas-spin { to { transform: rotate(360deg); } }',
      '@keyframes dsas-dash { 0% { stroke-dasharray: 12 150; stroke-dashoffset: 0; } 50% { stroke-dasharray: 24 150; stroke-dashoffset: -6; } 100% { stroke-dasharray: 12 150; stroke-dashoffset: 0; } }',
      '@media (prefers-reduced-motion: reduce) { .dsas-spinner-motion, .dsas-spinner-arc { animation: none; } .dsas-spinner-arc { stroke-dasharray: 18 150; stroke-dashoffset: -3; } }',
      // 实心点 = 官方 `.dot`：10px 槽里画一个 inset 20% 的圆（6px 核心），没有外圈。
      '.dsas-dot { position: relative; display: inline-block; flex: none; width: 10px; height: 10px; }',
      '.dsas-dot::after { content: ""; position: absolute; inset: 20%; border-radius: 50%; background: currentColor; }',
      '.dsas-dot[data-state="warning"] { color: var(--dsw-alias-state-warn-primary); }',
      '.dsas-dot[data-state="done"] { color: var(--dsw-alias-state-success-primary); }',
      // 标题 + 所属工作区**同一行**：标题占满剩余宽度、超出省略，工作区名贴着它的右边缘
      // （`会话名.../工作区`，如 `活动中对话插件.../dsh`），不会被标题挤掉。
      '.dsas-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: row; align-items: center; margin: 0 6px 0 4px; }',
      // 标题 = 官方 `.title`：14px/20px、单行省略。**必须 flex: 1 撑满到小字** ——
      // 小字是 `flex: none`，标题撑满后小字自然被推到时间列左边、各行的右端对齐；
      // 标题自己占满剩余宽度，短标题也不会让版面显得空。
      '.dsas-name { min-width: 0; flex: 1 1 auto; font-size: 14px; line-height: 20px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      // 工作区名 = 紧跟在会话名后面的灰色小字（11px/14px、tertiary，与官方次级文字同色）。
      // 宽度自适应、**贴住时间列的左边缘**（右边那一段都对齐），而不是排在一个固定宽度的
      // 列里：固定列虽然能让每个 `/` 竖着对齐，但短名字（`/dsh`）后面会空出一大片，
      // 标题也被白白压短。太长时自己截断（最多占 28%、且不超过 84px），不把标题压没。
      '.dsas-sub { flex: none; max-width: min(28%, 84px); margin-left: 6px; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
      // 相对时间 = 官方 `.time`（10px/16px），但**列宽写死**（右对齐）：时间的长短不一样
      // （「刚刚」/「18 分钟前」/「3/2」），不写死的话每行的名字块宽度都会跟着变，
      // 上面那一列 `/` 就又错开了。10px 字号下最长的是「18 分钟前」≈ 44px。
      '.dsas-time { flex: none; box-sizing: border-box; width: 46px; text-align: right; overflow: hidden; color: var(--dsw-alias-label-tertiary); font-size: 10px; line-height: 16px; font-variant-numeric: tabular-nums; }',
      // 悬停 / 菜单打开时时间让位给行尾动作：**保留占位**（visibility 而不是 display），
      // 否则名字块会瞬间变宽、整列小字跟着跳一下。
      '.dsas-row:hover .dsas-time, .dsas-row.menu-open .dsas-time { visibility: hidden; }',
      // 行尾动作 = 官方 rowActions/iconButton：16×16、radius xs，**默认 display:none 不占位**
      // （官方就是这样，所以相对时间能贴到行右边缘；用 opacity:0 会让它白占 50px，
      // 时间被推左、标题提前截断），悬停或菜单打开时才 display:inline-flex。
      // 定位改成贴行右边缘的绝对定位：出现时不再挤压名字块（否则那一列小字会抖）。
      '.dsas-close { position: absolute; right: 34px; top: 50%; transform: translateY(-50%); display: none; align-items: center; justify-content: center; width: 16px; height: 16px; padding: 0; border: 0; border-radius: var(--dsw-radius-xs); background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; font-size: 12px; line-height: 16px; }',
      '.dsas-row:hover .dsas-close, .dsas-row.menu-open .dsas-close { display: inline-flex; }',
      '.dsas-close:hover { color: var(--dsw-alias-label-primary); }',
      // 行内「⋯」菜单（重命名 / 分叉 / 归档），与官方会话行的行尾动作同位置同间距（10px）。
      // **常显**（0.4.5 起）：原来靠 `.dsas-row:hover` 才 display:inline-flex，一旦 hover
      // 这条选择器因为任何原因没命中（覆盖层、窗口失焦、触摸/远控输入），按钮就永远不可见，
      // 用户直接表现为「活动中的对话里没有归档/重命名」——官方列表行的 ⋯ 是另一套渲染，
      // 所以出现「官方能归档、这里不行」。改成默认可见、半透明，hover 时提亮并给背景色。
      '.dsas-menu-btn { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: var(--dsw-radius-xs); background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; font-size: 13px; line-height: 16px; opacity: .55; transition: opacity .12s var(--ds-ease-in-out, ease); }',
      '.dsas-row:hover .dsas-menu-btn, .dsas-row.menu-open .dsas-menu-btn { display: inline-flex; opacity: 1; }',
      '.dsas-menu-btn:hover { color: var(--dsw-alias-label-primary); }',
      // **position: fixed**：列表 `.dsas-list` 是 overflow-y:auto 的定高滚动容器，菜单用
      // absolute 挂在行里时，行越靠下菜单被裁得越狠（最后一行的菜单整个看不见、点不到）——
      // 表现就是「点归档/重命名没效果」。fixed 让菜单脱离该滚动容器的裁剪，具体 top/right
      // 由触发按钮的 getBoundingClientRect() 现算（见 menuAnchor），z-index 压过侧栏内容。
      '.dsas-menu { position: fixed; z-index: 2000; min-width: 132px; padding: 4px; border-radius: 12px; background: var(--dsw-alias-bg-layer-2); box-shadow: var(--dsw-elevation-prominent); display: flex; flex-direction: column; gap: 1px; }',
      '.dsas-menu-item { display: block; width: 100%; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; padding: 6px 10px; text-align: left; white-space: nowrap; cursor: pointer; }',
      '.dsas-menu-item:hover { background: var(--dsw-alias-interactive-bg-hover); }',
      // 重命名弹层：结构、间距与 token 都照官方 Modal（ui-primitives）与官方重命名输入框。
      '.dsas-modal { position: fixed; inset: 0; z-index: 3000; display: flex; align-items: center; justify-content: center; padding: 24px; }',
      '.dsas-mask { position: absolute; inset: 0; background: var(--dsw-alias-bg-mask-1); backdrop-filter: var(--dsw-mask-blur); }',
      '.dsas-dialog { position: relative; z-index: 1; display: flex; flex-direction: column; gap: 20px; width: min(380px, 100%); padding: 0 0 24px; border-radius: 24px; background: var(--dsw-alias-bg-layer-2); box-shadow: var(--dsw-elevation-prominent); }',
      '.dsas-dialog-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 22px 14px 12px 24px; }',
      '.dsas-dialog-title { margin: 0; font-size: 16px; line-height: 24px; font-weight: 500; color: var(--dsw-alias-label-primary); }',
      '.dsas-dialog-close { flex: none; width: 28px; height: 28px; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; font-size: 15px; line-height: 28px; }',
      '.dsas-dialog-close:hover { background: var(--dsw-alias-interactive-bg-hover); }',
      '.dsas-dialog-body { display: flex; flex-direction: column; min-width: 0; padding: 0 24px; }',
      '.dsas-dialog-text { margin: 0; font-size: 14px; line-height: 22px; color: var(--dsw-alias-label-secondary); }',
      '.dsas-activity { margin: 8px 0 0; padding: 0 0 0 18px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }',
      // 提示条是**浮层**（absolute），不占布局高度：正常点菜单/点行不会有任何提示，
      // 只有真正失败时才浮出来，且不会把下面的列表顶下去（否则列表会上下跳）。
      '.dsas-notice { position: absolute; left: 8px; right: 8px; top: 4px; z-index: 60; margin: 0; padding: 6px 10px; border-radius: var(--dsw-radius-sm); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 18px; box-shadow: var(--dsw-elevation-prominent); }',
      '.dsas-notice.is-success { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, transparent); color: var(--dsw-alias-state-success-primary); }',
      '.dsas-notice.is-info { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); }',
      '.dsas-input { box-sizing: border-box; width: 100%; height: 44px; padding: 7px 14px; border: .5px solid var(--dsw-alias-border-l4); border-radius: 22px; background: transparent; color: var(--dsw-alias-label-primary); font-size: 14px; line-height: 22px; outline: none; }',
      '.dsas-error { margin-top: 8px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-error-primary); }',
      '.dsas-dialog-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 0 24px; }',
      '.dsas-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-width: 72px; height: 36px; padding: 0 14px; border: 0; border-radius: 18px; background: transparent; color: var(--dsw-alias-label-primary); font-size: 14px; line-height: 22px; cursor: pointer; }',
      '.dsas-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }',
      '.dsas-btn:disabled { cursor: not-allowed; opacity: .4; }',
      '.dsas-btn-primary { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }',
      '.dsas-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }',
      // 列表下方的按钮行：「展示更多」= 官方同款「更多会话」按钮（28px 高、左内边距与行标题
      // 对齐 8+16+4、12px 字）；「收起」把列表收回默认一屏。
      '.dsas-foot { flex: none; display: flex; align-items: center; gap: 4px; margin-top: 2px; }',
      '.dsas-more { box-sizing: border-box; flex: 1 1 auto; height: 28px; padding: 0 12px 0 28px; border: 0; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 20px; text-align: left; white-space: nowrap; cursor: pointer; }',
      '.dsas-more:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }',
      '.dsas-less { flex: none; height: 28px; padding: 0 10px; border: 0; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 20px; white-space: nowrap; cursor: pointer; }',
      '.dsas-less:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }',
      '.dsas-empty { flex: none; padding: 10px 12px; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }',
      // ---- 选项卡条与两个标签的内容 ------------------------------------------------------
      // 选项卡条自己的容器：插在官方 nav.panelList **前面**，同属 sidebar root 的 flex 列。
      '.dsas-tabbar-root { display: block; flex: none; }',
      // 新结构（DSH 0.2.2-rc.5 的 grid 滚动区，见 tabBarAnchor）下选项卡条挂在
      // .scrollRegion 前面。滚动区顶部那 4px 外边距 + 8px 首行 + 2px 行间距是官方给
      // nav.panelList 留的呼吸位；选项卡条已经是这块内容的头部，再空一道就是断层。
      // 相邻兄弟 `+ *` 只在新结构下命中 scrollRegion；旧结构命中的是 nav 本身，
      // 它没有 margin-top，这条对它是空操作。
      '.dsas-tabbar-root + * { margin-top: 0; }',
      // grid-template-rows 是**显式轨道**（8px / max-content / 2px / max-content）：
      // 只把 ::before / ::after 藏掉，那 8px 与 2px 两行仍然占位，必须直接改轨道高度。
      '.dsas-tabbar-root + * [data-sidebar-scrollport] { grid-template-rows: 0 max-content 0 max-content; }',
      // 「面板」标签的内容 = 官方那几行入口（nav.panelList）。别的标签下（或整块收起时）给它
      // 打上 data-dsas-panelbar="collapsed"，一条 CSS 关显示 —— 官方节点一个都不搬、不删。
      'nav[' + PANELBAR_ATTR + '="collapsed"] { display: none; }',
      // 「活动中对话」标签的内容 = regionArea 里的本区容器；不在这个标签下（或收起）时隐藏。
      '.dsas-root.is-hidden { display: none; }'
    ].join('\n')

    function ensureStyle(doc) {
      if (doc.getElementById(STYLE_ID) !== null) return
      var style = doc.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS
      doc.head.appendChild(style)
    }

    // ------------------------------------------------------------ 工具

    function sessionTitle(summary) {
      var t = summary === null || summary === undefined ? '' : (summary.displayTitle || summary.title)
      if (typeof t === 'string' && t.trim() !== '') return t.trim()
      var id = summary !== null && summary !== undefined && summary.id ? String(summary.id) : ''
      return id !== '' ? id.slice(0, 8) : '未命名会话'
    }

    function formatAgo(ts, now) {
      var value = Number(ts)
      if (!isFinite(value) || value <= 0) return ''
      var ms = now - value
      if (ms < 0) ms = 0
      var sec = Math.floor(ms / 1000)
      if (sec < 45) return '刚刚'
      var min = Math.floor(sec / 60)
      if (min < 60) return min + ' 分钟前'
      var hour = Math.floor(min / 60)
      if (hour < 24) return hour + ' 小时前'
      var day = Math.floor(hour / 24)
      if (day < 7) return day + ' 天前'
      var d = new Date(value)
      return (d.getMonth() + 1) + '/' + d.getDate()
    }

    /**
     * 从一份状态值里取待处理交互的种类。0.1.7 起值是状态包装
     * `{ running, pendingInteraction, completionUnread }`；0.1.5/0.1.6 的值就是 interaction
     * 本体，两种形状都认。不认识的种类按「没有待处理」处理。
     */
    function pendingKindOf(hit) {
      if (hit === null || hit === undefined) return undefined
      var kind = hit.kind
      if (kind === undefined && hit.pendingInteraction !== null && hit.pendingInteraction !== undefined) {
        kind = hit.pendingInteraction.kind
      }
      if (kind === 'approval' || kind === 'plan-review' || kind === 'question') return kind
      return undefined
    }

    /**
     * 一个会话的状态值（0.1.7 的 `uiSession.sessionStatus` 值）。旧版
     * `uiSession.pendingInteractions` 的值只是 interaction 本体：那种形状下
     * `running` / `completionUnread` 都是 undefined，rowStatus 自动退回 sessions.list 的老字段。
     */
    function sessionStatusOf(map, id) {
      if (map === null || map === undefined || typeof map.get !== 'function') return undefined
      var hit = map.get(id)
      return hit === null || hit === undefined ? undefined : hit
    }

    /**
     * 单行状态：待处理 > 运行中 > 已完成未读 > 已读（无状态点）。
     * rank 只用于排序，state 与官方 StateDot 的取值同名同义。
     *
     * 数据源跟官方工作区列表逐字对齐（ui-workspace 的 Rows）：
     *   running   = status?.running ?? session.running
     *   completed = status?.completionUnread === true
     * 0.1.7 的 sessions.list 摘要**已经不给 `completed` 了**（完成未读挪进了
     * uiSession.sessionStatus），继续只读老字段的话绿色「已完成」点永远不亮。
     */
    function rowStatus(session, status) {
      var kind = pendingKindOf(status)
      if (kind !== undefined) {
        return { state: 'warning', label: PENDING_LABELS[kind] || '待处理', rank: 0 }
      }
      var running = status !== null && status !== undefined && status.running !== undefined ? status.running : session.running
      var completed = status !== null && status !== undefined && status.completionUnread !== undefined ? status.completionUnread : session.completed
      if (running === true) return { state: 'ongoing', label: RUNNING_LABEL, rank: 1 }
      if (completed === true) return { state: 'done', label: DONE_LABEL, rank: 2 }
      return undefined
    }

    function compareActive(a, b) {
      if (a.status.rank !== b.status.rank) return a.status.rank - b.status.rank
      var delta = (Number(b.session.updatedAt) || 0) - (Number(a.session.updatedAt) || 0)
      if (delta !== 0) return delta
      return String(a.session.id) < String(b.session.id) ? -1 : 1
    }

    function compareRecent(a, b) {
      var delta = (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0)
      if (delta !== 0) return delta
      return String(a.id) < String(b.id) ? -1 : 1
    }

    /** 把一次 rename 的结果归一成「成功返回值 / 抛出带 message 的 Error」。 */
    function checkedRename(result) {
      if (result !== null && result !== undefined && result.ok === false) {
        var message = result.error !== null && result.error !== undefined && result.error.message ? result.error.message : 'rename failed'
        throw new Error(message)
      }
      return result
    }

    /**
     * 重命名：走官方同一个会话对象层（Session Controller 的 binding → session.rename），
     * 也就是官方重命名弹窗调用的那一条；结果写回官方 store，两边列表一起更新。
     *
     * **0.2.x 起必须先 `sessions.using(id, { source }, fn)`，不能裸用 `sessions.binding(id)`**：
     * ClientSessions.binding(id) 的语义是「借用**已经 retain 过**的 binding」，没被主视图
     * retain 的会话（「活动中对话」里绝大多数行都是这种情况）在 scopes 里没有记录，直接返回
     * undefined —— 旧写法会立刻 reject `unknown session "…"`，表现就是点了重命名、弹层里
     * 只有一行错误或者看起来什么都没发生。官方自己的重命名就是 using()：
     * `sessions.using(sessionId, { source: "workspaceOperation" }, (ref) => ref.binding.session.rename(title))`
     * 它负责 retain、等 ready、用完释放，这里照抄同一句。
     * binding() 兜底保留，只给更老的、没有 using() 的 DSH。
     */
    function renameSession(sessions, id, title) {
      if (sessions !== null && sessions !== undefined && typeof sessions.using === 'function') {
        try {
          return Promise.resolve(sessions.using(id, { source: 'workspaceOperation' }, function (reference) {
            return reference.binding.session.rename(title)
          })).then(checkedRename)
        } catch (error) {
          return Promise.reject(error)
        }
      }
      var binding = sessions !== null && sessions !== undefined && typeof sessions.binding === 'function' ? sessions.binding(id) : undefined
      var session = binding !== null && binding !== undefined ? binding.session : undefined
      if (session === null || session === undefined || typeof session.rename !== 'function') {
        return Promise.reject(new Error('unknown session "' + String(id) + '"'))
      }
      return Promise.resolve(session.rename(title)).then(checkedRename)
    }

    /**
     * 分叉：优先走官方 uiWorkspace.forkSession（它自带导航守卫并在开完后打开新会话），
     * 退而求其次直接用官方 sessions.fork，参数与官方一致。
     */
    function forkSession(uiWorkspace, sessions, id) {
      if (uiWorkspace !== null && uiWorkspace !== undefined && typeof uiWorkspace.forkSession === 'function') {
        return Promise.resolve(uiWorkspace.forkSession(id))
      }
      if (sessions === null || sessions === undefined || typeof sessions.fork !== 'function') {
        return Promise.reject(new Error('fork unavailable'))
      }
      return Promise.resolve(sessions.fork({ sessionId: id, increaseTitle: true })).then(function (childId) {
        // 老版本才有 sessions.open；没有就算了，fork 出来的会话在官方列表里。
        if (childId !== null && childId !== undefined && typeof sessions.open === 'function') sessions.open(childId)
        return childId
      })
    }

    /**
     * 归档：同样优先官方 uiWorkspace.archiveSession（它会顺带清掉被归档的当前选中）。
     *
     * 0.2.x 的 Host 对「还有工作在进行」的会话默认**拒绝**归档（错误名
     * `WorkspaceArchiveError`，`rpcError.code === 'workspace/session-active'`），
     * 只有 `{ stopActivity: true }` 才会先停掉再归档 —— 官方侧栏就是先弹「停止并归档」
     * 确认框、确认后再带这个选项重试。options 原样透传，两种入口都认。
     */
    function archiveSession(uiWorkspace, workspaces, id, options) {
      var opts = options === null || options === undefined ? {} : options
      if (uiWorkspace !== null && uiWorkspace !== undefined && typeof uiWorkspace.archiveSession === 'function') {
        return Promise.resolve(uiWorkspace.archiveSession(id, opts))
      }
      if (workspaces === null || workspaces === undefined || typeof workspaces.archiveSession !== 'function') {
        return Promise.reject(new Error('archive unavailable'))
      }
      return Promise.resolve(workspaces.archiveSession(id, opts))
    }

    /**
     * 归档被 Host 以「会话还有活动工作」拒绝时取回 activity 列表，其他失败返回 undefined。
     * 错误类身份按 name 认（客户端 bundle 之间不共享 class 实例，官方也是这么判的）。
     */
    function activeSessionRefusal(reason) {
      if (reason === null || reason === undefined) return undefined
      if (!(reason instanceof Error) || reason.name !== 'WorkspaceArchiveError') return undefined
      var rpcError = reason.rpcError
      if (rpcError === null || rpcError === undefined || rpcError.code !== 'workspace/session-active') return undefined
      var details = rpcError.details
      return details !== null && details !== undefined && Array.isArray(details.activity) ? details.activity : []
    }

    /** 把任意失败转成一行可读文案（弹层/提示条用）。 */
    function errorText(error) {
      if (error !== null && error !== undefined && error.message) return String(error.message)
      return String(error)
    }

    /**
     * 官方 archive.confirm 弹层里那一行「什么还在跑」的等价文案：按 family 分组，
     * 组内用 items 的 label（没有就退回 id）。形状不认识的 family 退化成 `kind: 列表`。
     */
    function activityText(entry) {
      if (entry === null || entry === undefined) return ''
      var items = Array.isArray(entry.items) ? entry.items : []
      var names = items.map(function (item) {
        if (item === null || item === undefined) return ''
        return item.label !== null && item.label !== undefined ? String(item.label) : String(item.id)
      }).filter(function (name) { return name !== '' }).join('、')
      var kind = entry.kind === null || entry.kind === undefined ? '' : String(entry.kind)
      if (names === '') return kind
      return kind === '' ? names : kind + '：' + names
    }

    /** 官方的「重命名」按钮禁用条件：空标题、或与当前标题一样。 */
    function renameBlocked(draft, currentTitle) {
      var trimmed = typeof draft === 'string' ? draft.trim() : ''
      return trimmed === '' || trimmed === currentTitle
    }

    /**
     * 打开会话：调官方工作区会话行点开时那**同一句** `uiWorkspace.openSession(id)` ——
     * 它 retain 主视图引用（`sessions.retain(id, { source: 'mainView' })`）、写官方选中，
     * 并自己 `layout.selectPanel(null)` 切回「对话」面板。
     *
     * 为什么不能只用 `sessions.open(id)`：0.1.7 起客户端 `sessions` 服务（ClientSessions）
     * 已经没有 `open` 方法（现在是 retain / using / create / fork / scope 这一组），
     * 旧写法会抛 TypeError 被吞掉 —— 表现就是「点一下什么也不发生」。
     * uiWorkspace 缺席（老版本 DSH）时才退回 `sessions.open(id)` + 自己切面板。
     *
     * @returns 是否真的触发了打开。
     */
    function openSessionWith(uiWorkspace, sessions, layout, id) {
      if (id === null || id === undefined) return false
      if (uiWorkspace !== null && uiWorkspace !== undefined && typeof uiWorkspace.openSession === 'function') {
        try {
          uiWorkspace.openSession(id)
          return true
        } catch (error) {
          console.warn('[dsh-active-sessions] uiWorkspace.openSession 失败，改试 sessions.open', id, error)
        }
      }
      if (sessions === null || sessions === undefined || typeof sessions.open !== 'function') {
        console.warn('[dsh-active-sessions] 当前 DSH 没有可用的打开会话入口', id)
        return false
      }
      try {
        sessions.open(id)
      } catch (error) {
        console.warn('[dsh-active-sessions] 无法打开会话', id, error)
        return false
      }
      try {
        if (layout !== null && layout !== undefined && typeof layout.selectPanel === 'function') layout.selectPanel(null)
      } catch (error) {
        // 面板切换失败不影响会话打开
      }
      return true
    }

    /**
     * 路径最后一段（\ 和 / 都认，末尾分隔符忽略）。工作区没设标题、或会话没被任何
     * 工作区收录时，用小字显示它所在目录名，比显示整条路径可读。
     */
    function basenameOf(path) {
      if (typeof path !== 'string') return ''
      var trimmed = path.replace(/[\\/]+$/, '')
      if (trimmed === '') return ''
      var at = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'))
      return at === -1 ? trimmed : trimmed.slice(at + 1)
    }

    /**
     * 从 workspaces.list 快照建 sessionId → 工作区显示名 的映射。
     * 显示名优先用工作区自己的 title（官方工作区列表就是显示这个）；没起名时退回
     * 工作区路径的最后一段。查不到的会话（未分组）由 workspaceLabelOf 兜底。
     */
    function workspaceTitleMap(snapshot) {
      var map = new Map()
      var items = snapshot !== null && snapshot !== undefined && Array.isArray(snapshot.items) ? snapshot.items : []
      for (var i = 0; i < items.length; i += 1) {
        var item = items[i]
        if (item === null || item === undefined) continue
        var label = typeof item.title === 'string' && item.title.trim() !== '' ? item.title.trim() : basenameOf(item.path)
        if (label === '') continue
        var ids = Array.isArray(item.sessionIds) ? item.sessionIds : []
        for (var j = 0; j < ids.length; j += 1) map.set(String(ids[j]), label)
      }
      return map
    }

    /**
     * 会话名后面那截灰色小字（`/工作区名`）：这个会话属于哪个工作区。
     *   1) 官方工作区注册表里那一条的显示名；
     *   2) 未分组（不在任何工作区里）的会话退回它自己的 cwd 最后一段；
     *   3) 两者都没有就返回 ''（这一行只显示会话名，行高与其它行一致）。
     */
    function workspaceLabelOf(session, titles) {
      if (session === null || session === undefined) return ''
      var mapped = titles !== null && titles !== undefined && typeof titles.get === 'function' ? titles.get(String(session.id)) : undefined
      if (typeof mapped === 'string' && mapped !== '') return mapped
      return basenameOf(session.cwd)
    }

    /**
     * 会话属于哪个工作区（用于定位官方列表里的分组行）。未分组返回 ''（官方 ungrouped
     * 分组的 key 就是空串），查不到返回 null。
     */
    function workspaceIdOfSession(workspaces, sessionId) {
      try {
        var snapshot = workspaces.list.getSnapshot()
        var items = snapshot !== null && snapshot !== undefined && Array.isArray(snapshot.items) ? snapshot.items : []
        for (var i = 0; i < items.length; i++) {
          var ids = items[i].sessionIds
          if (Array.isArray(ids) && ids.indexOf(sessionId) !== -1) return items[i].workspaceId
        }
      } catch (error) {
        // store 没就绪就按「找不到」处理
      }
      return null
    }

    /** 官方工作区列表给每一行留的稳定标记（Rows.js：`data-row-key`）。 */
    function findWorkspaceRow(doc, key) {
      var anchor = doc.querySelector(SLOT_SELECTOR)
      if (anchor === null || anchor === undefined || typeof anchor.querySelectorAll !== 'function') return null
      var rows = anchor.querySelectorAll('[data-row-key]')
      for (var i = 0; i < rows.length; i++) {
        if (String(rows[i].getAttribute('data-row-key')) === key) return rows[i]
      }
      return null
    }

    /** 官方自己的定位就是这一句（Rows.js 的 SessionNodeItem：scrollIntoView({ block: 'nearest' })）。 */
    function scrollRowIntoView(row) {
      if (typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' })
    }

    /** 官方分组行整行 onClick 就是展开/折叠；分组里的「其余 N 个」按钮同理。 */
    function clickWorkspaceRow(row) {
      if (typeof row.click === 'function') row.click()
    }

    function workspaceKeyOf(workspaceId) {
      return 'workspace:' + (workspaceId === null || workspaceId === undefined ? '' : workspaceId)
    }

    /**
     * 在官方工作区列表里把某个会话「露出来」：会话行已经在 DOM 里就直接滚过去；
     * 找不到（说明所属工作区分组折叠着，或被分组里的「其余 N 个」收起来了）就把分组
     * 展开、必要时再点开限额，等一帧后再定位。
     *
     * 官方没给插件留 reveal API（`revealSessionId` 是 WorkspaceBrowser 的内部 state），
     * 所以这里走官方给每一行留下的 `data-row-key` 契约：
     *   data-row-key="session:<id>"    会话行
     *   data-row-key="workspace:<id>"  工作区分组行（带 aria-expanded，整行点击即展开/折叠）
     *   data-row-key="overflow:<id>"   分组里的「其余 N 个」按钮
     * 任何一步找不到都只是不定位，不会抛错、更不会误折叠（只在 aria-expanded 不是 true 时点）。
     *
     * @param doc - document（每次重查锚点，官方导航换掉 region 也不影响）。
     * @param schedule - 等 React 提交完再执行的回调调度器（真实环境是 requestAnimationFrame）。
     * @returns 是否做了动作（用于测试与自查）。
     */
    function revealSessionRow(doc, workspaceId, sessionId, schedule) {
      if (sessionId === null || sessionId === undefined) return false
      var row = findWorkspaceRow(doc, 'session:' + sessionId)
      if (row !== null) {
        scrollRowIntoView(row)
        return true
      }
      var group = findWorkspaceRow(doc, workspaceKeyOf(workspaceId))
      if (group !== null && String(group.getAttribute('aria-expanded')) !== 'true') {
        clickWorkspaceRow(group)
        schedule(function () { revealAfterGroup(doc, workspaceId, sessionId, schedule) })
        return true
      }
      return revealAfterGroup(doc, workspaceId, sessionId, schedule)
    }

    /** 分组展开之后（或本来就展开）复查找一次；还找不到就放开分组里的「其余 N 个」。 */
    function revealAfterGroup(doc, workspaceId, sessionId, schedule) {
      var row = findWorkspaceRow(doc, 'session:' + sessionId)
      if (row !== null) {
        scrollRowIntoView(row)
        return true
      }
      var overflow = findWorkspaceRow(doc, 'overflow:' + (workspaceId === null || workspaceId === undefined ? '' : workspaceId))
      if (overflow === null) return false
      clickWorkspaceRow(overflow)
      schedule(function () {
        var again = findWorkspaceRow(doc, 'session:' + sessionId)
        if (again !== null) scrollRowIntoView(again)
      })
      return true
    }

    /** 等 React 提交完再动 DOM；没有 requestAnimationFrame 时同步跑，绝不吞掉动作。 */
    function nextFrame(fn) {
      try {
        if (typeof window !== 'undefined' && window !== null && typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(fn)
          return
        }
        if (typeof window !== 'undefined' && window !== null && typeof window.setTimeout === 'function') {
          window.setTimeout(fn, 0)
          return
        }
      } catch (error) {
        // 落到同步执行
      }
      fn()
    }

    /**
     * 从 list store 快照里分出两段（都不截断，显示多少由 pageWindow 决定）：
     *   rows   —— 正在运行 / 未读 / 待处理（待处理最前，组内按最近活动倒序）
     *   recent —— 最近活跃的已读会话（倒序）
     * 运行中 / 未读优先占位；因此一条已读会话开跑变成运行中时，是它自己挪到上面那段，
     * 不会被更旧的已读会话顶上来补位。
     * 归档会话整段不出现（与官方工作区列表一致：归档就是从列表里拿掉）。
     */
    function collectRows(snapshot, pendingMap, archivedIds) {
      var rows = []
      var recent = []
      if (snapshot === null || snapshot === undefined) return { rows: rows, recent: recent }
      var ids = Array.isArray(snapshot.ids) ? snapshot.ids : []
      var byId = snapshot.byId || {}
      var archived = Array.isArray(archivedIds) ? archivedIds : []
      for (var i = 0; i < ids.length; i++) {
        var s = byId[ids[i]]
        if (s === null || s === undefined) continue
        if (s.blank === true) continue
        if (s.origin === 'subagent') continue
        if (archived.indexOf(s.id) !== -1) continue
        var status = rowStatus(s, sessionStatusOf(pendingMap, s.id))
        if (status !== undefined) {
          rows.push({ session: s, status: status })
          continue
        }
        recent.push(s)
      }
      rows.sort(compareActive)
      recent.sort(compareRecent)
      return { rows: rows, recent: recent }
    }

    /**
     * 列表分页窗口：默认 PAGE_STEP 行，每多按一次「展示更多」再加 PAGE_STEP 行。
     * 运行中 / 未读先占满窗口，剩下的才给最近已读（活动行超过窗口时，历史一条不显示）。
     *
     * @returns `{ active, recent }` —— 两段各自显示多少行。
     */
    function pageWindow(totalActive, totalRecent, extra) {
      var steps = extra > 0 ? Math.floor(extra) + 1 : 1
      var budget = PAGE_STEP * steps
      var active = totalActive < budget ? totalActive : budget
      var room = budget - active
      if (room < 0) room = 0
      return { active: active, recent: totalRecent < room ? totalRecent : room }
    }

    // ------------------------------------------------------------ 组件

    /** 折叠箭头：展开朝下、收起朝右（由 .is-folded 里的 rotate(-90deg) 翻）。标题行与面板栏共用。 */
    function foldGlyph() {
      return React.createElement('svg', {
        className: 'dsas-fold',
        viewBox: '0 0 16 16',
        width: 16,
        height: 16,
        'aria-hidden': 'true'
      }, React.createElement('path', {
        d: 'M4.5 6.5 L8 10 L11.5 6.5',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round'
      }))
    }

    /**
     * 选项卡条的共享状态。选项卡条与「活动中对话」区是**两个 React 根**（一个插在官方
     * nav 前面、一个插在 regionArea 的锚点里），DOM 位置决定了没法共用一个根，所以用这个
     * 极小的 store 互通：折叠状态、当前标签、活动会话条数 / 未读数、「全部已读」回调。
     * 形状刻意做成 `{ subscribe, getSnapshot }` —— 两个组件都用 useSyncExternalStore 订阅。
     */
    function createTabState(initial) {
      var state = Object.assign({}, initial)
      var listeners = []
      return {
        subscribe: function (listener) {
          listeners.push(listener)
          return function () {
            for (var i = 0; i < listeners.length; i++) {
              if (listeners[i] === listener) {
                listeners.splice(i, 1)
                return
              }
            }
          }
        },
        getSnapshot: function () { return state },
        set: function (patch) {
          var next = Object.assign({}, state, patch)
          var changed = false
          for (var key in patch) {
            if (Object.prototype.hasOwnProperty.call(patch, key) && next[key] !== state[key]) {
              changed = true
              break
            }
          }
          state = next
          if (!changed) return
          for (var i = 0; i < listeners.length; i++) listeners[i]()
        }
      }
    }

    /**
     * 选项卡条：「面板 / 活动中对话」两个标签 + 行尾一个**共用**的折叠箭头。
     * - 点标签 = 切内容（收起状态下点标签顺手展开，免得点了没反应）；
     * - 点箭头 = 整块收起 / 展开，标签选择不变；
     * - 「面板」标签的数量直接读官方 nav 里有几行；「活动中对话」的数量来自活动区（store）。
     */
    function TabBar(props) {
      var state = React.useSyncExternalStore(
        React.useCallback(function (listener) { return props.store.subscribe(listener) }, [props.store]),
        React.useCallback(function () { return props.store.getSnapshot() }, [props.store])
      )
      var folded = state.folded === true
      var tab = state.tab === TAB_PANELS ? TAB_PANELS : TAB_SESSIONS
      var names = Array.isArray(props.panelNames) ? props.panelNames : []
      var panelDetail = names.length > 0 ? names.join(' / ') : '暂无面板'
      var sessions = Number(state.sessionCount) || 0
      var unread = Number(state.unread) || 0
      var badgeTitle = typeof state.badgeTitle === 'string' ? state.badgeTitle : ''

      function tabButton(id, label, count, detail) {
        var active = tab === id
        return React.createElement('button', {
          key: id,
          className: 'dsas-tab' + (active ? ' is-active' : ''),
          type: 'button',
          role: 'tab',
          'aria-selected': active ? 'true' : 'false',
          title: detail,
          onClick: function () { props.onSelectTab(id) }
        },
          React.createElement('span', { className: 'dsas-tab-label' }, label),
          React.createElement('span', { className: 'dsas-badge' }, String(count))
        )
      }

      return React.createElement('div', {
        className: TABBAR_CLASS + (folded ? ' is-folded' : ''),
        'data-tab': tab
      },
        tabButton(TAB_PANELS, '面板', names.length, '全局面板：' + panelDetail),
        tabButton(TAB_SESSIONS, '运行中会话', sessions,
          badgeTitle === '' ? '正在运行或未读的会话' : badgeTitle),
        React.createElement('span', { className: 'dsas-spacer' }),
        // 「全部已读」只在真的看得见列表时给（收起 / 切到面板标签时它没有意义）。
        !folded && tab === TAB_SESSIONS && unread > 0 && typeof state.markAllRead === 'function'
          ? React.createElement('button', {
              className: 'dsas-action',
              type: 'button',
              onClick: function () { state.markAllRead() },
              title: '清除所有会话的未读标记'
            }, '全部已读')
          : null,
        React.createElement('button', {
          className: 'dsas-tabbar-fold',
          type: 'button',
          'aria-expanded': folded ? 'false' : 'true',
          'aria-label': folded ? '展开面板与运行中会话' : '收起面板与运行中会话',
          title: folded ? '展开' : '收起',
          onClick: function () { props.onToggleFold() }
        }, foldGlyph())
      )
    }

    /**
     * 官方 StateDot 的等价渲染（ui-primitives/lib/types/StateDot.js）：
     * ongoing 是 14px 的圆环 SVG（轨道 + 呼吸弧线），其余状态是 10px 实心圆点。
     */
    function stateGlyph(state) {
      if (state !== 'ongoing') {
        return React.createElement('span', {
          className: 'dsas-dot',
          'data-state': state,
          'aria-hidden': 'true'
        })
      }
      return React.createElement('svg', {
        className: 'dsas-spinner',
        'data-state': 'ongoing',
        width: SPINNER_SIZE,
        height: SPINNER_SIZE,
        viewBox: '0 0 24 24',
        'aria-hidden': 'true'
      }, React.createElement('g', { className: 'dsas-spinner-motion' },
        React.createElement('circle', { className: 'dsas-spinner-track', cx: '12', cy: '12', r: '9.5' }),
        React.createElement('circle', { className: 'dsas-spinner-arc', cx: '12', cy: '12', r: '9.5' })
      ))
    }

    /**
     * 一行会话。结构与度量照抄官方工作区会话行（`Rows` 的 sessionRow）：
     * 单行、`height: var(--dsas-row-h)`（32px）、状态点槽 16×20、标题 14px/20px、
     * 右侧相对时间 10px/16px。会话名后面紧跟一截灰色小字（workspace 属性）=
     * `会话名.../工作区`（未分组时用它自己的工作目录名）—— 标题占满剩余宽度、超出省略，
     * 小字贴住它的右边缘并自己截断，所以整区**只有单行一种度量**。
     * 完整路径仍只在行的 tooltip 里给。
     */
    function Row(props) {
      var s = props.session
      var status = props.status
      var now = props.now
      var ago = formatAgo(s.updatedAt, now)
      var label = status === undefined ? '已读' : status.label
      var workspace = props.workspace === undefined || props.workspace === null ? '' : String(props.workspace)

      return React.createElement('div', {
        className: 'dsas-row' + (props.current === true ? ' is-current' : '') + (props.menuOpen === true ? ' menu-open' : ''),
        role: 'button',
        // 选中态跟着官方 store 的 current 走：面板里选中的那条，就是工作区列表里选中的那条。
        'aria-current': props.current === true ? 'true' : null,
        tabIndex: 0,
        title: label + '：' + sessionTitle(s) + (s.cwd ? '\n' + s.cwd : ''),
        onClick: function (event) {
          var target = event.target
          if (target !== null && target !== undefined && typeof target.closest === 'function') {
            // 行尾动作自己会 stopPropagation；这里再兜一层：万一合成事件的冒泡顺序在某版本
            // 变化、或按钮的点击被浏览器当成行点击，也不能把「点 ⋯ / 点 ×」变成「打开会话」。
            if (target.closest('.dsas-close') !== null) return
            if (target.closest('.dsas-menu-btn') !== null) return
            if (target.closest('.dsas-menu') !== null) return
          }
          props.onOpen(s.id)
        },
        onKeyDown: function (event) {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            props.onOpen(s.id)
          }
        }
      },
        // 状态点槽位与官方 `.slot` 同尺寸（16×20）：已读行留空，标题因此与带点的行左对齐。
        React.createElement('span', { className: 'dsas-slot' }, status === undefined ? null : stateGlyph(status.state)),
        // 标题 + 所属工作区**同一行**：`会话名.../工作区`（工作区名拿不到时只有标题）。
        React.createElement('div', { className: 'dsas-main' },
          React.createElement('div', { className: 'dsas-name' }, sessionTitle(s)),
          workspace === ''
            ? null
            : React.createElement('span', { className: 'dsas-sub', title: workspace }, '/' + workspace)
        ),
        ago === '' ? null : React.createElement('span', { className: 'dsas-time' }, ago),
        status !== undefined && status.state === 'done'
          ? React.createElement('button', {
              className: 'dsas-close',
              type: 'button',
              title: '标记已读（打开该会话）',
              'aria-label': '标记已读',
              onClick: function (event) {
                event.stopPropagation()
                props.onOpen(s.id)
              }
            }, '×')
          : null,
        React.createElement('button', {
          className: 'dsas-menu-btn',
          type: 'button',
          title: '更多操作',
          'aria-label': '更多操作',
          'aria-haspopup': 'menu',
          'aria-expanded': props.menuOpen === true,
          onClick: function (event) {
            event.stopPropagation()
            props.onMenu(s.id, menuAnchor(event.currentTarget))
          },
          // 按下阶段也拦住：有的输入路径会把 mousedown 先交给行，行若在 mousedown 里
          // 做导航就会把这次点击吃掉（表现仍是「点 ⋯ 没反应」）。
          onMouseDown: function (event) { event.stopPropagation() },
          onPointerDown: function (event) { event.stopPropagation() }
        }, '⋯'),
        props.menuOpen === true
          ? React.createElement('div', {
              className: 'dsas-menu',
              role: 'menu',
              // 原生兜底监听器（Panel 里的 effect）靠这两个 data 属性认菜单项与会话，
              // 不依赖 React 合成事件的绑定关系。
              'data-session': String(s.id),
              style: props.menuRect === null || props.menuRect === undefined
                ? null
                : { top: String(props.menuRect.top) + 'px', right: String(props.menuRect.right) + 'px' }
            },
              MENU_ITEMS.map(function (item) {
                // **pointerdown 触发动作，click 只作兜底**：菜单项的 click 在某些输入路径上
                // 会先被 document 捕获阶段的「点空白关菜单」监听器收走（菜单先卸载、click
                // 落空），表现就是「菜单弹出来了、点归档/重命名没任何反应」。pointerdown
                // 比 mousedown/click 都早，先到先执行。
                //
                // 另外 Panel 在菜单打开时还给每个菜单项挂了一组**原生**捕获监听器
                // （见 menuId 那个 effect）：React 合成事件哪一层失效，原生这一层仍能命中。
                // 两边谁先跑都行，靠菜单容器上的 data-fired 标记保证只执行一次。
                var fired = false
                function fire(event) {
                  event.stopPropagation()
                  if (fired) return
                  fired = true
                  var menuEl = event.currentTarget !== null && event.currentTarget !== undefined && typeof event.currentTarget.closest === 'function'
                    ? event.currentTarget.closest('.dsas-menu')
                    : null
                  if (menuEl !== null && menuEl.getAttribute('data-fired') === '1') return
                  if (menuEl !== null) menuEl.setAttribute('data-fired', '1')
                  props.onAction(item.id, s)
                }
                return React.createElement('button', {
                  key: item.id,
                  className: 'dsas-menu-item',
                  type: 'button',
                  role: 'menuitem',
                  'data-action': item.id,
                  onPointerDown: fire,
                  onClick: fire
                }, item.label)
              })
            )
          : null
      )
    }

    // 服务缺席时的空 store：getSnapshot 必须返回同一个引用，否则 useSyncExternalStore 会死循环。
    var EMPTY_PENDING = new Map()
    var EMPTY_ARCHIVE = { archivedSessionIds: [] }
    var EMPTY_PANEL_INFO = { activePanelId: null }
    function noopSubscribe() { return function () {} }
    var EMPTY_PENDING_STORE = { subscribe: noopSubscribe, getSnapshot: function () { return EMPTY_PENDING } }
    var EMPTY_ARCHIVE_STORE = { subscribe: noopSubscribe, getSnapshot: function () { return EMPTY_ARCHIVE } }
    var EMPTY_PANEL_INFO_STORE = { subscribe: noopSubscribe, getSnapshot: function () { return EMPTY_PANEL_INFO } }

    /**
     * 当前会话 id —— 跟官方工作区列表**同一句**（ui-workspace 的 WorkspaceBrowser）：
     *
     *     Object.values(list.byId).find((s) => (s.retainedBy.mainView ?? 0) > 0)?.id
     *
     * **不是** `sessions.list` 快照里的 `current`：0.1.7 起那个字段已经没有了，真正的
     * selection store 挪进了 uiWorkspace 内部（持久化名 `dsh.sessions.current`），列表里的
     * 「谁被选中」改由每条摘要的 `retainedBy.mainView`（主视图还持有几个引用）决定。
     * 以前只读 `current` 的写法在 0.1.7 上恒等于 undefined，表现就是「本区永远不高亮、
     * 官方列表点了也不跟着亮」。
     *
     * 老版本兜底：快照里**根本没有** `retainedBy` 字段时（老 DSH），退回读 `current`；
     * 新版本里一条都没有主视图引用就是「没选中」，与官方一致地不高亮。
     */
    function currentSessionId(snapshot) {
      if (snapshot === null || snapshot === undefined) return undefined
      var byId = snapshot.byId
      var sawRetainedBy = false
      if (byId !== null && byId !== undefined) {
        var ids = Object.keys(byId)
        for (var i = 0; i < ids.length; i++) {
          var session = byId[ids[i]]
          if (session === null || session === undefined) continue
          var retained = session.retainedBy
          if (retained === undefined || retained === null) continue
          sawRetainedBy = true
          if (Number(retained.mainView) > 0) return session.id
        }
      }
      return sawRetainedBy ? undefined : snapshot.current
    }

    function PanelHost(props) {
      // 官方 useSessions / useSessionPendingInteraction 的等价绑定：直接订阅这几个
      // observable 快照源（running / completed / 待处理变了、列表重排了都会重渲染）。
      var snapshot = React.useSyncExternalStore(
        React.useCallback(function (listener) { return props.store.subscribe(listener) }, [props.store]),
        React.useCallback(function () { return props.store.getSnapshot() }, [props.store])
      )
      var pending = React.useSyncExternalStore(
        React.useCallback(function (listener) { return props.pendingStore.subscribe(listener) }, [props.pendingStore]),
        React.useCallback(function () { return props.pendingStore.getSnapshot() }, [props.pendingStore])
      )
      var archive = React.useSyncExternalStore(
        React.useCallback(function (listener) { return props.archiveStore.subscribe(listener) }, [props.archiveStore]),
        React.useCallback(function () { return props.archiveStore.getSnapshot() }, [props.archiveStore])
      )
      // 全局面板是否正开着（插件页 / 自动化任务页 / MCP 页…）：官方工作区列表这时**不高亮**
      // 任何会话，本区跟着一起不亮，两边的选中态才不会各说各话。
      var panelInfo = React.useSyncExternalStore(
        React.useCallback(function (listener) { return props.panelInfoStore.subscribe(listener) }, [props.panelInfoStore]),
        React.useCallback(function () { return props.panelInfoStore.getSnapshot() }, [props.panelInfoStore])
      )

      // 相对时间每分钟走一格，免得「刚刚」一直不变。
      var tickState = React.useState(0)
      var setTick = tickState[1]
      React.useEffect(function () {
        var id = window.setInterval(function () { setTick(function (n) { return n + 1 }) }, 60000)
        return function () { window.clearInterval(id) }
      }, [])

      return React.createElement(Panel, {
        snapshot: snapshot,
        pending: pending,
        archived: archive !== null && archive !== undefined && Array.isArray(archive.archivedSessionIds)
          ? archive.archivedSessionIds
          : EMPTY_ARCHIVE.archivedSessionIds,
        // 同一份 workspaces.list 快照里还带着工作区列表（workspaceId / title / path /
        // sessionIds），会话名后面那截 `/工作区` 就是从这里解析「这个会话属于哪个工作区」。
        workspaceSnapshot: archive,
        now: Date.now(),
        actions: props.actions,
        open: props.open,
        openQuiet: props.openQuiet,
        uiStore: props.uiStore,
        panelActive: panelInfo !== null && panelInfo !== undefined && panelInfo.activePanelId !== null && panelInfo.activePanelId !== undefined
      })
    }

    function Panel(props) {
      var collected = collectRows(props.snapshot, props.pending, props.archived)
      var rows = collected.rows
      var recent = collected.recent

      var running = 0
      var unread = 0
      var waiting = 0
      for (var i = 0; i < rows.length; i++) {
        var state = rows[i].status.state
        if (state === 'ongoing') running += 1
        else if (state === 'done') unread += 1
        else waiting += 1
      }
      // 选中态：跟官方工作区列表同一句（见 currentSessionId），并且在全局面板打开时一起
      // 不亮 —— 两边读同一份摘要字段，所以在哪边点一下，另一边立刻跟着高亮。
      var current = props.panelActive === true ? undefined : currentSessionId(props.snapshot)

      // 折叠状态与当前标签都在共享 store 里（选项卡条是另一个 React 根）：整块收起、或切到
      // 「面板」标签时，本区不渲染内容（容器也会被 apply 那边补上 .is-hidden）。
      var uiState = React.useSyncExternalStore(
        React.useCallback(function (listener) { return props.uiStore.subscribe(listener) }, [props.uiStore]),
        React.useCallback(function () { return props.uiStore.getSnapshot() }, [props.uiStore])
      )
      var isPanelHidden = uiState.folded === true || (uiState.tab === TAB_PANELS ? TAB_PANELS : TAB_SESSIONS) !== TAB_SESSIONS

      // 「展示更多」按了几次：0 = 默认一屏（PAGE_STEP 行），每按一次多放 PAGE_STEP 行。
      var moreState = React.useState(0)
      var extraSteps = moreState[0]
      var setExtraSteps = moreState[1]

      // 打开中的行内菜单：{ id, top, right }（top/right 是按钮现算的 fixed 落点）
      // 与重命名 / 归档确认弹层状态。
      var menuState = React.useState(null)
      var menu = menuState[0]
      var setMenu = menuState[1]
      var menuId = menu === null || menu === undefined ? null : menu.id
      /** 「⋯」被点：记下是哪个会话 + 这一帧按钮的视口落点。 */
      function openMenu(id, anchor) {
        // 不弹任何提示：提示条会造成列表高度变化（列表上下跳），点菜单这种高频动作
        // 尤其不能有额外反馈 —— 菜单本身弹出就是反馈。
        setMenu({ id: id, top: anchor.top, right: anchor.right })
      }
      var renameState = React.useState(null)
      var rename = renameState[0]
      var setRename = renameState[1]
      // 归档被「还有工作在跑」拒绝时的确认弹层（官方同款：先停再归档）、
      // 以及一条 4 秒后自己消失的行内提示（归档失败等，不能再只写 console）。
      var archiveState = React.useState(null)
      var archiveConfirm = archiveState[0]
      var setArchiveConfirm = archiveState[1]
      var noticeState = React.useState(null)
      var notice = noticeState[0]
      var setNotice = noticeState[1]

      // 提示条自动收起：普通诊断留 20 秒（够在另一侧读页面状态），错误留 2 分钟
      // （错误信息是排查的唯一线索，一闪就没等于没提示）。
      React.useEffect(function () {
        if (notice === null) return undefined
        var timer = window.setTimeout(function () { setNotice(null) }, notice.tone === 'error' ? 120000 : 20000)
        return function () { window.clearTimeout(timer) }
      }, [notice])

      // 收起 / 切到「面板」标签时把「展示更多」的步数清零，下次回到这个标签就是默认一屏。
      React.useEffect(function () {
        if (isPanelHidden) setExtraSteps(0)
      }, [isPanelHidden])

      // 切到别的会话：只关掉行内菜单，**不动「展示更多」的展开步数**。
      // 以前这里会 setExtraSteps(0)：用户点了几次「展示更多」把列表拉开，一点别的会话，
      // 列表就被强制收回一屏 —— 本区高度骤降，下面的官方「工作区」列表整体上跳，
      // 看上去就是「对话位置乱了」。展开与否是用户自己的选择，切换会话不该替他收回。
      React.useEffect(function () {
        setMenu(null)
      }, [current])

      // 点空白处 / Esc 关掉行内菜单。落点在「⋯」按钮或菜单自己身上时不关：
      // 否则 mousedown 就把菜单卸了，随后的 click 根本没机会落到菜单项上。
      React.useEffect(function () {
        if (menuId === null) return undefined
        var doc = globalThis.document
        function onDown(event) {
          var target = event.target
          if (target !== null && target !== undefined && typeof target.closest === 'function') {
            if (target.closest('.dsas-menu') !== null) return
            if (target.closest('.dsas-menu-btn') !== null) return
          }
          setMenu(null)
        }
        function onKey(event) { if (event.key === 'Escape') setMenu(null) }
        doc.addEventListener('mousedown', onDown, true)
        doc.addEventListener('keydown', onKey, true)
        return function () {
          doc.removeEventListener('mousedown', onDown, true)
          doc.removeEventListener('keydown', onKey, true)
        }
      }, [menuId])

      // 原生兜底：菜单打开后，直接给菜单 DOM 挂捕获阶段的 pointerdown/click 监听。
      // 不经过 React 合成事件 —— 只要浏览器能把事件送到菜单项，这一层就会执行；
      // 「菜单弹出来了、点归档/重命名没反应」就是靠这一层兜住的。
      // 执行前先在菜单容器上打 data-fired，React 的处理器随后会看到并跳过（不会执行两次）。
      React.useEffect(function () {
        if (menuId === null) return undefined
        var doc = globalThis.document
        var menuEl = doc.querySelector('.dsas-menu')
        if (menuEl === null) return undefined
        var sessionId = menuEl.getAttribute('data-session')
        var byId = props.snapshot !== null && props.snapshot !== undefined ? props.snapshot.byId : null
        var session = byId !== null && byId !== undefined && sessionId !== null && sessionId !== undefined ? byId[sessionId] : null
        function onItemDown(event) {
          var target = event.target
          if (target === null || target === undefined || typeof target.closest !== 'function') return
          var item = target.closest('.dsas-menu-item')
          if (item === null) return
          var action = item.getAttribute('data-action')
          if (action === null) return
          if (menuEl.getAttribute('data-fired') === '1') return
          menuEl.setAttribute('data-fired', '1')
          event.preventDefault()
          event.stopPropagation()
          if (session !== null && session !== undefined) {
            runActionSafe(action, session)
          } else {
            console.warn('[dsh-active-sessions] 菜单项找不到会话', sessionId)
            setNotice({ tone: 'error', text: '菜单已过期，请重新打开' })
          }
        }
        menuEl.addEventListener('pointerdown', onItemDown, true)
        menuEl.addEventListener('click', onItemDown, true)
        return function () {
          menuEl.removeEventListener('pointerdown', onItemDown, true)
          menuEl.removeEventListener('click', onItemDown, true)
        }
      }, [menuId])

      /** 行内菜单选了一项：三个动作都走官方服务，官方列表与本区一起变。 */
      function runAction(action, session) {
        setMenu(null)
        // 点击本身不弹提示（会推挤列表、让行上下跳）。只有真正失败时才浮出错误条，
        // 而且错误条是绝对定位浮层，不占布局高度（见 .dsas-notice 的 CSS）。
        if (action === 'rename') {
          setRename({ id: session.id, title: sessionTitle(session), draft: sessionTitle(session), error: null, busy: false })
          return
        }
        if (action === 'fork') {
          function forkFail(error) {
            console.warn('[dsh-active-sessions] 分叉会话失败', session.id, error)
            setNotice({ tone: 'error', text: '分叉失败：' + errorText(error) })
          }
          try {
            Promise.resolve(props.actions.fork(session.id)).catch(forkFail)
          } catch (error) {
            forkFail(error)
          }
          return
        }
        if (action === 'archive') {
          requestArchive(session)
        }
      }

      /**
       * 给 runAction 套一层异常兜底：菜单项动作里任何一步抛错（服务缺方法、探针字段变了、
       * 官方 API 改名…）都不能静默——控制台一行 + 区域顶部一条错误提示，至少知道「点了、
       * 在这里炸的」。菜单项的 pointerdown/click 都走这里。
       */
      function runActionSafe(action, session) {
        try {
          runAction(action, session)
        } catch (error) {
          console.warn('[dsh-active-sessions] 菜单动作异常', action, error)
          try {
            setNotice({ tone: 'error', text: '操作异常：' + errorText(error) })
          } catch (e) {
            // 提示条本身失败就只剩 console
          }
        }
      }

      /**
       * 归档一个会话。Host 对**还有工作在跑**的会话默认拒绝（0.2.x 的
       * `workspace/session-active`），旧写法只写一行 console，界面上完全看不出
       * 「点过、被拒了」—— 表现就是「点了归档没效果」。现在：
       *   1) 普通失败 → 行内提示条，4 秒后消失；
       *   2) 「还有工作在跑」→ 弹确认层，确认后带 `{ stopActivity: true }` 重试，
       *      与官方侧栏「停止并归档」完全同一条路径。
       */
      function requestArchive(session) {
        function fail(error) {
          var activity = activeSessionRefusal(error)
          if (activity !== undefined) {
            setArchiveConfirm({
              id: session.id,
              title: sessionTitle(session),
              activity: activity,
              busy: false,
              error: null
            })
            return
          }
          console.warn('[dsh-active-sessions] 归档会话失败', session.id, error)
          setNotice({ tone: 'error', text: '归档失败：' + errorText(error) })
        }
        try {
          Promise.resolve(props.actions.archive(session.id)).catch(fail)
        } catch (error) {
          fail(error)
        }
      }

      /** 确认「停止并归档」：带 stopActivity 重试；失败把原因留在弹层里。 */
      function submitArchive() {
        if (archiveConfirm === null || archiveConfirm.busy === true) return
        var target = archiveConfirm
        setArchiveConfirm({ id: target.id, title: target.title, activity: target.activity, busy: true, error: null })
        function fail(error) {
          console.warn('[dsh-active-sessions] 停止并归档失败', target.id, error)
          setArchiveConfirm(function (prev) {
            if (prev === null) return prev
            return { id: prev.id, title: prev.title, activity: prev.activity, busy: false, error: errorText(error) }
          })
        }
        try {
          Promise.resolve(props.actions.archive(target.id, { stopActivity: true })).then(function () {
            setArchiveConfirm(null)
            setNotice({ tone: 'success', text: '已停止并归档' })
          }).catch(fail)
        } catch (error) {
          fail(error)
        }
      }

      function updateDraft(event) {
        var value = event.target.value
        setRename(function (prev) { return prev === null ? prev : { id: prev.id, title: prev.title, draft: value, error: null, busy: prev.busy } })
      }

      function submitRename() {
        if (rename === null || rename.busy === true || renameBlocked(rename.draft, rename.title)) return
        var next = { id: rename.id, title: rename.title, draft: rename.draft, error: null, busy: true }
        setRename(next)
        try {
          Promise.resolve(props.actions.rename(rename.id, rename.draft.trim())).then(function () {
            setRename(null)
          }).catch(function (error) {
            setRename(function (prev) {
              if (prev === null) return prev
              return { id: prev.id, title: prev.title, draft: prev.draft, error: errorText(error), busy: false }
            })
            setNotice({ tone: 'error', text: '重命名失败：' + errorText(error) })
          })
        } catch (error) {
          setRename({ id: rename.id, title: rename.title, draft: rename.draft, error: errorText(error), busy: false })
          setNotice({ tone: 'error', text: '重命名失败：' + errorText(error) })
        }
      }

      function markAllRead() {
        var targets = rows.filter(function (row) { return row.status.state === 'done' }).map(function (row) { return row.session.id })
        // 这里刻意用不带定位的打开：逐个清未读时不需要官方列表来回滚动。
        var openQuiet = typeof props.openQuiet === 'function' ? props.openQuiet : props.open
        targets.forEach(function (id) {
          try {
            openQuiet(id)
          } catch (e) {
            // 单条失败不影响其余
          }
        })
        if (targets.length > 0 && current !== undefined && targets.indexOf(current) === -1) {
          try {
            openQuiet(current)
          } catch (e) {
            // 还原失败时保留最后一次成功的选择
          }
        }
      }

      // 所属工作区（会话名后面那截 `/dsh`）从同一份 workspaces.list 快照里反查。
      var titles = workspaceTitleMap(props.workspaceSnapshot)

      // 默认一屏 = PAGE_STEP 行；多按一次「展示更多」窗口就长一屏，列表高度也跟着长
      // （见下面的 listStyle），最多到视口的 60%，再多就在列表内部滚。
      var page = pageWindow(rows.length, recent.length, extraSteps)
      var visibleRows = rows.slice(0, page.active)
      var visibleRecent = recent.slice(0, page.recent)
      var hiddenCount = (rows.length - visibleRows.length) + (recent.length - visibleRecent.length)

      var badgeTitle = running + ' 个正在运行，' + unread + ' 个未读'
      if (waiting > 0) badgeTitle += '，' + waiting + ' 个待处理'

      var markAllReadRef = React.useRef(markAllRead)
      markAllReadRef.current = markAllRead
      var stableMarkAllRead = React.useCallback(function () {
        if (typeof markAllReadRef.current === 'function') markAllReadRef.current()
      }, [])

      // 选项卡条（另一个 React 根）要显示：标签数量徽标、tooltip、「全部已读」。
      // 传入稳定引用 stableMarkAllRead（内部通过 ref 读取最新闭包），避免因函数引用变化
      // 触发 uiStore.set → Panel 重渲染的无限循环。
      React.useEffect(function () {
        props.uiStore.set({
          sessionCount: rows.length,
          unread: unread,
          badgeTitle: badgeTitle,
          markAllRead: stableMarkAllRead
        })
      }, [rows.length, unread, badgeTitle, stableMarkAllRead])

      var body = null
      if (rows.length === 0 && recent.length === 0) {
        body = React.createElement('div', { className: 'dsas-empty' }, '没有正在运行或未读的会话')
      } else {
        var items = visibleRows.map(function (row) {
          return React.createElement(Row, {
            key: String(row.session.id),
            session: row.session,
            status: row.status,
            current: row.session.id === current,
            menuOpen: menuId === row.session.id,
            menuRect: menuId === row.session.id ? menu : null,
            workspace: workspaceLabelOf(row.session, titles),
            now: props.now,
            onOpen: props.open,
            onMenu: openMenu,
            onAction: runActionSafe
          })
        })
        // 不再插「最近已读」小标：两段直接连排，靠「有没有状态点」区分。
        // 已读行不带状态点（status 省略）：只留占位，标题与上面的行对齐。
        for (var r = 0; r < visibleRecent.length; r++) {
          var s = visibleRecent[r]
          items.push(React.createElement(Row, {
            key: 'r:' + String(s.id),
            session: s,
            current: s.id === current,
            menuOpen: menuId === s.id,
            menuRect: menuId === s.id ? menu : null,
            workspace: workspaceLabelOf(s, titles),
            now: props.now,
            onOpen: props.open,
            onMenu: openMenu,
            onAction: runActionSafe
          }))
        }
        // 列表高度跟着「已显示的行数」走：点一次「展示更多」列表就真的长一屏（有明确反馈），
        // 上限是视口的 60%（再多就在列表内滚），免得把下面的官方「工作区」区挤没。
        var visibleCount = visibleRows.length + visibleRecent.length
        var listStyle = {
          maxHeight: 'min(calc(var(--dsas-row-h) * ' + Math.max(1, visibleCount) + ' + var(--dsas-row-gap) * ' +
            Math.max(0, visibleCount - 1) + '), 60vh)'
        }
        // 按钮行放在滚动区**外面**：列表滚起来它不动，也不会占掉一屏的行数。
        var foot = hiddenCount > 0 || extraSteps > 0
          ? React.createElement('div', { className: 'dsas-foot' },
              hiddenCount > 0
                ? React.createElement('button', {
                    className: 'dsas-more',
                    type: 'button',
                    onClick: function () { setExtraSteps(function (prev) { return prev + 1 }) },
                    title: '再显示 ' + PAGE_STEP + ' 个（还有 ' + hiddenCount + ' 个）'
                  }, '展示更多')
                : null,
              extraSteps > 0
                ? React.createElement('button', {
                    className: 'dsas-less',
                    type: 'button',
                    onClick: function () { setExtraSteps(0) },
                    title: '收回到默认一屏（' + PAGE_STEP + ' 行）'
                  }, '收起')
                : null
            )
          : null
        body = React.createElement('div', { className: 'dsas-body' },
          React.createElement('div', { className: 'dsas-list', style: listStyle }, items),
          foot
        )
      }

      var dialog = rename === null ? null : React.createElement('div', { className: 'dsas-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '重命名会话' },
        React.createElement('div', {
          className: 'dsas-mask',
          onClick: function () { if (rename.busy !== true) setRename(null) }
        }),
        React.createElement('div', { className: 'dsas-dialog' },
          React.createElement('div', { className: 'dsas-dialog-head' },
            React.createElement('h2', { className: 'dsas-dialog-title' }, '重命名会话'),
            React.createElement('button', {
              className: 'dsas-dialog-close',
              type: 'button',
              'aria-label': '关闭',
              disabled: rename.busy === true,
              onClick: function () { if (rename.busy !== true) setRename(null) }
            }, '×')
          ),
          React.createElement('div', { className: 'dsas-dialog-body' },
            React.createElement('input', {
              className: 'dsas-input',
              type: 'text',
              value: rename.draft,
              autoFocus: true,
              disabled: rename.busy === true,
              'aria-label': '会话名称',
              onChange: updateDraft,
              onKeyDown: function (event) {
                event.stopPropagation()
                if (event.key === 'Enter') submitRename()
                if (event.key === 'Escape' && rename.busy !== true) setRename(null)
              }
            }),
            rename.error === null || rename.error === undefined
              ? null
              : React.createElement('div', { className: 'dsas-error' }, rename.error)
          ),
          React.createElement('div', { className: 'dsas-dialog-foot' },
            React.createElement('button', {
              className: 'dsas-btn',
              type: 'button',
              disabled: rename.busy === true,
              onClick: function () { if (rename.busy !== true) setRename(null) }
            }, '取消'),
            React.createElement('button', {
              className: 'dsas-btn dsas-btn-primary',
              type: 'button',
              disabled: rename.busy === true || renameBlocked(rename.draft, rename.title),
              onClick: submitRename
            }, '重命名')
          )
        )
      )

      // 收起 / 切到「面板」标签时**不卸载**列表，只由 apply 那边给容器补 .is-hidden
      // （display:none）—— 跨 React 根的状态变化不适合决定这里渲染什么：两个根各自渲染，
      // 一次"store 变了"引发的子树插入在这种场景下不可靠；隐藏纯走 CSS 最稳。
      //
      // 归档确认层与提示条：都是「点了要有反馈」的那一半。归档被 Host 以
      // workspace/session-active 拒绝时弹确认（与官方侧栏同一条路径）；其他失败给提示条。
      var noticeEl = notice === null || notice === undefined
        ? null
        : React.createElement('div', {
            className: 'dsas-notice' + (notice.tone === 'success' ? ' is-success' : notice.tone === 'info' ? ' is-info' : ''),
            role: 'status'
          }, notice.text)

      var archiveDialog = archiveConfirm === null ? null : React.createElement('div', {
        className: 'dsas-modal',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': '停止并归档此会话？'
      },
        React.createElement('div', {
          className: 'dsas-mask',
          onClick: function () { if (archiveConfirm.busy !== true) setArchiveConfirm(null) }
        }),
        React.createElement('div', { className: 'dsas-dialog' },
          React.createElement('div', { className: 'dsas-dialog-head' },
            React.createElement('h2', { className: 'dsas-dialog-title' }, '停止并归档此会话？'),
            React.createElement('button', {
              className: 'dsas-dialog-close',
              type: 'button',
              'aria-label': '关闭',
              disabled: archiveConfirm.busy === true,
              onClick: function () { if (archiveConfirm.busy !== true) setArchiveConfirm(null) }
            }, '×')
          ),
          React.createElement('div', { className: 'dsas-dialog-body' },
            React.createElement('p', { className: 'dsas-dialog-text' },
              '“' + archiveConfirm.title + '”仍有正在进行的工作。归档会先停止这些工作；之后可在官方侧栏筛选「全部对话（显示已归档）」中恢复。'),
            archiveConfirm.activity.length > 0
              ? React.createElement('ul', { className: 'dsas-activity' },
                  archiveConfirm.activity.map(function (entry, index) {
                    return React.createElement('li', { key: String(index) }, activityText(entry))
                  })
                )
              : null,
            archiveConfirm.error === null || archiveConfirm.error === undefined
              ? null
              : React.createElement('div', { className: 'dsas-error' }, archiveConfirm.error)
          ),
          React.createElement('div', { className: 'dsas-dialog-foot' },
            React.createElement('button', {
              className: 'dsas-btn',
              type: 'button',
              disabled: archiveConfirm.busy === true,
              onClick: function () { setArchiveConfirm(null) }
            }, '取消'),
            React.createElement('button', {
              className: 'dsas-btn dsas-btn-primary',
              type: 'button',
              disabled: archiveConfirm.busy === true,
              onClick: submitArchive
            }, archiveConfirm.busy === true ? '正在归档…' : '停止并归档')
          )
        )
      )

      return React.createElement(React.Fragment, null, noticeEl, body, dialog, archiveDialog)
    }

    // ------------------------------------------------------------ 挂载

    /** 选项卡条上次是收起还是展开（没存过 / 存不下返回 null，由调用方给默认值）。 */
    function readTabBarFold() {
      try {
        var store = window.localStorage
        if (store === null || store === undefined) return null
        var raw = store.getItem(TABBAR_FOLD_KEY)
        if (raw === 'collapsed') return true
        if (raw === 'expanded') return false
      } catch (error) {
        // 隐私模式 / 存储被禁用：退回默认值，不影响功能
      }
      return null
    }

    function writeTabBarFold(folded) {
      try {
        var store = window.localStorage
        if (store === null || store === undefined) return
        store.setItem(TABBAR_FOLD_KEY, folded ? 'collapsed' : 'expanded')
      } catch (error) {
        // 存不下就只在本次会话里生效
      }
    }

    /** 上次停在哪个标签（'panels' / 'sessions'；没存过 / 存不下返回 null）。 */
    function readTabBarTab() {
      try {
        var store = window.localStorage
        if (store === null || store === undefined) return null
        var raw = store.getItem(TABBAR_TAB_KEY)
        if (raw === TAB_PANELS) return TAB_PANELS
        if (raw === TAB_SESSIONS) return TAB_SESSIONS
      } catch (error) {
        // 同上
      }
      return null
    }

    function writeTabBarTab(tab) {
      try {
        var store = window.localStorage
        if (store === null || store === undefined) return
        store.setItem(TABBAR_TAB_KEY, tab === TAB_PANELS ? TAB_PANELS : TAB_SESSIONS)
      } catch (error) {
        // 同上
      }
    }

    /** 把自带容器插成官方工作区区锚点的第一个子节点（即官方文件夹列表之上）；锚点还没出现就先摘下来。 */
    function mountInto(root, doc) {
      var anchor = doc.querySelector(SLOT_SELECTOR)
      if (anchor === null) {
        if (root.parentNode !== null) root.parentNode.removeChild(root)
        return
      }
      // 交给 React 之前确保容器认得自己属于哪个 document（挂到 document 之外
      // 的临时节点上时它可能是 null，React 渲染 SVG 子元素会因此拿不到 document）。
      if (root.ownerDocument === null || root.ownerDocument === undefined) root.ownerDocument = doc
      // 位置对了就别动：官方锚点是 display:contents，作为它的第一个子节点，本区在
      // regionArea（flex 列）里就排在官方「工作区」区之前 —— 也就是紧挨着文件夹列表
      // 上方。官方锚点在导航时会被整个换掉，换过之后才需要重挂；挂好之后不再移动，
      // 免得在 mousedown/mouseup 之间挪节点而吃掉点击。
      if (root.parentNode === anchor) return
      if (root.parentNode !== null) root.parentNode.removeChild(root)
      anchor.insertBefore(root, anchor.firstChild)
    }

    function apply(ctx) {
      var doc = document
      ensureStyle(doc)

      var sessions = ctx.get('sessions')
      var layout = ctx.get('layout')
      // uiSession / workspaces 已在 inject 里声明，所以 apply 一定在它们就绪之后跑，
      // 这里必定拿得到实例。**不能只用 ctx.get 裸读**：cordis 的服务是 waitable 的，
      // 插件模块并行加载、apply 顺序不等于 bundles 声明顺序，裸读在服务 fiber 还没
      // active 时会返回 undefined（官方 ui-workspace 的 inject 注释说的也是这件事），
      // 而下面的 pendingStore 只在 apply 时解析一次 —— 一旦此刻读空，橙点与绿点就会
      // 被永久钉在空 store 上（表现：正在等你回话的会话仍显示转圈）。
      // 兜底分支保留：将来服务字段改名时只是状态点不亮，不会让整块面板挂不上。
      var uiSession = ctx.get('uiSession')
      var workspaces = ctx.get('workspaces')
      // 行内动作走官方服务：uiWorkspace 是官方工作区插件的 UI 适配层
      // （forkSession / archiveSession 都带它自己的导航守卫），缺它就退回控制器 API。
      var uiWorkspace = ctx.get('uiWorkspace')
      // 待处理交互的取值源：0.1.7 起官方并入 uiSession.sessionStatus
      // （{running, pendingInteraction, completionUnread}）；0.1.5/0.1.6 是
      // uiSession.pendingInteractions。两者都是 {subscribe, getSnapshot} 的 observable，
      // 所以这里只切换数据源，取值形状与字段兜底由 pendingKindOf / rowStatus 兼容
      // （行状态点、运行中、完成未读都从这一份取，与官方 Rows 一致）。
      var pendingStore = uiSession !== null && uiSession !== undefined && uiSession.sessionStatus !== null && uiSession.sessionStatus !== undefined
        ? uiSession.sessionStatus
        : uiSession !== null && uiSession !== undefined && uiSession.pendingInteractions !== null && uiSession.pendingInteractions !== undefined
          ? uiSession.pendingInteractions
          : EMPTY_PENDING_STORE
      var archiveStore = workspaces !== null && workspaces !== undefined && workspaces.list !== null && workspaces.list !== undefined
        ? workspaces.list
        : EMPTY_ARCHIVE_STORE
      // 布局的 panelInfo（官方 usePanelInfo 背后的同一份 store）：全局面板开着时官方工作区
      // 列表不高亮任何会话，本区的选中态要跟着它，所以也订阅这一份。
      var panelInfoStore = layout !== null && layout !== undefined && layout.panelInfo !== null && layout.panelInfo !== undefined
        ? layout.panelInfo
        : EMPTY_PANEL_INFO_STORE
      var actions = {
        rename: function (id, title) { return renameSession(sessions, id, title) },
        fork: function (id) { return forkSession(currentUiWorkspace(), sessions, id) },
        archive: function (id, options) { return archiveSession(currentUiWorkspace(), workspaces, id, options) }
      }

      var root = doc.createElement('div')
      root.className = ROOT_CLASS
      root.setAttribute('data-dsh-plugin', 'dsh-active-sessions')
      root.setAttribute('data-dsh-active-sessions', '')

      // uiWorkspace 在 apply 时可能还没挂上，所以点开时再懒取一次；拿不到就用
      // apply 时解析到的那个（再没有就退回 sessions.open 的老路径）。
      function currentUiWorkspace() {
        try {
          var live = ctx.get('uiWorkspace')
          if (live !== null && live !== undefined) return live
        } catch (e) {
          // 取不到就退回下面缓存的那个
        }
        return uiWorkspace
      }

      /** 只把会话打开（「全部已读」逐个清未读时用，不折腾官方列表的滚动位置）。 */
      function openSessionQuiet(id) {
        return openSessionWith(currentUiWorkspace(), sessions, layout, id)
      }

      /**
       * 点一行：打开会话（官方工作区会话行那一句），再把官方工作区列表定位到这一行 ——
       * 所属工作区文件夹折叠着就先替用户展开，展开后滚动过去；官方那行的选中态由
       * openSession 写进同一份 store 的 current，两边自然一起高亮。
       */
      function openSession(id) {
        var opened = openSessionQuiet(id)
        if (opened) {
          try {
            revealSessionRow(doc, workspaceIdOfSession(workspaces, id), id, nextFrame)
          } catch (error) {
            console.warn('[dsh-active-sessions] 定位会话行失败', id, error)
          }
        }
        return opened
      }

      // ---- 「面板 / 活动中对话」选项卡条 ------------------------------------------------
      // 官方 nav.panelList 是 sidebar root 的 flex 子项、正好排在 regionArea（本区所在）
      // 前面，所以选项卡条也插成它的前一个兄弟：一行里左边两个标签切换、右边一个共用的
      // 折叠箭头。收起 / 切到「活动中对话」时只给官方 nav 打一个 data 属性 + 一条 CSS
      // 关显示，官方节点一个都不搬。
      var storedFold = readTabBarFold()
      var storedTab = readTabBarTab()
      var uiStore = createTabState({
        // 默认收起：整块只剩 36px 的选项卡条，高度让给下面的官方「工作区」列表。
        folded: storedFold === null ? true : storedFold,
        tab: storedTab === null ? TAB_SESSIONS : storedTab,
        sessionCount: 0,
        unread: 0,
        badgeTitle: '',
        markAllRead: null
      })
      var barRoot = doc.createElement('div')
      barRoot.className = TABBAR_ROOT_CLASS
      barRoot.setAttribute('data-dsh-plugin', 'dsh-active-sessions')
      // React 渲染 SVG 子元素（折叠箭头）时要拿容器的 ownerDocument 去 createElementNS；
      // 浏览器里 createElement 已经把它设好了，这行只在桩 DOM / 非常规环境下兜底。
      if (barRoot.ownerDocument === null || barRoot.ownerDocument === undefined) barRoot.ownerDocument = doc
      var barReactRoot = ReactDOMClient.createRoot(barRoot)
      var panelNav = null
      var panelNames = []
      var panelWide = false
      var panelSignature = null

      /**
       * 前一个元素兄弟。
       * **不能用 childNodes.indexOf**：真实 DOM 里 childNodes 是 NodeList，没有 indexOf
       * （Array 的方法它一个都没有），调了会抛 TypeError —— 而 apply 里的异常会跳过清理
       * 注册，留下一堆重复容器。所以这里一律按索引遍历。
       */
      function previousElement(node) {
        if (node === null || node === undefined || node.parentNode === null || node.parentNode === undefined) return null
        var siblings = node.parentNode.childNodes || []
        var found = null
        for (var i = 0; i < siblings.length; i++) {
          if (siblings[i] === node) break
          if (siblings[i] !== null && siblings[i] !== undefined && siblings[i].nodeType === 1) found = siblings[i]
        }
        return found
      }

      /** 官方面板行就是 nav 里的那些 <button aria-label="…">（官方给 Tooltip 留了包装层，递归找）。 */
      function collectPanelButtons(node, out) {
        var children = node.childNodes || []
        for (var i = 0; i < children.length; i++) {
          var child = children[i]
          if (child === null || child === undefined || child.nodeType !== 1) continue
          if (child.tagName === 'BUTTON') out.push(child)
          else collectPanelButtons(child, out)
        }
        return out
      }

      /**
       * 官方面板行的标题列表（「面板」标签的徽标数与 tooltip 都用它）。
       *
       * **不能把 nav 里所有 button 都算成面板**：官方每一行的结构是
       *
       *   div.panelEntry > [ button（面板行）, button（「取消固定 xxx」，可固定时才有） ]
       *
       * 行尾还有一个「更多」，它是 button[aria-haspopup="menu"]。全量收集会把
       * 「取消固定」和「更多」都数成面板 —— 4 个真面板会显示成 8（4 行 + 3 个
       * 取消固定 + 1 个更多；「插件」是 FIXED_PANEL_ID，官方不给它取消固定按钮）。
       *
       * 所以按 nav 的**直接子元素分组**（官方一行一个容器），每组只取第一个带
       * aria-label 的按钮，并跳过 aria-haspopup 的「更多」。桩 DOM / 将来官方把
       * button 直接铺成 nav 子节点时，按「子节点本身就是 button」兼容。
       */
      function panelLabels(nav) {
        var rows = nav !== null && nav !== undefined ? nav.childNodes || [] : []
        var out = []
        for (var i = 0; i < rows.length; i++) {
          var row = rows[i]
          if (row === null || row === undefined || row.nodeType !== 1) continue
          var buttons = row.tagName === 'BUTTON' ? [row] : collectPanelButtons(row, [])
          for (var j = 0; j < buttons.length; j++) {
            var button = buttons[j]
            if (button === null || button === undefined || typeof button.getAttribute !== 'function') continue
            // 「更多」是菜单入口，不是一个面板
            if (button.getAttribute('aria-haspopup') !== null) continue
            var label = button.getAttribute('aria-label')
            if (label === null || label === undefined || String(label).trim() === '') continue
            out.push(String(label).trim())
            // 一行只认主按钮，后面的「取消固定 xxx」不再计入
            break
          }
        }
        return out
      }

      /** 官方侧边栏只有这一个 <nav>（全局面板列表），照它认人就不依赖 CSS module 的 hash 类名。 */
      function isPanelList(el) {
        if (el === null || el === undefined || el.tagName !== 'NAV') return false
        return collectPanelButtons(el, []).length > 0
      }

      function findPanelList() {
        var anchor = doc.querySelector(SLOT_SELECTOR)
        if (anchor === null) return null
        var region = anchor.parentNode
        var previous = previousElement(region)
        if (isPanelList(previous)) return previous
        // 官方结构微调（nav 不在 regionArea 正前方）时的兜底：在外壳范围内找那个 nav。
        var scope = region !== null && region !== undefined ? region.parentNode : null
        if (scope === null || scope === undefined) return null
        var children = scope.childNodes || []
        for (var i = 0; i < children.length; i++) {
          if (isPanelList(children[i])) return children[i]
        }
        return null
      }

      /**
       * 选项卡条该挂在哪。
       *
       * DSH 0.2.2-rc.5 起，nav.panelList 与 regionArea 一起被挪进 .scrollArea，而
       * .scrollArea 是 CSS Grid（`grid-template-columns: 4px minmax(0,1fr) …`，
       * 行的位置由官方给每个子项写死的 grid-column/grid-row 决定：::before 行 1、
       * nav 行 2、::after 行 3、regionArea 行 4，且全部锁在第 2 列）。选项卡条若
       * 仍插在 nav 前面，就是这层 grid 里**唯一没有定位的子项**，自动放置会把它塞进
       * 第一行第一列 —— 那是 4px 宽、8px 高的装饰缝：宽度塌陷（文字溢出被裁）、
       * 36px 的高度继续外溢，压住下面的「活动中对话」列表第一行。
       *
       * 所以按 `data-sidebar-scrollport`（官方 0.2.2-rc.5 给 .scrollArea 打的滚动区
       * 标识，见 SidebarRoot.tsx）分两种结构：
       *   * 有：挂到 .scrollArea 的父节点（.scrollRegion）前面 —— 那是 sidebar root
       *     的 flex 子项，36px 正常占位，也不会随面板列表一起滚走；
       *   * 没有（rc.5 之前）：照旧插在 nav 前面，本来就同属一个 flex 列。
       *
       * @returns { host, before } —— 把 barRoot 插到 host 里、before 之前。
       */
      function tabBarAnchor(nav) {
        var parent = nav !== null && nav !== undefined ? nav.parentNode : null
        if (parent === null || parent === undefined) return null
        // 用 getAttribute 而不是 hasAttribute：两者在真实 DOM 里等价，但离线 DOM 桩
        // 往往只实现前者；属性值是空串（官方写的是 data-sidebar-scrollport=""），
        // 所以判 null 而不是判真值。
        var scrollport = typeof parent.getAttribute === 'function'
          ? parent.getAttribute('data-sidebar-scrollport')
          : null
        if (scrollport !== null && scrollport !== undefined) {
          var scrollRegion = parent.parentNode
          if (scrollRegion !== null && scrollRegion !== undefined
            && scrollRegion.parentNode !== null && scrollRegion.parentNode !== undefined) {
            return { host: scrollRegion.parentNode, before: scrollRegion }
          }
        }
        return { host: parent, before: nav }
      }

      /**
       * 把状态落到真实 DOM：官方 nav（「面板」标签的内容）与活动区容器（「活动中对话」标签
       * 的内容）各管各的显示。宽侧边栏 + 展开 + 停在「面板」标签时，官方那几行才显示；
       * 收成 56px 轨道时官方本来就只渲染图标（panelTitle 不渲染 → 文本为空），那边不动。
       */
      function syncPanelVisibility() {
        var state = uiStore.getSnapshot()
        // 轨道态（56px）连活动区一起藏起来：那点宽度塞不下会话行，官方这时也只显示图标。
        var hideSessions = !panelWide || state.folded === true || state.tab !== TAB_SESSIONS
        var wanted = ROOT_CLASS + (hideSessions ? ' is-hidden' : '')
        if (root.className !== wanted) root.className = wanted
        if (panelNav === null || panelNav.parentNode === null) return
        // 轨道态下官方那几行图标归官方自己管：这里一个属性都不碰，免得把它们藏没了。
        if (!panelWide) return
        if (state.folded !== true && state.tab === TAB_PANELS) panelNav.removeAttribute(PANELBAR_ATTR)
        else panelNav.setAttribute(PANELBAR_ATTR, 'collapsed')
      }

      function renderTabBar() {
        barReactRoot.render(React.createElement(TabBar, {
          store: uiStore,
          panelNames: panelNames,
          onSelectTab: selectTab,
          onToggleFold: toggleFold
        }))
      }

      /** 点标签：切内容，并顺手展开 —— 收起状态下点标签什么都不出现，会让人以为没生效。 */
      function selectTab(id) {
        var next = id === TAB_PANELS ? TAB_PANELS : TAB_SESSIONS
        uiStore.set({ tab: next, folded: false })
        writeTabBarTab(next)
        writeTabBarFold(false)
      }

      /** 点行尾那个共用的折叠箭头：只收起 / 展开，不动标签选择。 */
      function toggleFold() {
        var folded = uiStore.getSnapshot().folded !== true
        uiStore.set({ folded: folded })
        writeTabBarFold(folded)
      }

      /** 每次 DOM 有动静都重新认一次官方 nav（它可以被官方整棵换掉）；结构没变就不重渲染。 */
      function syncTabBar() {
        var nav = findPanelList()
        var text = nav === null || nav.textContent === null || nav.textContent === undefined ? '' : String(nav.textContent)
        var wide = nav !== null && text.trim() !== ''
        panelNav = nav
        panelNames = nav === null ? [] : panelLabels(nav)
        panelWide = wide
        var signature = nav === null || !wide
          ? (nav === null ? 'none' : 'rail')
          : 'wide|' + panelNames.join(',')
        if (nav === null || !wide) {
          // 轨道态 / 官方没有注册任何面板：摘掉选项卡条；nav 上的属性也还回去，官方照旧。
          if (barRoot.parentNode !== null) barRoot.parentNode.removeChild(barRoot)
          if (nav !== null) nav.removeAttribute(PANELBAR_ATTR)
          panelSignature = signature
          // 活动区也一起藏（轨道里塞不下），但官方那几行图标一个都不动。
          syncPanelVisibility()
          return
        }
        // 挂载点见 tabBarAnchor：rc.5 起官方把 nav 关进了 .scrollArea 的 grid，
        // 直接插在 nav 前面会落进 4px 宽的第一列并压住下面的列表。
        var anchor = tabBarAnchor(nav)
        if (anchor !== null && (barRoot.parentNode !== anchor.host || barRoot.nextSibling !== anchor.before)) {
          if (barRoot.parentNode !== null) barRoot.parentNode.removeChild(barRoot)
          anchor.host.insertBefore(barRoot, anchor.before)
        }
        syncPanelVisibility()
        if (signature === panelSignature) return
        panelSignature = signature
        renderTabBar()
      }

      // 折叠 / 标签一变就同步 DOM（两棵 React 树各自的订阅负责重渲染，这里只管官方 nav 与容器）。
      var unsubscribeTabs = uiStore.subscribe(function () { syncPanelVisibility() })

      var reactRoot = ReactDOMClient.createRoot(root)
      reactRoot.render(React.createElement(PanelHost, {
        store: sessions.list,
        pendingStore: pendingStore,
        archiveStore: archiveStore,
        actions: actions,
        open: openSession,
        openQuiet: openSessionQuiet,
        uiStore: uiStore,
        panelInfoStore: panelInfoStore
      }))

      // 使用 requestAnimationFrame 合并高频 DOM 变更，避免 AI 流式输出期间每帧反复查询布局
      var syncRaf = 0
      function scheduleSync() {
        if (syncRaf !== 0) return
        var run = function () {
          syncRaf = 0
          mountInto(root, doc)
          syncTabBar()
        }
        if (typeof window.requestAnimationFrame === 'function') {
          syncRaf = window.requestAnimationFrame(run)
        } else {
          syncRaf = window.setTimeout(run, 32)
        }
      }
      var observer = new MutationObserver(scheduleSync)
      observer.observe(doc.body, { childList: true, subtree: true })
      mountInto(root, doc)
      syncTabBar()

      function refresh() {
        if (doc.visibilityState === 'hidden') return
        try {
          var result = sessions.refresh()
          if (result !== null && result !== undefined && typeof result.catch === 'function') result.catch(function () {})
        } catch (e) {
          // 刷新失败保留上一份列表
        }
      }
      var timer = window.setInterval(refresh, REFRESH_MS)
      function onVisible() {
        if (doc.visibilityState === 'visible') refresh()
      }
      doc.addEventListener('visibilitychange', onVisible)

      ctx.effect(function () {
        return function () {
          observer.disconnect()
          if (syncRaf !== 0) {
            if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(syncRaf)
            else window.clearTimeout(syncRaf)
            syncRaf = 0
          }
          unsubscribeTabs()
          window.clearInterval(timer)
          doc.removeEventListener('visibilitychange', onVisible)
          try {
            reactRoot.unmount()
          } catch (e) {
            // 卸载竞态忽略
          }
          if (root.parentNode !== null) root.parentNode.removeChild(root)
          // 面板栏：摘掉自己的栏头，把官方 nav 上那个 data 属性还回去（不留痕）。
          if (barRoot.parentNode !== null) barRoot.parentNode.removeChild(barRoot)
          if (panelNav !== null && panelNav !== undefined) panelNav.removeAttribute(PANELBAR_ATTR)
          try {
            barReactRoot.unmount()
          } catch (e) {
            // 卸载竞态忽略
          }
          var style = doc.getElementById(STYLE_ID)
          if (style !== null && style.parentNode !== null) style.parentNode.removeChild(style)
        }
      }, 'dsh-active-sessions: sidebar section')
    }

    module.exports = {
      name: 'dsh-active-sessions-client',
      // uiSession / workspaces 必须声明在这里（而不是只靠 ctx.get 裸读）：cordis 只保证
      // inject 里的服务在 apply 前已就绪，其余服务可能还没 active，裸读会拿到 undefined
      // 并把「待处理 / 完成未读」这两个数据源永久锁成空 store（橙点、绿点永远不亮）。
      // 代价：官方这两个服务缺席时本区不再降级显示（DSH 0.1.7 的引擎必备服务，正常不会有）。
      // `uiSession.sessionStatus` 是 DSH 0.3.0 里单独声明的子服务：
      // 只注入 `uiSession` 而不同时注入它，读 `uiSession.sessionStatus` 会被 Cordis 的
      // 属性守卫拒绝（cannot get property "uiSession.sessionStatus" without inject）。
      inject: ['slots', 'sessions', 'layout', 'uiSession', 'uiSession.sessionStatus', 'workspaces'],
      apply: apply
    }

    return module.exports
