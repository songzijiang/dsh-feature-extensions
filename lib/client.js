// dsh-feature-extensions — 客户端 bundle（由 tools/build-client.mjs 生成，勿手改）
//
// 注册 id 必须等于包名（客户端模块系统按包名寻址）。真正的实现分两处：
//   * features/<id>/client.body.js —— 各功能原有客户端半边，机械切出的函数体；
//   * lib/shell.body.js           —— 合成外壳（子插件挂载 / 开关同步 / 「功能拓展」设置页）。

;(function () {
  if (typeof window === "undefined" || window === null) return
  if (!window.__ModuleLoader__ || typeof window.__ModuleLoader__.load !== "function") return

  const REV = "1.1.9"
  try {
    window.__DSFE_REV__ = REV
  } catch {
    /* 探针失败不影响功能 */
  }

  // 顶层兜底：客户端所有模块共用一条注册链路，本文件在顶层抛错会冒泡到 bundle 顶层、
  // 中断后续模块的注册。合并后这里装着六个功能，更要保证「最坏情况 = 本插件没有 UI」。
  try {
  window.__ModuleLoader__.load({
    id: 'dsh-feature-extensions',
    factory(require) {
      const CATALOG = [
        {
          "id": "active-sessions",
          "title": "运行中会话",
          "summary": "在侧边栏顶部聚合正在运行与未读会话，并将插件、自动化任务与连接器整合为轻量切换栏。",
          "host": false,
          "client": true,
          "tail": "开启即生效，无需额外配置。"
        },
        {
          "id": "ui-scale",
          "title": "界面缩放",
          "summary": "在输入框工具栏提供一键缩放按钮，可在 100% / 150% / 200% 间快速切换并记住偏好。",
          "host": false,
          "client": true,
          "tail": "点击输入框左侧的缩放按钮即可循环切换。"
        },
        {
          "id": "status-effects",
          "title": "状态动效",
          "summary": "任务完成烟花、工具调用流光、等待回复光环与异常涟漪，可选桌面小宠物；全屏透明不遮挡操作。",
          "host": true,
          "client": true,
          "tail": "可在设置页「状态动效」自定义各状态动效、强度与小宠物。"
        },
        {
          "id": "deepseek-usage",
          "title": "用量与花费",
          "summary": "在回复旁显示单轮与本会话预估花费，并在侧边栏提供多 API Key 用量趋势与账户余额面板。",
          "host": true,
          "client": true,
          "tail": "详细统计与平台令牌配置位于侧边栏「DeepSeek 用量」面板。"
        },
        {
          "id": "ai-approval",
          "title": "AI 审批",
          "summary": "权限提升请求先由模型自动审查风险并记录审计日志；判定拒绝时直接拒绝本次请求，由 Agent 换方案继续，不再弹人工审批。",
          "host": true,
          "client": false,
          "tail": "开启后自动启用「AI 审批」权限预设，可在对话中使用 /ai-approval 查看状态。"
        },
        {
          "id": "multi-workspace",
          "title": "多文件夹工作区",
          "summary": "允许单个会话关联多个项目目录作为授权工作根，方便跨仓库协作与读写。",
          "host": true,
          "client": true,
          "tail": "点击输入框左侧的文件夹图标管理当前会话的附加目录。"
        },
        {
          "id": "tool-gate",
          "title": "工具披露",
          "summary": "按规则控制扩展工具的注入时机（始终启用 / 命中关键词按需启用 / 始终隐藏），精简上下文占用。",
          "host": true,
          "client": true,
          "tail": "可在设置页「工具披露」配置分组规则与逐工具状态。"
        }
      ]

      // ---------------------------------------------------------------- active-sessions
      function createActiveSessions(require) {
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

            /** 官方分组行整行 onClick 就是展开/折叠；分组里的「其余 N 个」按钮同理。 */
            function clickWorkspaceRow(row) {
              if (typeof row.click === 'function') row.click()
            }

            function workspaceKeyOf(workspaceId) {
              return 'workspace:' + (workspaceId === null || workspaceId === undefined ? '' : workspaceId)
            }

            /**
             * 在官方工作区列表里把某个会话「露出来」：会话行已经在 DOM 里就什么都不做；
             * 找不到（说明所属工作区分组折叠着，或被分组里的「其余 N 个」收起来了）就把分组
             * 展开、必要时再点开限额，等一帧后复查。
             *
             * 只露出、不滚动：选中态由 openSession 写进官方 store 的 current，官方列表自己
             * 高亮对应行。这里**不能**调用 scrollIntoView / scrollTo —— 侧边栏保持用户当前的
             * 滚动位置，否则点一下运行中会话就被带到工作区列表深处，还得滚轮滑回来。
             *
             * 官方没给插件留 reveal API（`revealSessionId` 是 WorkspaceBrowser 的内部 state），
             * 所以这里走官方给每一行留下的 `data-row-key` 契约：
             *   data-row-key="session:<id>"    会话行
             *   data-row-key="workspace:<id>"  工作区分组行（带 aria-expanded，整行点击即展开/折叠）
             *   data-row-key="overflow:<id>"   分组里的「其余 N 个」按钮
             * 任何一步找不到都只是不动，不会抛错、更不会误折叠（只在 aria-expanded 不是 true 时点）。
             *
             * @param doc - document（每次重查锚点，官方导航换掉 region 也不影响）。
             * @param schedule - 等 React 提交完再执行的回调调度器（真实环境是 requestAnimationFrame）。
             * @returns 是否做了动作（用于测试与自查）。
             */
            function revealSessionRow(doc, workspaceId, sessionId, schedule) {
              if (sessionId === null || sessionId === undefined) return false
              var row = findWorkspaceRow(doc, 'session:' + sessionId)
              if (row !== null) return true
              var group = findWorkspaceRow(doc, workspaceKeyOf(workspaceId))
              if (group !== null && String(group.getAttribute('aria-expanded')) !== 'true') {
                clickWorkspaceRow(group)
                schedule(function () { revealAfterGroup(doc, workspaceId, sessionId) })
                return true
              }
              return revealAfterGroup(doc, workspaceId, sessionId)
            }

            /** 分组展开之后（或本来就展开）复查找一次；还找不到就放开分组里的「其余 N 个」。只点开，不滚动。 */
            function revealAfterGroup(doc, workspaceId, sessionId) {
              var row = findWorkspaceRow(doc, 'session:' + sessionId)
              if (row !== null) return true
              var overflow = findWorkspaceRow(doc, 'overflow:' + (workspaceId === null || workspaceId === undefined ? '' : workspaceId))
              if (overflow === null) return false
              clickWorkspaceRow(overflow)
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
               * 点一行：打开会话（官方工作区会话行那一句），并让下方工作区列表里对应的会话行
               * 露出来（所属工作区折叠着就展开、被「其余 N 个」收着就放开）并随选中态高亮。
               * 只联动选中和展开，不滚动侧边栏 —— 列表停在用户当前看到的位置，不跳过去。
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
              // 0.4 起关联服务键用 `:` 连接（属性访问写法仍是 uiSession.sessionStatus）。
              inject: ['slots', 'sessions', 'layout', 'uiSession', 'uiSession:sessionStatus', 'workspaces'],
              apply: apply
            }

            return module.exports
      }

      // ---------------------------------------------------------------- ui-scale
      function createUiScale(require) {
        // 界面缩放客户端模块（由 tools/build-client.mjs 打包进 lib/client.js）

              var module = { exports: {} }

              var React = require('react')

              var REV = '1.0.0'
              var SCALES = [1, 1.5, 2]
              var STORAGE_KEY = 'dsh-ui-scale:factor'
              var SLOT = 'conversation.input.left'
              var STYLE_ID = 'dsh-ui-scale-style'

              function isScale(value) {
                for (var i = 0; i < SCALES.length; i += 1) {
                  if (SCALES[i] === value) return true
                }
                return false
              }

              function nextScale(current) {
                var index = SCALES.indexOf(current)
                return SCALES[(index + 1) % SCALES.length]
              }

              function percent(scale) {
                return Math.round(scale * 100) + '%'
              }

              var factor = SCALES[0]
              var listeners = []

              function readStored() {
                try {
                  var raw = window.localStorage.getItem(STORAGE_KEY)
                  var value = Number(raw)
                  return isScale(value) ? value : SCALES[0]
                } catch (error) {
                  return SCALES[0]
                }
              }

              function writeStored(value) {
                try {
                  window.localStorage.setItem(STORAGE_KEY, String(value))
                } catch (error) {
                  /* ignore */
                }
              }

              function applyFactor(value) {
                var root = typeof document !== 'undefined' && document !== null ? document.documentElement : null
                if (root === null || root === undefined) return false
                var style = root.style
                if (style === null || style === undefined) return false
                try {
                  if (value === 1) {
                    if (typeof style.removeProperty === 'function') style.removeProperty('zoom')
                    style.zoom = ''
                  } else {
                    style.zoom = String(value)
                  }
                  return true
                } catch (error) {
                  return false
                }
              }

              function notify() {
                for (var i = 0; i < listeners.length; i += 1) {
                  try {
                    listeners[i](factor)
                  } catch (error) {
                    /* ignore */
                  }
                }
              }

              function setFactor(value, options) {
                factor = isScale(value) ? value : SCALES[0]
                applyFactor(factor)
                if (!(options && options.persist === false)) writeStored(factor)
                notify()
                return factor
              }

              var CSS = [
                '.dsus-anchor{display:inline-flex;align-items:center;flex:none}',
                '.dsus-btn{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 7px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1;font-variant-numeric:tabular-nums;cursor:pointer;white-space:nowrap;transition:background 150ms cubic-bezier(.2,0,0,1),color 150ms cubic-bezier(.2,0,0,1),border-color 150ms cubic-bezier(.2,0,0,1)}',
                '.dsus-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
                '.dsus-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:1px}',
                '.dsus-btn-on{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#4d6bfe) 36%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#4d6bfe) 10%,transparent);color:var(--dsw-alias-brand-primary,#4d6bfe);font-weight:600}',
                '.dsus-icon{display:block;flex:none;opacity:.9}'
              ].join('\n')

              function ensureStyle() {
                if (typeof document === 'undefined' || document === null) return false
                try {
                  if (typeof document.getElementById === 'function' && document.getElementById(STYLE_ID) !== null) return true
                  var element = document.createElement('style')
                  element.id = STYLE_ID
                  if (typeof element.setAttribute === 'function') element.setAttribute('data-dsh-ui-scale', '')
                  element.textContent = CSS
                  var parent = document.head || document.body
                  if (parent === null || parent === undefined || typeof parent.appendChild !== 'function') return false
                  parent.appendChild(element)
                  return true
                } catch (error) {
                  return false
                }
              }

              function removeStyle() {
                if (typeof document === 'undefined' || document === null) return
                try {
                  var el = typeof document.getElementById === 'function' ? document.getElementById(STYLE_ID) : null
                  if (el && el.parentNode && typeof el.parentNode.removeChild === 'function') {
                    el.parentNode.removeChild(el)
                  }
                } catch (error) {
                  /* ignore */
                }
              }

              function ScaleIcon() {
                return React.createElement(
                  'svg',
                  {
                    className: 'dsus-icon',
                    width: 13,
                    height: 13,
                    viewBox: '0 0 24 24',
                    fill: 'none',
                    stroke: 'currentColor',
                    strokeWidth: 1.85,
                    strokeLinecap: 'round',
                    strokeLinejoin: 'round',
                    'aria-hidden': true
                  },
                  React.createElement('circle', { cx: 11, cy: 11, r: 7 }),
                  React.createElement('path', { d: 'M20 20l-3.5-3.5' }),
                  React.createElement('path', { d: 'M11 8v6M8 11h6' })
                )
              }

              function ScaleButton() {
                var state = React.useState(function () {
                  return factor
                })
                var current = state[0]
                var setCurrent = state[1]

                React.useEffect(function () {
                  setCurrent(factor)
                  listeners.push(setCurrent)
                  return function () {
                    var at = listeners.indexOf(setCurrent)
                    if (at >= 0) listeners.splice(at, 1)
                  }
                }, [])

                var next = nextScale(current)
                var label = '界面缩放：当前 ' + percent(current) + '，点击切换至 ' + percent(next)
                return React.createElement('span', { className: 'dsus-anchor' },
                  React.createElement('button', {
                    type: 'button',
                    className: current === 1 ? 'dsus-btn' : 'dsus-btn dsus-btn-on',
                    title: label,
                    'aria-label': label,
                    'data-dsh-ui-scale-factor': String(current),
                    onClick: function () {
                      setFactor(nextScale(factor))
                    }
                  },
                  React.createElement(ScaleIcon, null),
                  React.createElement('span', null, percent(current))
                  )
                )
              }

              function apply(ctx) {
                ensureStyle()
                setFactor(readStored(), { persist: false })

                if (ctx !== null && ctx !== undefined && ctx.slots !== null && ctx.slots !== undefined) {
                  ctx.slots.inject(SLOT, function () {
                    return ctx.slots.register({ name: SLOT, id: 'dsh-ui-scale', order: 60, label: '界面缩放' }, ScaleButton)
                  })
                }

                if (ctx !== null && ctx !== undefined && typeof ctx.effect === 'function') {
                  ctx.effect(function () {
                    return function () {
                      setFactor(SCALES[0], { persist: false })
                      removeStyle()
                    }
                  })
                }
              }

              module.exports = {
                name: 'dsh-ui-scale-client',
                inject: ['slots'],
                apply: apply,
                internals: {
                  REV: REV,
                  SCALES: SCALES,
                  STORAGE_KEY: STORAGE_KEY,
                  SLOT: SLOT,
                  STYLE_ID: STYLE_ID,
                  isScale: isScale,
                  nextScale: nextScale,
                  percent: percent,
                  readStored: readStored,
                  writeStored: writeStored,
                  applyFactor: applyFactor,
                  setFactor: setFactor,
                  currentFactor: function () {
                    return factor
                  },
                  resetFactor: function () {
                    listeners = []
                    factor = SCALES[0]
                  },
                  ScaleButton: ScaleButton,
                  ensureStyle: ensureStyle
                }
              }

              return module.exports
      }

      // ---------------------------------------------------------------- status-effects
      function createStatusEffects(require) {
        // 由 tools/sync-upstream.mjs 从 dsh-status-effects/lib/client.js 机械切出。
        // 这是一个**函数体**：调用方负责包成 function createXxx(require) { ... }。
        // 改这里 = 改该功能的客户端实现；上游目录只作为对照，不参与构建。

            const React = require('react')
            const h = React.createElement

            const STATE_PATH = '/api/status-effects/state'
            const CONFIG_PATH = '/api/status-effects/config'
            // 动效层要尽量压在浮层之上；int32 上限是浏览器能接受的最大 z-index。
            const OVERLAY_Z = 2147483647
            const REV = '0.2.1'
            try {
              if (typeof window !== 'undefined' && window !== null) window.__DSSE_REV__ = REV
            } catch {
              /* 版本探针失败不影响功能 */
            }

            // ==================== 调色板 ====================

            /**
             * 动效粒子是装饰层，颜色不走 --dsw-* token（token 服务组件表面）。
             * 所以这里明写深浅两套：深色主题用亮色，浅色主题换成同色相压暗版，
             * 否则星尘、绽放这类近白粒子落在白底上直接看不见。
             */
            function isDarkTheme() {
              try {
                return typeof document !== 'undefined' && document.body !== null
                  ? document.body.hasAttribute('data-ds-dark-theme')
                  : true
              } catch {
                return true
              }
            }

            const PALETTES_DARK = {
              // 完成：暖金 + 青 + 紫，喜庆但不刺眼
              complete: ['#ffd166', '#ffb703', '#8ecae6', '#48cae4', '#c77dff', '#ff8fab', '#95d5b2'],
              tool: ['#4cc9f0', '#7bdff2', '#90e0ef', '#a9d6e5'],
              ask: ['#ffd166', '#ffb703', '#ffe8a3', '#ffc971'],
              error: ['#ef476f', '#ff6b6b', '#f4978e', '#ffb4a2'],
              // 彩纸：饱和度高、色相分散，落在深色 UI 上像节日碎纸
              confetti: ['#ff6b6b', '#ffd93d', '#6bcb77', '#4d96ff', '#c77dff', '#ff9f68', '#4cc9f0'],
              // 星尘：冷白偏蓝，柔和不抢眼
              stardust: ['#eaf6ff', '#cfe8ff', '#b6d8ff', '#ffffff'],
              // 绽放：粉紫暖调
              bloom: ['#ffafcc', '#ffd6e0', '#cdb4db', '#bde0fe', '#fff1e6'],
            }

            const PALETTES_LIGHT = {
              complete: ['#c98a00', '#b57400', '#2a8fb8', '#1f9bb5', '#7a4fd0', '#d9567a', '#2f8f5b'],
              tool: ['#1f8fc9', '#2a9ed8', '#4aa8d0', '#16759e'],
              ask: ['#d19a00', '#b07f00', '#dcb336', '#c99200'],
              error: ['#d13b5c', '#e05570', '#c93250', '#e07a86'],
              confetti: ['#d94f4f', '#c9a600', '#2f9e4f', '#2f6fd9', '#8f4fd9', '#e0762f', '#1f8fb8'],
              stardust: ['#6b8bb0', '#547aa0', '#7f9cc0', '#47657f'],
              bloom: ['#d96a98', '#c47aa0', '#9a6fc0', '#5f80d0', '#c98a5f'],
            }

            /** 按当前主题读色板，调用处不用关心深浅。 */
            const PALETTES = new Proxy(
              {},
              {
                get(_target, key) {
                  if (typeof key !== 'string') return undefined
                  const source = isDarkTheme() ? PALETTES_DARK : PALETTES_LIGHT
                  return source[key]
                },
              },
            )

            function pick(list) {
              return list[Math.floor(Math.random() * list.length)]
            }

            /** 强度系数：subtle 时粒子更少、更淡。 */
            const INTENSITY = {
              full: { count: 1, alpha: 1, size: 1 },
              subtle: { count: 0.5, alpha: 0.62, size: 0.8 },
            }

            // ==================== 效果名（与宿主 lib/host.js 的 EFFECT_NAMES 逐字一致） ====================

            /** 效果名 → 中文名；设置页的按钮顺序就是 EFFECT_NAMES 的顺序。 */
            const EFFECT_OPTIONS = [
              { value: 'fireworks', label: '烟花' },
              { value: 'meteor', label: '流星' },
              { value: 'ripple', label: '涟漪' },
              { value: 'halo', label: '光环' },
              { value: 'confetti', label: '彩纸' },
              { value: 'stardust', label: '星尘' },
              { value: 'bloom', label: '绽放' },
              { value: 'none', label: '无' },
            ]
            const EFFECT_NAMES = EFFECT_OPTIONS.map((option) => option.value)

            /** 五个可配置条目 → 出厂效果；`click` 是本地鼠标左键。 */
            const DEFAULT_EFFECTS = Object.freeze({
              complete: 'confetti',
              tool: 'none',
              ask: 'halo',
              error: 'stardust',
              click: 'ripple',
            })

            const STATE_ROWS = [
              { kind: 'complete', label: '轮次完成', hint: '一轮正常结束时' },
              { kind: 'tool', label: '调用工具', hint: '每次工具开始执行' },
              { kind: 'ask', label: '向你提问', hint: '模型提问、等你回答时' },
              { kind: 'error', label: '轮次失败', hint: '报错 / 超长 / 被拦下' },
              { kind: 'click', label: '鼠标点击', hint: '在 DSH 里左键点一下（以鼠标位置为中心）' },
            ]

            /** 归一化「状态 → 效果」表；非法值退回出厂效果。 */
            function normalizeEffects(raw) {
              const source = raw !== null && typeof raw === 'object' ? raw : {}
              const out = {}
              for (const kind of Object.keys(DEFAULT_EFFECTS)) {
                const value = source[kind]
                out[kind] = typeof value === 'string' && EFFECT_NAMES.includes(value) ? value : DEFAULT_EFFECTS[kind]
              }
              return out
            }

            /**
             * 连续点击的最小间隔。点击是最频繁的触发源（拖选、连点、双击都是一串 pointerdown），
             * 不节流的话粒子数会在几百毫秒内堆到失控。110ms ≈ 每秒最多 9 次。
             */
            const CLICK_GAP_MS = 110

            /**
             * 左键点击该播什么（纯逻辑，便于自测）。
             *
             * @param chosen 「状态 → 效果」表（来自宿主快照）
             * @param lastAt 上一次播放的时间戳；null 表示还没播过
             * @returns 效果名；`null` = 这次不播（选了「无」/ 值非法 / 距上次太近）
             */
            function clickPlayback(chosen, lastAt, now, gapMs = CLICK_GAP_MS) {
              const effect = chosen?.click
              if (typeof effect !== 'string' || !EFFECT_NAMES.includes(effect) || effect === 'none') return null
              if (lastAt !== null && lastAt !== undefined && now - lastAt < gapMs) return null
              return effect
            }

            // ==================== 状态轮询（一个定时器，全部订阅者共用） ====================

            const DEFAULT_CONFIG = {
              enabled: true,
              intensity: 'full',
              pollMs: 300,
              // 小宠物（子智能体）开关，默认开；由宿主配置与偏好文件决定
              pets: true,
              effects: { ...DEFAULT_EFFECTS },
            }

            const store = (function () {
              const listeners = new Set()
              let timer = null
              let inFlight = false
              let since = null // null = 还没对齐基线（首帧只记 revision，不重放历史动画）
              let snapshot = { ask: null, config: DEFAULT_CONFIG, events: [], subagents: [] }

              function notify() {
                for (const listener of [...listeners]) {
                  try {
                    listener(snapshot)
                  } catch {
                    /* 单个订阅者出错不影响其它 */
                  }
                }
              }

              async function refresh() {
                if (inFlight || listeners.size === 0) return
                try {
                  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
                } catch {
                  /* ignore */
                }
                inFlight = true
                try {
                  const url = since === null ? STATE_PATH : `${STATE_PATH}?since=${since}`
                  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
                  if (!response.ok || listeners.size === 0) return
                  const next = await response.json()
                  if (next === null || typeof next !== 'object' || next.ok !== true || listeners.size === 0) return

                  const revision = Number(next.revision ?? 0)
                  let events = []
                  if (since === null) {
                    since = Number.isFinite(revision) ? revision : 0
                  } else {
                    since = Number.isFinite(revision) ? revision : since
                    events = Array.isArray(next.events) ? next.events : []
                    // 页面被后台节流后可能有几十条积压 —— 只播最新的三条，别刷屏。
                    if (events.length > 3) events = events.slice(events.length - 3)
                  }

                  snapshot = {
                    ask: next.ask ?? null,
                    config: normalizeConfig(next.config),
                    events,
                    // 正在跑的子智能体 id 列表（宿主按 subagent/start|end 维护，另有两层兜底）：
                    // 一个 id = 一只小宠物
                    subagents: Array.isArray(next.subagents) ? next.subagents.map(String) : [],
                  }
                  notify()
                } catch {
                  /* 网络瞬断忽略，下个周期再试 */
                } finally {
                  inFlight = false
                }
              }

              function normalizeConfig(raw) {
                if (raw === null || typeof raw !== 'object') return DEFAULT_CONFIG
                const intensity = ['full', 'subtle', 'off'].includes(raw.intensity) ? raw.intensity : 'full'
                const pollMs = Number(raw.pollMs)
                return {
                  enabled: raw.enabled !== false,
                  intensity,
                  pollMs: Number.isFinite(pollMs) && pollMs >= 120 ? pollMs : 300,
                  pets: raw.pets !== false,
                  effects: normalizeEffects(raw.effects),
                }
              }

              return {
                subscribe(listener) {
                  listeners.add(listener)
                  try {
                    listener({ ...snapshot, events: [] })
                  } catch {
                    /* ignore */
                  }
                  if (timer === null) {
                    void refresh()
                    timer = setInterval(() => void refresh(), DEFAULT_CONFIG.pollMs)
                  }
                  return () => {
                    listeners.delete(listener)
                    if (listeners.size === 0) {
                      if (timer !== null) {
                        clearInterval(timer)
                        timer = null
                      }
                      since = null
                      snapshot = { ...snapshot, events: [] }
                    }
                  }
                },
                /** 轮询间隔随宿主配置变化：重建定时器（懒启动，没人订阅时不动）。 */
                retime(pollMs) {
                  if (timer === null) return
                  clearInterval(timer)
                  timer = setInterval(() => void refresh(), pollMs)
                },
              }
            })()

            // ==================== 动效引擎 ====================

            const MAX_DT = 48 // 一帧最多补 48ms，防止切回前台时粒子瞬移

            /**
             * 建一个全屏动效引擎。
             *
             * 绘制模型：每帧先用 `destination-out` 把上一帧擦掉一部分（留下拖尾），再用
             * `lighter` 叠加新粒子。烟花/彗星这类发光效果靠这一手就有尾迹，不必逐粒子存历史。
             *
             * @param canvas 真实 canvas（测试时可传带 getContext 的假对象）
             * @param env { width, height, dpr, reducedMotion } —— 纯数据，便于自测
             */
            function createEffectsEngine(canvas, env) {
              const state = {
                width: Math.max(1, env.width),
                height: Math.max(1, env.height),
                dpr: env.dpr > 0 ? env.dpr : 1,
                reducedMotion: env.reducedMotion === true,
              }
              const context = canvas.getContext('2d')
              let effects = []
              let persistentHalo = null
              let running = false
              let raf = 0
              let lastTime = 0
              let intensity = 'full'
              let disposed = false

              function scale() {
                return state.reducedMotion ? INTENSITY.subtle : INTENSITY[intensity] ?? INTENSITY.full
              }

              function dark() {
                return state.reducedMotion || intensity === 'subtle'
              }

              function resize(width, height, dpr) {
                state.width = Math.max(1, width)
                state.height = Math.max(1, height)
                state.dpr = dpr > 0 ? dpr : 1
                if (typeof canvas.width === 'number') {
                  canvas.width = Math.floor(state.width * state.dpr)
                  canvas.height = Math.floor(state.height * state.dpr)
                }
                if (context !== null && typeof context.setTransform === 'function') {
                  context.setTransform(state.dpr, 0, 0, state.dpr, 0, 0)
                }
              }

              /**
               * 把 `{ x, y }` 规整成画布内的一点；缺失或非数字返回 null（= 用效果自己的默认位置）。
               * 点击坐标来自 pointerdown 的 clientX/clientY，画布是 fixed inset:0，两者同为视口 CSS 像素。
               */
              function normalizeOrigin(origin) {
                if (origin === undefined || origin === null) return null
                const x = Number(origin.x)
                const y = Number(origin.y)
                if (!Number.isFinite(x) || !Number.isFinite(y)) return null
                return {
                  x: Math.min(Math.max(x, 0), state.width),
                  y: Math.min(Math.max(y, 0), state.height),
                }
              }

              // ---------- 效果：烟花 ----------

              function spawnFireworkBurst(delayMs, palette, factor, origin = null) {
                // origin 非空 = 鼠标点击触发：爆裂中心就是点击位置（带一点抖动，避免连点完全重叠）
                const originX =
                  origin === null
                    ? state.width * (0.18 + Math.random() * 0.64)
                    : origin.x + (Math.random() - 0.5) * 26
                const originY =
                  origin === null
                    ? state.height * (0.16 + Math.random() * 0.3)
                    : origin.y + (Math.random() - 0.5) * 26
                const color = pick(palette)
                const count = Math.round((64 + Math.random() * 46) * factor.count)
                const speedBase = 2.1 + Math.random() * 1.9
                const particles = []
                for (let index = 0; index < count; index += 1) {
                  const angle = (Math.PI * 2 * index) / count + Math.random() * 0.1
                  const speed = (speedBase + Math.random() * 3.1) * factor.size
                  particles.push({
                    x: originX,
                    y: originY,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed,
                    life: 1,
                    decay: 0.0072 + Math.random() * 0.0095,
                    color: Math.random() < 0.34 ? pick(palette) : color,
                    size: (1.1 + Math.random() * 1.7) * factor.size,
                    twinkle: Math.random() < 0.3,
                  })
                }
                // 二次爆裂：一两颗小火星在稍后拖出小尾巴
                const sparks = []
                const sparkCount = Math.round(10 * factor.count)
                for (let index = 0; index < sparkCount; index += 1) {
                  const angle = Math.random() * Math.PI * 2
                  const speed = 0.7 + Math.random() * 1.3
                  sparks.push({
                    x: originX,
                    y: originY,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed,
                    life: 1,
                    decay: 0.014,
                    color: pick(palette),
                    size: 1,
                    delay: 180 + Math.random() * 260,
                  })
                }
                return {
                  kind: 'fireworks',
                  age: -delayMs,
                  done: false,
                  update(dt) {
                    if (this.age < 0) {
                      this.age += dt
                      return
                    }
                    stepParticles(particles, dt, 0.055)
                    stepParticles(sparks, dt, 0.02, 1)
                    this.done = particles.length === 0 && sparks.length === 0
                  },
                  draw(g) {
                    if (this.age < 0) return
                    drawParticles(g, particles, factor.alpha, true)
                    drawParticles(g, sparks, factor.alpha, false)
                  },
                }
              }

              function playFireworks(count, origin = null) {
                const factor = scale()
                // 点击触发的只放一束：连点很频繁，多束堆在同一点又吵又费粒子。
                const bursts =
                  origin === null ? Math.max(1, Math.round(count * (factor.count < 1 ? 0.6 : 1))) : 1
                for (let index = 0; index < bursts; index += 1) {
                  effects.push(
                    spawnFireworkBurst(index * (150 + Math.random() * 260), PALETTES.complete, factor, origin),
                  )
                }
              }

              // ---------- 效果：工具光轨（彗星） ----------

              function playComet(origin = null) {
                const factor = scale()
                const fromLeft = Math.random() < 0.5
                let startX
                let endX
                let startY
                let endY
                if (origin === null) {
                  startX = fromLeft ? -60 : state.width + 60
                  endX = fromLeft ? state.width * 0.68 : state.width * 0.32
                  startY = state.height * (0.14 + Math.random() * 0.22)
                  endY = startY + state.height * (0.16 + Math.random() * 0.2)
                } else {
                  // 点击触发：光轨**穿过**点击位置（轨迹中点对准鼠标），方向随机。
                  const halfW = Math.max(140, state.width * 0.26)
                  const halfH = state.height * (0.05 + Math.random() * 0.05)
                  startX = origin.x + (fromLeft ? -halfW : halfW)
                  endX = origin.x + (fromLeft ? halfW : -halfW)
                  startY = origin.y - halfH
                  endY = origin.y + halfH
                }
                // 弧线抬升量：点击场景压小，免得轨迹明显偏离鼠标位置
                const arc = origin === null ? 0.1 : 0.035
                const duration = 560 + Math.random() * 260
                const trail = []
                const particles = []
                let elapsed = 0
                let emit = 0
                const color = pick(PALETTES.tool)
                return {
                  kind: 'meteor',
                  done: false,
                  update(dt) {
                    elapsed += dt
                    const t = Math.min(1, elapsed / duration)
                    const eased = 1 - (1 - t) * (1 - t) // ease-out
                    const x = startX + (endX - startX) * eased
                    const y = startY + (endY - startY) * eased - Math.sin(eased * Math.PI) * state.height * arc
                    trail.push({ x, y, life: 1 })
                    if (trail.length > 26) trail.shift()
                    for (const point of trail) point.life -= 0.02 * (dt / 16)
                    // 只在飞行途中撒火星：到终点后还继续发射的话，粒子永远清不完、效果不会结束。
                    if (t < 1) {
                      emit += dt
                      while (emit > 34) {
                        emit -= 34
                        const angle = Math.random() * Math.PI * 2
                        const speed = 0.4 + Math.random() * 1.1
                        particles.push({
                          x,
                          y,
                          vx: Math.cos(angle) * speed,
                          vy: Math.sin(angle) * speed,
                          life: 1,
                          decay: 0.022,
                          color,
                          size: 1,
                          twinkle: false,
                        })
                      }
                    }
                    stepParticles(particles, dt, 0.012)
                    this.done = t >= 1 && particles.length === 0
                  },
                  draw(g) {
                    // 尾巴：从旧到新逐段画线，越新越亮
                    for (let index = 1; index < trail.length; index += 1) {
                      const from = trail[index - 1]
                      const to = trail[index]
                      const weight = (index / trail.length) * Math.max(0, to.life)
                      if (weight <= 0) continue
                      g.globalAlpha = weight * 0.85 * factor.alpha
                      g.strokeStyle = color
                      g.lineWidth = 1 + weight * 2.6
                      g.beginPath()
                      g.moveTo(from.x, from.y)
                      g.lineTo(to.x, to.y)
                      g.stroke()
                    }
                    const head = trail[trail.length - 1]
                    if (head !== undefined) {
                      g.globalAlpha = 0.95 * factor.alpha
                      const glow = g.createRadialGradient(head.x, head.y, 0, head.x, head.y, 22)
                      glow.addColorStop(0, color)
                      glow.addColorStop(1, 'rgba(0,0,0,0)')
                      g.fillStyle = glow
                      g.beginPath()
                      g.arc(head.x, head.y, 22, 0, Math.PI * 2)
                      g.fill()
                    }
                    drawParticles(g, particles, factor.alpha, false)
                  },
                }
              }

              // ---------- 效果：失败涟漪 ----------

              function playRipple(origin = null) {
                const factor = scale()
                const centerX = origin === null ? state.width * (0.3 + Math.random() * 0.4) : origin.x
                const centerY = origin === null ? state.height * (0.3 + Math.random() * 0.3) : origin.y
                const rings = 3
                // 点击触发时半径收小：连点时不会一圈圈铺满整屏
                const maxRadius =
                  origin === null
                    ? Math.min(state.width, state.height) * (0.32 + Math.random() * 0.16)
                    : Math.min(state.width, state.height) * 0.16
                const duration = 900 + Math.random() * 300
                let elapsed = 0
                const shards = []
                const shardCount = Math.round(26 * factor.count)
                for (let index = 0; index < shardCount; index += 1) {
                  const angle = Math.random() * Math.PI * 2
                  const speed = 0.8 + Math.random() * 2.4
                  shards.push({
                    x: centerX,
                    y: centerY,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed,
                    life: 1,
                    decay: 0.016,
                    color: pick(PALETTES.error),
                    size: 1.2,
                    twinkle: false,
                  })
                }
                return {
                  kind: 'ripple',
                  done: false,
                  update(dt) {
                    elapsed += dt
                    stepParticles(shards, dt, 0.02)
                    this.done = elapsed >= duration && shards.length === 0
                  },
                  draw(g) {
                    if (elapsed < duration) {
                      for (let index = 0; index < rings; index += 1) {
                        const offset = index * 0.18
                        const t = elapsed / duration - offset
                        if (t <= 0 || t >= 1) continue
                        const radius = maxRadius * t
                        const alpha = (1 - t) * (1 - t) * 0.6 * factor.alpha
                        g.globalAlpha = alpha
                        g.strokeStyle = pick(PALETTES.error)
                        g.lineWidth = 2.4 * (1 - t) + 0.6
                        g.beginPath()
                        g.arc(centerX, centerY, radius, 0, Math.PI * 2)
                        g.stroke()
                      }
                    }
                    drawParticles(g, shards, factor.alpha, false)
                  },
                }
              }

              // ---------- 效果：提问光环（持续） ----------

              /**
               * 「模型在等你回答」的持续提示：作曲区上方一圈缓慢呼吸的暖色光环，
               * 边缘偶尔升起星点。它由宿主状态驱动开/关，而不是一次性闪烁。
               */
              function createHalo() {
                let elapsed = 0
                let stars = []
                let emit = 0
                let presence = 0 // 0→1 淡入淡出，避免出现/消失时跳变
                let active = false
                return {
                  setActive(value) {
                    active = value === true
                  },
                  get active() {
                    return active || presence > 0.01
                  },
                  update(dt) {
                    elapsed += dt
                    const target = active ? 1 : 0
                    presence += (target - presence) * Math.min(1, dt / 260)
                    if (presence < 0.01 && !active) presence = 0
                    emit += dt
                    if (active && emit > 320) {
                      emit = 0
                      pushStar(stars)
                    }
                    stars = stepStars(stars, dt)
                  },
                  draw(g) {
                    if (presence <= 0.01) return
                    haloPaint(g, { presence, elapsed, stars, factor: scale() })
                  },
                }
              }

              /**
               * 光环的几何与配色；持久光环与一次性光环共用同一份画法。
               *
               * **全程用径向渐变的环带，绝不描边。** 早先用 `stroke()` 画椭圆边，在深色背景上
               * 就是一条生硬的白圈（像"煎蛋"）：边缘发死、压不住呼吸感，跟周围柔光也接不上。
               * 现在靠渐变 stop 在环半径附近密集来造"环"，边缘自然消散。
               *
               * 不传 `center` = 「作曲区上方」的提问光环（压扁成地平线感）；点击特效传鼠标位置（正圆）。
               */
              function haloPaint(g, { presence, elapsed, stars, factor, center = null }) {
                const anchored = center !== null
                const centerX = anchored ? center.x : state.width / 2
                const centerY = anchored ? center.y : state.height - 104
                const squash = anchored ? 1 : 0.5
                const base = anchored ? 48 : 78
                const breathe = 0.5 + 0.5 * Math.sin(elapsed / 640)
                const radius = (base + breathe * base * 0.16) * (dark() ? 0.9 : 1)
                const strength = presence * factor.alpha * (dark() ? 0.62 : 1)
                if (strength <= 0.01) return

                // 亮度标定：每帧只擦 22%（destination-out），所以静止部分会累积到 ≈ 单帧值 / 0.22
                // （约 4.5 倍）。这里的 alpha 都是"单帧值"，别按最终观感去写，否则一片过曝白斑。

                // 关键：渐变的**起始半径**推到环上（r0 > 0），中心留空 —— 否则填成一颗发光的球，
                // 不是光环。中心也不要加"光核"：白核一大就成了眼球，环本身才是主体。

                // ① 主环带：半径附近 alpha 陡升陡降成"环脊"，外侧拖一点尾巴当柔光。
                //    刻意**不做**大范围外雾：低 alpha 暖色铺开在深色背景上就是一层发灰的脏雾。
                //    浅色主题下暖金在白底上对比不够，换成加深一档的琥珀并提高单帧 alpha。
                const band = g.createRadialGradient(
                  centerX,
                  centerY,
                  radius * 0.88,
                  centerX,
                  centerY,
                  radius * 1.22,
                )
                if (isDarkTheme()) {
                  band.addColorStop(0, 'rgba(255, 209, 102, 0)')
                  band.addColorStop(0.26, `rgba(255, 246, 214, ${0.2 * strength})`)
                  band.addColorStop(0.44, `rgba(255, 226, 158, ${0.115 * strength})`)
                  band.addColorStop(0.66, `rgba(255, 190, 70, ${0.035 * strength})`)
                  band.addColorStop(1, 'rgba(255, 176, 60, 0)')
                } else {
                  band.addColorStop(0, 'rgba(214, 150, 0, 0)')
                  band.addColorStop(0.26, `rgba(230, 170, 30, ${0.3 * strength})`)
                  band.addColorStop(0.44, `rgba(220, 160, 20, ${0.19 * strength})`)
                  band.addColorStop(0.66, `rgba(200, 140, 10, ${0.07 * strength})`)
                  band.addColorStop(1, 'rgba(190, 130, 0, 0)')
                }
                g.globalAlpha = 1
                g.fillStyle = band
                g.beginPath()
                g.ellipse(centerX, centerY, radius * 1.22, radius * 1.22 * squash, 0, 0, Math.PI * 2)
                g.fill()

                // ③ 环绕光点：沿环缓慢公转 + 闪烁 —— 光环"活着"的关键（会移动，不参与上面的累积）
                const orbiters = anchored ? 7 : 6
                for (let index = 0; index < orbiters; index += 1) {
                  const phase = elapsed / 1100 + (index * Math.PI * 2) / orbiters
                  const orbit = radius * (1.0 + 0.05 * Math.sin(elapsed / 700 + index))
                  const x = centerX + Math.cos(phase) * orbit
                  const y = centerY + Math.sin(phase) * orbit * squash
                  const twinkle = 0.5 + 0.5 * Math.sin(elapsed / 260 + index * 1.9)
                  g.globalAlpha = strength * (0.3 + 0.65 * twinkle)
                  g.fillStyle = isDarkTheme() ? '#fff6d8' : '#c98a00'
                  g.beginPath()
                  g.arc(x, y, 1.3 + twinkle * 1.2, 0, Math.PI * 2)
                  g.fill()
                  g.globalAlpha = strength * 0.055 * twinkle
                  g.beginPath()
                  g.arc(x, y, 5 + 2.5 * twinkle, 0, Math.PI * 2)
                  g.fill()
                }
                g.globalAlpha = 1

                // ⑤ 上升星点（提问场景的"灵气"）
                drawParticles(g, stars, factor.alpha, true)
              }

              /** 升起一颗星点（两个光环共用）。传 center 时从该点附近升起（点击特效）。 */
              function pushStar(stars, center = null) {
                const anchored = center !== null
                stars.push({
                  x: anchored
                    ? center.x + (Math.random() - 0.5) * 140
                    : state.width * (0.5 + (Math.random() - 0.5) * 0.2),
                  y: anchored ? center.y : state.height - 60,
                  vx: (Math.random() - 0.5) * 0.32,
                  vy: -0.5 - Math.random() * 0.6,
                  life: 1,
                  decay: 0.008,
                  color: pick(PALETTES.ask),
                  size: 1 + Math.random() * 1.2,
                  twinkle: true,
                })
              }

              /** 推进星点（两个光环共用）。 */
              function stepStars(stars, dt) {
                for (const star of stars) {
                  star.x += star.vx * (dt / 16)
                  star.y += star.vy * (dt / 16)
                  star.vy *= 0.995
                  star.life -= star.decay * (dt / 16)
                }
                return stars.filter((star) => star.life > 0)
              }

              /**
               * 一次性光环（约 2 秒）：给「提问」选光环时的一次性播法，也给设置页预览按钮用。
               * 形状与持久光环完全一致，靠 presence 曲线自己淡入淡出。
               */
              function playHaloOnce(origin = null) {
                const factor = scale()
                const duration = 2000
                let stars = []
                let elapsed = 0
                let emit = 0
                return {
                  kind: 'halo',
                  done: false,
                  update(dt) {
                    elapsed += dt
                    emit += dt
                    if (elapsed < duration * 0.7 && emit > 260) {
                      emit = 0
                      pushStar(stars, origin)
                    }
                    stars = stepStars(stars, dt)
                    this.done = elapsed >= duration && stars.length === 0
                  },
                  draw(g) {
                    const t = elapsed / duration
                    const presence = t < 0.22 ? t / 0.22 : t < 0.55 ? 1 : Math.max(0, 1 - (t - 0.55) / 0.45)
                    if (presence <= 0.01) return
                    haloPaint(g, { presence, elapsed, stars, factor, center: origin })
                  },
                }
              }

              // ---------- 效果：彩纸（庆祝） ----------

              /**
               * 彩色纸屑从落点向四周喷出，带自转与重力，最后飘落淡出。
               *
               * 每片纸屑画成**一小段带线宽的短线**而不是旋转矩形：省掉 canvas 变换，
               * 角度存在粒子自身即可（自测与离线回放也能完整复现它）。
               */
              function playConfetti(origin = null) {
                const factor = scale()
                const centerX = origin === null ? state.width * (0.3 + Math.random() * 0.4) : origin.x
                const centerY = origin === null ? state.height * (0.34 + Math.random() * 0.22) : origin.y
                const count = Math.round((54 + Math.random() * 26) * factor.count)
                const speed = Math.min(state.width, state.height) * 0.012 * factor.size
                const pieces = []
                for (let index = 0; index < count; index += 1) {
                  const angle = Math.random() * Math.PI * 2
                  const velocity = speed * (0.5 + Math.random() * 1.5)
                  pieces.push({
                    x: centerX,
                    y: centerY,
                    vx: Math.cos(angle) * velocity * (0.7 + Math.random() * 0.9),
                    vy: Math.sin(angle) * velocity - speed * 0.5,
                    angle: Math.random() * Math.PI,
                    spin: (Math.random() - 0.5) * 0.36,
                    len: 4.5 + Math.random() * 4.5,
                    wide: 1.8 + Math.random() * 1.4,
                    life: 1,
                    decay: 0.0055 + Math.random() * 0.005,
                    color: pick(PALETTES.confetti),
                  })
                }
                const duration = 1500 + Math.random() * 500
                let elapsed = 0
                return {
                  kind: 'confetti',
                  done: false,
                  update(dt) {
                    const steps = dt / 16
                    elapsed += dt
                    for (const piece of pieces) {
                      piece.life -= piece.decay * steps
                      piece.x += piece.vx * steps
                      piece.y += piece.vy * steps
                      piece.vy += 0.085 * steps // 重力
                      piece.vx *= 0.988
                      piece.vy *= 0.995
                      piece.angle += piece.spin * steps
                    }
                    for (let index = pieces.length - 1; index >= 0; index -= 1) {
                      if (pieces[index].life <= 0) pieces.splice(index, 1)
                    }
                    this.done = elapsed >= duration && pieces.length === 0
                  },
                  draw(g) {
                    for (const piece of pieces) {
                      const alpha = Math.max(0, Math.min(1, piece.life)) * factor.alpha
                      if (alpha <= 0.01) continue
                      const halfX = Math.cos(piece.angle) * piece.len * 0.5
                      const halfY = Math.sin(piece.angle) * piece.len * 0.5
                      g.globalAlpha = alpha
                      g.strokeStyle = piece.color
                      g.lineWidth = piece.wide
                      g.beginPath()
                      g.moveTo(piece.x - halfX, piece.y - halfY)
                      g.lineTo(piece.x + halfX, piece.y + halfY)
                      g.stroke()
                    }
                    g.globalAlpha = 1
                  },
                }
              }

              // ---------- 效果：星尘 ----------

              /** 细小光点从落点向外飘散并闪烁，像一层会呼吸的星屑（比烟花安静得多）。 */
              function playStardust(origin = null) {
                const factor = scale()
                const centerX = origin === null ? state.width * (0.5 + (Math.random() - 0.5) * 0.3) : origin.x
                const centerY =
                  origin === null ? state.height * (0.42 + (Math.random() - 0.5) * 0.2) : origin.y
                const count = Math.round((66 + Math.random() * 30) * factor.count)
                const spread = Math.min(state.width, state.height) * 0.2
                const stars = []
                for (let index = 0; index < count; index += 1) {
                  const angle = Math.random() * Math.PI * 2
                  const radius = spread * Math.pow(Math.random(), 0.6)
                  stars.push({
                    x: centerX + Math.cos(angle) * radius,
                    y: centerY + Math.sin(angle) * radius,
                    vx: Math.cos(angle) * (0.18 + Math.random() * 0.5),
                    vy: Math.sin(angle) * (0.18 + Math.random() * 0.5) - 0.16 - Math.random() * 0.26,
                    life: 1,
                    decay: 0.006 + Math.random() * 0.009,
                    size: (1 + Math.random() * 1.8) * factor.size,
                    phase: Math.random() * Math.PI * 2,
                    color: pick(PALETTES.stardust),
                  })
                }
                const duration = 1700 + Math.random() * 500
                let elapsed = 0
                return {
                  kind: 'stardust',
                  done: false,
                  update(dt) {
                    const steps = dt / 16
                    elapsed += dt
                    for (const star of stars) {
                      star.life -= star.decay * steps
                      star.x += star.vx * steps
                      star.y += star.vy * steps
                      star.vx *= 0.996
                      star.vy *= 0.996
                    }
                    for (let index = stars.length - 1; index >= 0; index -= 1) {
                      if (stars[index].life <= 0) stars.splice(index, 1)
                    }
                    this.done = elapsed >= duration && stars.length === 0
                  },
                  draw(g) {
                    for (const star of stars) {
                      const twinkle = 0.45 + 0.55 * Math.sin(elapsed / 180 + star.phase)
                      const alpha = Math.min(1, Math.max(0, star.life) * twinkle * 1.35) * factor.alpha
                      if (alpha <= 0.02) continue
                      g.globalAlpha = alpha * 0.26
                      g.fillStyle = star.color
                      g.beginPath()
                      g.arc(star.x, star.y, star.size * 2.4, 0, Math.PI * 2)
                      g.fill()
                      g.globalAlpha = alpha
                      g.beginPath()
                      g.arc(star.x, star.y, star.size * 0.8, 0, Math.PI * 2)
                      g.fill()
                      // 十字星芒：这一点点尖角是"星"和"泡泡"的分界线
                      const flare = star.size * (1.8 + twinkle)
                      g.globalAlpha = alpha * 0.45
                      g.strokeStyle = star.color
                      g.lineWidth = 0.9
                      g.beginPath()
                      g.moveTo(star.x - flare, star.y)
                      g.lineTo(star.x + flare, star.y)
                      g.moveTo(star.x, star.y - flare)
                      g.lineTo(star.x, star.y + flare)
                      g.stroke()
                    }
                    g.globalAlpha = 1
                  },
                }
              }

              // ---------- 效果：绽放 ----------

              /**
               * 八道花瓣状光芒从落点向外长开、整体缓旋，中心一点暖核。
               *
               * 每片"花瓣"是沿方向排布的一串渐小渐淡光斑（不是旋转椭圆），
               * 这样不需要 canvas 变换，几何全靠极坐标算。
               */
              function playBloom(origin = null) {
                const factor = scale()
                const centerX = origin === null ? state.width * (0.5 + (Math.random() - 0.5) * 0.2) : origin.x
                const centerY =
                  origin === null ? state.height * (0.46 + (Math.random() - 0.5) * 0.16) : origin.y
                const petals = 8
                const reach = Math.min(state.width, state.height) * (origin === null ? 0.3 : 0.26)
                const blobs = []
                for (let petal = 0; petal < petals; petal += 1) {
                  const tint = pick(PALETTES.bloom)
                  for (let step = 1; step <= 5; step += 1) {
                    blobs.push({
                      petal,
                      step,
                      tint,
                      offset: Math.random() * 0.5,
                      size: (1.2 + (5 - step) * 1.1) * factor.size,
                    })
                  }
                }
                const duration = 1500 + Math.random() * 400
                let elapsed = 0
                return {
                  kind: 'bloom',
                  done: false,
                  update(dt) {
                    elapsed += dt
                    this.done = elapsed >= duration
                  },
                  draw(g) {
                    const t = Math.min(1, elapsed / duration)
                    // 0→0.45 长开，之后缓缓收
                    const grow = t < 0.45 ? t / 0.45 : Math.max(0, 1 - (t - 0.45) / 0.55)
                    if (grow <= 0.02) return
                    // 转得够快才不会"钉"在像素上被 lighter 累积到过曝（静止光斑会累到约 4.5 倍）
                    const spin = elapsed / 900
                    const base = grow * factor.alpha

                    g.globalAlpha = base * 0.12
                    g.fillStyle = isDarkTheme() ? '#fff4e6' : '#c96f3a'
                    g.beginPath()
                    g.arc(centerX, centerY, reach * 0.14 * (0.6 + grow * 0.6), 0, Math.PI * 2)
                    g.fill()
                    g.globalAlpha = base * 0.05
                    g.beginPath()
                    g.arc(centerX, centerY, reach * 0.26, 0, Math.PI * 2)
                    g.fill()

                    for (const blob of blobs) {
                      const angle = (blob.petal * Math.PI * 2) / petals + spin + blob.offset * 0.2
                      const distance = reach * grow * (0.15 + blob.step * 0.34)
                      const x = centerX + Math.cos(angle) * distance
                      const y = centerY + Math.sin(angle) * distance
                      const fade = Math.max(0, 1 - (blob.step - 1) / 5)
                      const alpha = base * (0.12 + fade * 0.3)
                      if (alpha <= 0.02) continue
                      g.globalAlpha = alpha * 0.18
                      g.fillStyle = blob.tint
                      g.beginPath()
                      g.arc(x, y, blob.size * 2.4 * grow, 0, Math.PI * 2)
                      g.fill()
                      g.globalAlpha = alpha
                      g.beginPath()
                      g.arc(x, y, blob.size * grow, 0, Math.PI * 2)
                      g.fill()
                    }
                    g.globalAlpha = 1
                  },
                }
              }

              // ---------- 粒子工具 ----------

              function stepParticles(list, dt, gravity, delayField) {
                const steps = dt / 16
                for (let index = list.length - 1; index >= 0; index -= 1) {
                  const particle = list[index]
                  if (delayField !== undefined && particle.delay > 0) {
                    particle.delay -= dt
                    continue
                  }
                  particle.life -= particle.decay * steps
                  if (particle.life <= 0) {
                    list.splice(index, 1)
                    continue
                  }
                  particle.x += particle.vx * steps
                  particle.y += particle.vy * steps
                  particle.vy += gravity * steps
                  particle.vx *= 0.988
                  particle.vy *= 0.988
                }
              }

              function drawParticles(g, list, alphaFactor, glow) {
                for (const particle of list) {
                  if (particle.delay !== undefined && particle.delay > 0) continue
                  let alpha = Math.max(0, particle.life) * alphaFactor
                  if (particle.twinkle === true) alpha *= 0.55 + 0.45 * Math.random()
                  if (alpha <= 0.01) continue
                  g.globalAlpha = alpha
                  g.fillStyle = particle.color
                  if (glow) {
                    g.beginPath()
                    g.arc(particle.x, particle.y, particle.size * 1.9, 0, Math.PI * 2)
                    g.globalAlpha = alpha * 0.22
                    g.fill()
                    g.globalAlpha = alpha
                  }
                  g.beginPath()
                  g.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2)
                  g.fill()
                }
              }

              // ---------- 循环 ----------

              /**
               * 同一效果的并发上限。
               *
               * 为什么需要：工具调用非常密集（一轮几十次），若每次都叠一个新的同款效果，
               * 屏幕上就会一直有一堆半亮的残影 —— 实测把「调用工具」设成光环时就是这样，
               * 看起来像"旧的一直不消失"。`keep` 是允许并存的最大数量，0 表示新的直接替换旧的。
               */
              function dropKind(kind, keep = 0) {
                const same = effects.filter((item) => item.kind === kind)
                const excess = same.length - Math.max(0, keep)
                for (let index = 0; index < excess; index += 1) {
                  const at = effects.indexOf(same[index])
                  if (at >= 0) effects.splice(at, 1)
                }
              }

              // 非浏览器环境（自测）没有 rAF：退化成手动 tick，不启动循环。
              const rafFn = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null
              const cafFn = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null

              // 检测当前主题是否为深色，浅色主题下改用 source-over 避免粒子在白底上隐身
              function isDarkSurface() {
                try {
                  if (typeof document === 'undefined' || !document.documentElement) return true
                  const root = document.documentElement
                  if (root.getAttribute('data-theme') === 'light' || root.getAttribute('data-ds-dark-theme') === 'false') return false
                  if (root.getAttribute('data-theme') === 'dark' || root.getAttribute('data-ds-dark-theme') === 'true') return true
                  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
                    const bg = window.getComputedStyle(document.body || root).backgroundColor || ''
                    const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
                    if (m) {
                      const lum = (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255
                      return lum < 0.55
                    }
                  }
                } catch {
                  /* ignore */
                }
                return true
              }

              function frame(now) {
                if (disposed) return
                const dt = lastTime === 0 ? 16 : Math.min(MAX_DT, Math.max(1, now - lastTime))
                lastTime = now

                // 拖尾：把上一帧按比例擦掉（减少动态效果时立即全清，避免残影）
                if (context !== null) {
                  if (state.reducedMotion) {
                    context.clearRect(0, 0, state.width, state.height)
                  } else {
                    context.globalCompositeOperation = 'destination-out'
                    context.globalAlpha = 1
                    context.fillStyle = 'rgba(0,0,0,0.22)'
                    context.fillRect(0, 0, state.width, state.height)
                  }
                  context.globalCompositeOperation = isDarkSurface() ? 'lighter' : 'source-over'
                }

                for (const effect of effects) effect.update(dt)
                if (persistentHalo !== null) persistentHalo.update(dt)

                if (context !== null) {
                  for (const effect of effects) effect.draw(context)
                  if (persistentHalo !== null) persistentHalo.draw(context)
                  context.globalAlpha = 1
                  context.globalCompositeOperation = 'source-over'
                }

                effects = effects.filter((effect) => effect.done !== true)

                if (rafFn !== null && (effects.length > 0 || (persistentHalo !== null && persistentHalo.active))) {
                  raf = rafFn(frame)
                } else {
                  running = false
                  lastTime = 0
                  if (context !== null && rafFn !== null) context.clearRect(0, 0, state.width, state.height)
                }
              }

              function wake() {
                if (disposed || running || rafFn === null) return
                running = true
                lastTime = 0
                raf = rafFn(frame)
              }

              resize(state.width, state.height, state.dpr)

              return {
                resize,
                setIntensity(value) {
                  intensity = ['full', 'subtle', 'off'].includes(value) ? value : 'full'
                },
                /**
                 * 播一次动效。参数是**效果名**（fireworks / meteor / ripple / halo / confetti /
                 * stardust / bloom），不是状态名 —— 状态到效果的映射由设置页决定，见 DEFAULT_EFFECTS。
                 *
                 * `origin` 可选：`{ x, y }`（视口 CSS 像素）。鼠标点击用它把动效中心定在点击位置；
                 * 不传就按各效果自己的默认位置播。
                 */
                play(effect, origin) {
                  if (disposed || intensity === 'off') return
                  if (effect === 'none' || effect === undefined) return
                  const at = normalizeOrigin(origin)
                  if (effect === 'fireworks') {
                    dropKind('fireworks')
                    playFireworks(2 + Math.floor(Math.random() * 3), at)
                  } else if (effect === 'meteor') {
                    dropKind('meteor', 3) // 工具调用密集，允许几道并存，但别无限叠
                    effects.push(playComet(at))
                  } else if (effect === 'ripple') {
                    dropKind('ripple')
                    effects.push(playRipple(at))
                  } else if (effect === 'halo') {
                    dropKind('halo')
                    effects.push(playHaloOnce(at))
                  } else if (effect === 'confetti') {
                    dropKind('confetti')
                    effects.push(playConfetti(at))
                  } else if (effect === 'stardust') {
                    dropKind('stardust')
                    effects.push(playStardust(at))
                  } else if (effect === 'bloom') {
                    dropKind('bloom')
                    effects.push(playBloom(at))
                  }
                  wake()
                },
                setAsk(active) {
                  if (disposed) return
                  if (persistentHalo === null) persistentHalo = createHalo()
                  persistentHalo.setActive(active && intensity !== 'off')
                  wake()
                },
                /**
                 * 立刻清空正在播的一切。
                 *
                 * 设置页改完设置时调用 —— 否则"已经播出去"的旧效果会继续跑完（还有 1~2 秒），
                 * 新设置的效果又叠上来，看上去就是"改成别的了、原来那个还亮着"。
                 */
                clear() {
                  if (disposed) return
                  effects = []
                  if (persistentHalo !== null) persistentHalo.setActive(false)
                  if (context !== null && rafFn !== null) context.clearRect(0, 0, state.width, state.height)
                },
                /** 自测用：当前活动效果数（含持续光环）。 */
                debug() {
                  return { effects: effects.length, halo: persistentHalo !== null && persistentHalo.active, running }
                },
                /** 自测用：手动推进一帧。 */
                tick(dt) {
                  frame((lastTime === 0 ? 0 : lastTime) + dt)
                },
                dispose() {
                  disposed = true
                  running = false
                  if (raf !== 0 && cafFn !== null) cafFn(raf)
                  effects = []
                  persistentHalo = null
                },
              }
            }

            // ==================== 组件 ====================

            function prefersReducedMotion() {
              try {
                return (
                  typeof window !== 'undefined' &&
                  typeof window.matchMedia === 'function' &&
                  window.matchMedia('(prefers-reduced-motion: reduce)').matches
                )
              } catch {
                return false
              }
            }

            // ==================== 宠物层（跟着子智能体出现的小宠物） ====================

            /** 宠物配色：柔和、互不撞色，最多按序循环使用。 */
            const PET_COLORS = ['#e8a87c', '#a8d5ba', '#9ec5fe', '#f6c6ea', '#ffd6a5', '#c9b6f0']
            const PET_SPEED = 34 // px/s —— 爬得慢才像宠物
            const PET_ENTER_MS = 420
            const PET_LEAVE_MS = 460

            function easeOutCubic(t) {
              return 1 - (1 - t) * (1 - t) * (1 - t)
            }

            /** 把 #rrggbb 调亮/调暗（amount 为 -1..1 的比例）。 */
            function shadeColor(hex, amount) {
              const raw = String(hex).replace('#', '')
              const num = Number.parseInt(raw.length === 3 ? raw.replace(/(.)/g, '$1$1') : raw, 16)
              if (!Number.isFinite(num)) return hex
              const shift = Math.round(255 * amount)
              const clamp = (value) => Math.max(0, Math.min(255, value))
              const r = clamp(((num >> 16) & 255) + shift)
              const g = clamp(((num >> 8) & 255) + shift)
              const b = clamp((num & 255) + shift)
              return `rgb(${r}, ${g}, ${b})`
            }

            /**
             * 宠物层：一块独立的全屏 canvas，专画「有子智能体在跑」时爬来爬去的小宠物。
             *
             * 为什么单独一层：粒子层每帧 `destination-out` 擦 22% 再用 `lighter` 叠加，
             * 宠物是实心小动物，混进去会拖出残影、还会被越擦越淡。两层各画各的互不干扰。
             *
             * 数量由宿主快照的 `subagents` 决定；这一层只负责「多了就爬进来、少了就淡出送走」。
             *
             * @param canvas 真实 canvas（测试时可传带 getContext 的假对象）
             * @param env { width, height, dpr, reducedMotion }
             */
            function createPetLayer(canvas, env) {
              const state = {
                width: Math.max(1, env.width),
                height: Math.max(1, env.height),
                dpr: env.dpr > 0 ? env.dpr : 1,
                reduced: env.reducedMotion === true,
              }
              const context = canvas.getContext('2d')
              const rafFn = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null
              const cafFn = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null
              const pets = new Map()
              let clock = 0
              let lastTime = 0
              let raf = 0
              let running = false
              let disposed = false

              function petSize() {
                return Math.max(16, Math.min(30, state.width * 0.019))
              }

              function resize(width, height, dpr) {
                state.width = Math.max(1, width)
                state.height = Math.max(1, height)
                state.dpr = dpr > 0 ? dpr : 1
                if (typeof canvas.width === 'number') {
                  canvas.width = Math.floor(state.width * state.dpr)
                  canvas.height = Math.floor(state.height * state.dpr)
                }
                if (context !== null && typeof context.setTransform === 'function') {
                  context.setTransform(state.dpr, 0, 0, state.dpr, 0, 0)
                }
              }

              /** 在窗口下半部分挑一个新去处：既不挡正文，又像在桌面上闲逛。 */
              function pickTarget(pet) {
                const margin = petSize() * 1.1
                pet.targetX = margin + Math.random() * Math.max(1, state.width - margin * 2)
                pet.targetY = state.height * 0.52 + Math.random() * Math.max(1, state.height * 0.4)
              }

              function makePet(id, index) {
                const size = petSize()
                const pet = {
                  id,
                  x: state.width * (0.12 + Math.random() * 0.76),
                  y: state.height + size * 1.6, // 从画面下沿之外爬进来，衔接不突兀
                  targetX: 0,
                  targetY: 0,
                  heading: Math.random() < 0.5 ? -1 : 1,
                  phase: Math.random() * 12,
                  color: PET_COLORS[index % PET_COLORS.length],
                  restUntil: clock + 120,
                  appearAt: clock,
                  leavingAt: null,
                }
                pickTarget(pet)
                return pet
              }

              function step(dt) {
                for (const pet of [...pets.values()]) {
                  if (pet.leavingAt !== null) {
                    // 淡出动画走完才真正移出集合（期间还留在场上，衔接才不突兀）
                    if (clock - pet.leavingAt >= PET_LEAVE_MS) pets.delete(pet.id)
                    continue
                  }
                  if (clock < pet.restUntil) {
                    pet.phase += (dt / 1000) * 0.4 // 歇着的时候腿也轻轻动
                    continue
                  }
                  const dx = pet.targetX - pet.x
                  const dy = pet.targetY - pet.y
                  const distance = Math.hypot(dx, dy)
                  if (distance < 3) {
                    pet.restUntil = clock + 500 + Math.random() * 1700
                    pickTarget(pet)
                    continue
                  }
                  const speed = (state.reduced ? PET_SPEED * 0.5 : PET_SPEED) * (dt / 1000)
                  const move = Math.min(distance, speed)
                  pet.x += (dx / distance) * move
                  pet.y += (dy / distance) * move
                  if (Math.abs(dx) > 0.5) pet.heading = dx > 0 ? 1 : -1
                  pet.phase += (dt / 1000) * (state.reduced ? 0.5 : 1)
                }
              }

              /**
               * 一只圆滚滚的小生物：圆身体 + 高光 + 大眼睛 + 两条触角 + 四条短腿。
               *
               * 早先画的是"椭圆身体 + 单独一个头"，两个圆叠在一起像两只球粘住；改成单团身体后
               * 在任何尺寸下都干净，也让眼睛/触角有地方安放。
               */
              function drawPet(g, pet, alpha, scale) {
                const size = petSize() * scale
                const heading = pet.heading
                const bob = state.reduced ? 0 : Math.sin(pet.phase * 5.4) * size * 0.06
                const x = pet.x
                const y = pet.y + bob
                const swing = state.reduced ? 0 : Math.sin(pet.phase * 9)

                g.globalAlpha = alpha

                // 四条小短腿（前后交替摆）
                g.strokeStyle = shadeColor(pet.color, -0.34)
                g.lineWidth = Math.max(1.2, size * 0.1)
                for (let index = 0; index < 4; index += 1) {
                  const offset = (index - 1.5) * size * 0.26
                  const kick = swing * (index % 2 === 0 ? 1 : -1) * size * 0.16
                  g.beginPath()
                  g.moveTo(x + offset, y + size * 0.28)
                  g.lineTo(x + offset + kick, y + size * 0.56)
                  g.stroke()
                }

                // 圆身体
                g.fillStyle = pet.color
                g.beginPath()
                g.ellipse(x, y, size * 0.56, size * 0.52, 0, 0, Math.PI * 2)
                g.fill()

                // 左上高光：一点点就够，否则会显得像塑料球
                g.fillStyle = 'rgba(255, 255, 255, 0.24)'
                g.beginPath()
                g.ellipse(x - size * 0.17, y - size * 0.2, size * 0.2, size * 0.12, -0.5, 0, Math.PI * 2)
                g.fill()

                // 两根触角（顶端带小球）
                g.strokeStyle = shadeColor(pet.color, -0.18)
                g.lineWidth = Math.max(1, size * 0.05)
                for (const tilt of [-1, 1]) {
                  const tipX = x + tilt * size * 0.16 + heading * size * 0.08
                  const tipY = y - size * 0.8
                  g.beginPath()
                  g.moveTo(x + tilt * size * 0.13, y - size * 0.46)
                  g.lineTo(tipX, tipY)
                  g.stroke()
                  g.fillStyle = shadeColor(pet.color, 0.14)
                  g.beginPath()
                  g.arc(tipX, tipY, size * 0.055, 0, Math.PI * 2)
                  g.fill()
                }

                // 大眼睛：白底 + 深瞳，瞳孔朝行进方向偏一点
                const eyeY = y - size * 0.06
                for (const offset of [0.15, 0.4]) {
                  const eyeX = x + heading * size * offset
                  g.fillStyle = 'rgba(255, 255, 255, 0.96)'
                  g.beginPath()
                  g.arc(eyeX, eyeY, size * 0.13, 0, Math.PI * 2)
                  g.fill()
                  g.fillStyle = 'rgba(28, 36, 52, 0.92)'
                  g.beginPath()
                  g.arc(eyeX + heading * size * 0.035, eyeY + size * 0.01, size * 0.065, 0, Math.PI * 2)
                  g.fill()
                }

                g.globalAlpha = 1
              }

              function draw() {
                if (context === null) return
                context.clearRect(0, 0, state.width, state.height)
                for (const pet of pets.values()) {
                  const appear = pet.appearAt === null ? 1 : Math.min(1, (clock - pet.appearAt) / PET_ENTER_MS)
                  const leave = pet.leavingAt === null ? 0 : Math.min(1, (clock - pet.leavingAt) / PET_LEAVE_MS)
                  const alpha = easeOutCubic(appear) * (1 - easeOutCubic(leave))
                  const scale = 0.6 + 0.4 * easeOutCubic(appear) - 0.35 * easeOutCubic(leave)
                  if (alpha <= 0.02) continue
                  drawPet(context, pet, alpha, scale)
                }
              }

              function frame(now) {
                raf = 0
                if (disposed) return
                const dt = lastTime === 0 ? 16 : Math.min(48, Math.max(1, now - lastTime))
                lastTime = now
                clock += dt
                step(dt)
                draw()
                running = false
                wake()
              }

              function wake() {
                if (disposed || running || rafFn === null) return
                if (pets.size === 0) {
                  lastTime = 0
                  if (context !== null) context.clearRect(0, 0, state.width, state.height)
                  return
                }
                running = true
                raf = rafFn(frame)
              }

              resize(state.width, state.height, state.dpr)

              return {
                resize,
                /**
                 * 对齐当前在跑的子智能体集合：新 id 生成宠物，消失的 id 标记送走（淡出后自己移除）。
                 * 只是打标记，所以每 300ms 轮询一次也不会打断正在进行的动作。
                 */
                sync(ids) {
                  if (disposed) return
                  const wanted = new Set(Array.isArray(ids) ? ids.map((id) => String(id)) : [])
                  for (const pet of pets.values()) {
                    if (!wanted.has(pet.id) && pet.leavingAt === null) pet.leavingAt = clock
                  }
                  let index = pets.size
                  for (const id of wanted) {
                    if (pets.has(id)) continue
                    pets.set(id, makePet(id, index))
                    index += 1
                  }
                  wake()
                },
                /** 立刻清空（强度 off / 插件禁用时用）。 */
                clear() {
                  pets.clear()
                  clock = 0
                  lastTime = 0
                  if (context !== null) context.clearRect(0, 0, state.width, state.height)
                },
                /** 自测用：手动推进（不依赖 rAF）。 */
                tick(dt) {
                  clock += dt
                  step(dt)
                  draw()
                },
                /** 自测用：当前宠物快照。 */
                debug() {
                  return [...pets.values()].map((pet) => ({
                    id: pet.id,
                    x: pet.x,
                    y: pet.y,
                    heading: pet.heading,
                    leaving: pet.leavingAt !== null,
                  }))
                },
                dispose() {
                  disposed = true
                  running = false
                  lastTime = 0
                  if (raf !== 0 && cafFn !== null) cafFn(raf)
                  pets.clear()
                },
              }
            }

            // ==================== 预览通道（设置页 → 动效层） ====================

            /**
             * 设置页点「预览」时，要让它常驻在 `shell.overlay` 里的动效层播一次。
             * 两个组件都在本模块内，用一个极小的发布/订阅就够（不引入任何状态库）。
             */
            const previewBus = (function () {
              const listeners = new Set()
              return {
                subscribe(listener) {
                  listeners.add(listener)
                  return () => listeners.delete(listener)
                },
                emit(message) {
                  for (const listener of [...listeners]) {
                    try {
                      listener(message)
                    } catch {
                      /* 单个订阅者出错不影响其它 */
                    }
                  }
                },
              }
            })()

            /** 透明全屏层：宠物层 + 粒子层两块 canvas，都 pointer-events:none，不挡任何点击。 */
            function Effects() {
              const canvasRef = React.useRef(null)
              const petRef = React.useRef(null)

              React.useEffect(() => {
                const canvas = canvasRef.current
                const petCanvas = petRef.current
                if (canvas === null || petCanvas === null) return undefined
                const viewport = () => ({
                  width: window.innerWidth,
                  height: window.innerHeight,
                  dpr: window.devicePixelRatio || 1,
                  reducedMotion: prefersReducedMotion(),
                })
                const engine = createEffectsEngine(canvas, viewport())
                // 宠物层必须独立：粒子层每帧 destination-out 擦 22%，实心宠物会被擦出残影
                const petLayer = createPetLayer(petCanvas, viewport())

                let pollMs = 0
                let lastAskAt = null
                // 鼠标点击特效读「最近一次快照」里的配置：enabled 与 effects.click
                let lastConfig = DEFAULT_CONFIG
                let lastClickAt = null

                const unsubscribe = store.subscribe((snapshot) => {
                  const config = snapshot.config
                  const chosen = config.effects
                  lastConfig = config
                  engine.setIntensity(config.intensity)
                  // 小宠物：有子智能体在跑就有几只。sync 只打标记，重复调用不会打断动作。
                  // 三个开关任一关掉就当作"没有子智能体"（设置页的「关」= config.pets false）。
                  petLayer.sync(
                    config.enabled === false || config.intensity === 'off' || config.pets === false
                      ? []
                      : (snapshot.subagents ?? []),
                  )
                  if (pollMs !== config.pollMs) {
                    pollMs = config.pollMs
                    store.retime(config.pollMs)
                  }

                  // 一次性事件：完成 / 工具 / 失败。提问不在事件里播 —— 它有自己的状态逻辑（见下）。
                  for (const event of snapshot.events ?? []) {
                    const kind = event?.kind
                    if (kind === undefined || kind === 'ask') continue
                    const effect = chosen[kind]
                    if (effect === undefined || effect === 'none') continue
                    engine.play(effect)
                  }

                  // 提问状态：
                  //   选「光环」→ 持续亮着，直到用户回答（宿主在 tool/result 时把 ask 清掉）
                  //   选别的   → 每出现一次新的提问播一次（用 at 去重，避免每次轮询重播）
                  const askAt =
                    snapshot.ask === null || snapshot.ask === undefined
                      ? null
                      : Number(snapshot.ask.at) || 0
                  if (chosen.ask === 'halo') {
                    engine.setAsk(snapshot.ask !== null)
                    lastAskAt = askAt
                  } else {
                    engine.setAsk(false)
                    if (askAt !== null && askAt !== lastAskAt) {
                      lastAskAt = askAt
                      engine.play(chosen.ask)
                    } else if (askAt === null) {
                      lastAskAt = null
                    }
                  }
                })

                const unsubscribePreview = previewBus.subscribe((message) => {
                  if (message?.action === 'clear') engine.clear()
                  else if (message?.action === 'play' && typeof message.effect === 'string') {
                    engine.play(message.effect)
                  }
                })

                const onResize = () => {
                  const next = viewport()
                  engine.resize(next.width, next.height, next.dpr)
                  petLayer.resize(next.width, next.height, next.dpr)
                }
                window.addEventListener('resize', onResize)

                /**
                 * 鼠标左键点击 → 在点击位置播一次配置里的效果（「鼠标点击」那一行）。
                 *
                 * 用 **capture 阶段**监听 window：任何组件 stopPropagation 都拦不住它；画布本身是
                 * `pointer-events: none`，也不会干扰页面自己的事件链。频繁点击由 clickPlayback 节流。
                 */
                const onPointerDown = (event) => {
                  if (event.button !== 0) return // 只认左键，中键/右键不播
                  if (lastConfig.enabled === false) return
                  const now =
                    typeof performance !== 'undefined' && typeof performance.now === 'function'
                      ? performance.now()
                      : Date.now()
                  const effect = clickPlayback(lastConfig.effects, lastClickAt, now, CLICK_GAP_MS)
                  if (effect === null) return
                  lastClickAt = now
                  engine.play(effect, { x: event.clientX, y: event.clientY })
                }
                window.addEventListener('pointerdown', onPointerDown, true)

                return () => {
                  unsubscribe()
                  unsubscribePreview()
                  window.removeEventListener('resize', onResize)
                  window.removeEventListener('pointerdown', onPointerDown, true)
                  engine.dispose()
                  petLayer.dispose()
                }
              }, [])

              // 刻意**不** portal 到 document.body：官方 ui-plugin 指引明确要求
              // "Do not write DOM outside your component or append to document.body"，
              // 0.1.1 试过一次，随后 DSH 出现渲染进程崩溃/启动不出窗口，已回退。
              // 代价是设置对话框会盖住全屏预览 —— 预览改用设置页里的内嵌小画布（见 SettingsSection）。
              //
              // 两块 canvas 同一个 fixed 容器里：**宠物在下、粒子在上**（DOM 顺序即层序），
              // 这样烟花不会盖住小宠物，两者又都在所有 UI 之上、且不拦任何点击。
              return h(
                'div',
                {
                  'aria-hidden': true,
                  'data-dsh-status-effects': REV,
                  style: {
                    position: 'fixed',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    pointerEvents: 'none',
                    zIndex: OVERLAY_Z,
                  },
                },
                h('canvas', {
                  ref: petRef,
                  'data-dsh-status-effects-pets': REV,
                  style: {
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    pointerEvents: 'none',
                  },
                }),
                h('canvas', {
                  ref: canvasRef,
                  style: {
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    pointerEvents: 'none',
                  },
                }),
              )
            }

            // ==================== 设置页签：状态 → 效果 ====================

            // 与 dsh-tool-gate 的设置页同一套中性灰：浅色 / 深色主题都自适应。
            const LINE = 'rgba(128,128,128,0.28)'
            const SOFT = 'rgba(128,128,128,0.07)'

            const SG = {
              wrap: { display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '13px', lineHeight: 1.55 },
              intro: { opacity: 0.75, fontSize: '12px' },
              rows: { display: 'flex', flexDirection: 'column', gap: '8px' },
              row: {
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
                border: `1px solid ${LINE}`,
                borderRadius: '10px',
                padding: '9px 12px',
              },
              rowLabel: { minWidth: '76px', fontWeight: 600 },
              rowHint: { minWidth: '140px', flex: '1 1 140px', fontSize: '12px', opacity: 0.6 },
              group: { display: 'flex', gap: '6px', flexWrap: 'wrap' },
              option: {
                padding: '3px 11px',
                borderRadius: '999px',
                // 边框只能用 longhand（borderWidth / borderStyle / borderColor），**绝不能**和 `border`
                // 简写混用：选中态靠 `borderColor: currentColor` 覆盖，React 取消选中时只会把
                // `borderColor` 置空，而简写展开出来的 longhand 会回落到 CSS 初始值 currentColor ——
                // 旧按钮就永久残留一圈亮边框，看上去像"两个都选中了"。
                borderWidth: '1px',
                borderStyle: 'solid',
                borderColor: LINE,
                background: 'transparent',
                color: 'inherit',
                cursor: 'pointer',
                font: 'inherit',
                fontSize: '12px',
                opacity: 0.7,
              },
              optionActive: {
                background: 'rgba(128,128,128,0.22)',
                borderColor: 'currentColor',
                fontWeight: 600,
                opacity: 1,
              },
              footer: {
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap',
                borderTop: `1px solid ${LINE}`,
                paddingTop: '10px',
              },
              previewBtn: {
                padding: '4px 12px',
                borderRadius: '999px',
                border: `1px solid ${LINE}`,
                background: SOFT,
                color: 'inherit',
                cursor: 'pointer',
                font: 'inherit',
                fontSize: '12px',
              },
              previewHead: { fontSize: '12px', opacity: 0.7 },
              previewBox: {
                height: '130px',
                border: `1px solid ${LINE}`,
                borderRadius: '10px',
                overflow: 'hidden',
                background: 'rgba(128,128,128,0.06)',
              },
              previewCanvas: { display: 'block', width: '100%', height: '100%' },
              mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '11px', opacity: 0.65 },
              error: { color: 'var(--dsw-alias-state-error-primary)', fontSize: '12px' },
              ok: { color: 'var(--dsw-alias-state-success-primary)', fontSize: '12px' },
            }

            const INTENSITY_OPTIONS = [
              { value: 'full', label: '完整' },
              { value: 'subtle', label: '轻柔' },
              { value: 'off', label: '关闭' },
            ]

            /** 设置页签「状态动效」：支持动效强度、各状态效果与小宠物设置。 */
            function SettingsSection() {
              const [effects, setEffects] = React.useState(null)
              const [intensity, setIntensity] = React.useState('full')
              const [pets, setPets] = React.useState(true)
              const [error, setError] = React.useState(null)
              const [notice, setNotice] = React.useState(null)

              // 内嵌预览画布：设置对话框会盖住全屏动效层（动效层在 shell.overlay 里、层级更靠前），
              // 所以预览在页签自己的小画布上放 —— 既能看清效果，也不跟浮层抢层级。
              const previewRef = React.useRef(null)
              const previewEngineRef = React.useRef(null)

              /**
               * 配置读完、canvas 真的挂进 DOM 之后，才建预览引擎。
               *
               * 这里**不能**用 `[]` 依赖：`effects === null` 的首帧这个页签只渲染一行「读取设置…」，
               * 树里根本没有 canvas，effect 会拿到 `previewRef.current === null` 直接返回，
               * 而空依赖让它在 canvas 挂载后也永不重跑 —— 预览引擎永远是 null，
               * 表现就是「点预览没有任何反应」。
               */
              const previewReady = effects !== null

              React.useEffect(() => {
                if (!previewReady) return undefined
                const canvas = previewRef.current
                if (canvas === null) return undefined
                const size = () => ({
                  width: Math.max(120, canvas.clientWidth || 640),
                  height: Math.max(80, canvas.clientHeight || 130),
                })
                const first = size()
                const engine = createEffectsEngine(canvas, {
                  width: first.width,
                  height: first.height,
                  dpr: window.devicePixelRatio || 1,
                  reducedMotion: prefersReducedMotion(),
                })
                previewEngineRef.current = engine
                const onResize = () => {
                  const next = size()
                  engine.resize(next.width, next.height, window.devicePixelRatio || 1)
                }
                window.addEventListener('resize', onResize)
                return () => {
                  window.removeEventListener('resize', onResize)
                  engine.dispose()
                  previewEngineRef.current = null
                }
              }, [previewReady])

              React.useEffect(() => {
                let alive = true
                fetch(CONFIG_PATH, { credentials: 'same-origin', cache: 'no-store' })
                  .then(async (response) => {
                    const body = await response.json().catch(() => null)
                    if (!response.ok || body?.ok !== true) throw new Error(body?.error ?? `HTTP ${response.status}`)
                    return body
                  })
                  .then((body) => {
                    if (!alive) return
                    setEffects(normalizeEffects(body.effects))
                    if (['full', 'subtle', 'off'].includes(body.intensity)) setIntensity(body.intensity)
                    setPets(body.pets !== false)
                  })
                  .catch((problem) => {
                    if (alive) setError(problem?.message ?? String(problem))
                  })
                return () => {
                  alive = false
                }
              }, [])

              const effectsSeq = React.useRef(0)
              const intensitySeq = React.useRef(0)
              const petsSeq = React.useRef(0)
              const choose = async (kind, value) => {
                const seq = (effectsSeq.current += 1)
                const previous = effects
                setEffects({ ...(effects ?? DEFAULT_EFFECTS), [kind]: value })
                setError(null)
                setNotice(null)
                try {
                  const response = await fetch(CONFIG_PATH, {
                    method: 'POST',
                    credentials: 'same-origin',
                    cache: 'no-store',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ effects: { [kind]: value } }),
                  })
                  const body = await response.json().catch(() => null)
                  if (seq !== effectsSeq.current) return
                  if (!response.ok || body?.ok !== true) throw new Error(body?.error ?? `HTTP ${response.status}`)
                  setEffects(normalizeEffects(body.effects))
                  setNotice('已保存，立即生效')
                } catch (problem) {
                  if (seq !== effectsSeq.current) return
                  setEffects(previous)
                  setError(problem?.message ?? String(problem))
                }
              }

              const chooseIntensity = async (value) => {
                const seq = (intensitySeq.current += 1)
                const previous = intensity
                setIntensity(value)
                setError(null)
                setNotice(null)
                try {
                  const response = await fetch(CONFIG_PATH, {
                    method: 'POST',
                    credentials: 'same-origin',
                    cache: 'no-store',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ intensity: value }),
                  })
                  const body = await response.json().catch(() => null)
                  if (seq !== intensitySeq.current) return
                  if (!response.ok || body?.ok !== true) throw new Error(body?.error ?? `HTTP ${response.status}`)
                  if (['full', 'subtle', 'off'].includes(body.intensity)) setIntensity(body.intensity)
                  setNotice('已保存，立即生效')
                } catch (problem) {
                  if (seq !== intensitySeq.current) return
                  setIntensity(previous)
                  setError(problem?.message ?? String(problem))
                }
              }

              const preview = (effect) => {
                if (effect === 'none') return
                const engine = previewEngineRef.current
                if (engine !== null) {
                  engine.setIntensity(intensity === 'off' ? 'subtle' : intensity)
                  engine.play(effect)
                }
              }

              const togglePets = async (value) => {
                const seq = (petsSeq.current += 1)
                const previous = pets
                setPets(value)
                setError(null)
                setNotice(null)
                try {
                  const response = await fetch(CONFIG_PATH, {
                    method: 'POST',
                    credentials: 'same-origin',
                    cache: 'no-store',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ pets: value }),
                  })
                  const body = await response.json().catch(() => null)
                  if (seq !== petsSeq.current) return
                  if (!response.ok || body?.ok !== true) throw new Error(body?.error ?? `HTTP ${response.status}`)
                  setPets(body.pets !== false)
                  setNotice('已保存，立即生效')
                } catch (problem) {
                  if (seq !== petsSeq.current) return
                  setPets(previous)
                  setError(problem?.message ?? String(problem))
                }
              }

              if (effects === null) {
                return h(
                  'div',
                  { style: SG.wrap },
                  h('div', { style: SG.intro }, '自定义任务完成、工具调用、等待回复、失败及鼠标点击的全屏轻动效。'),
                  h('div', { style: error === null ? SG.intro : SG.error }, error === null ? '正在读取设置…' : `读取失败：${error}`),
                )
              }

              return h(
                'div',
                { style: SG.wrap },
                h(
                  'div',
                  { style: SG.intro },
                  '为每个会话状态选择喜欢的视觉动效，点选后自动保存并立即生效；选「无」表示该状态静默。',
                ),
                h(
                  'div',
                  { style: SG.row },
                  h('div', { style: SG.rowLabel }, '动效强度'),
                  h('div', { style: SG.rowHint }, '调节粒子数量与亮度，或临时静音全部动效'),
                  h(
                    'div',
                    { style: SG.group },
                    ...INTENSITY_OPTIONS.map((option) =>
                      h(
                        'button',
                        {
                          key: option.value,
                          type: 'button',
                          title: `动效强度：${option.label}`,
                          'aria-pressed': intensity === option.value,
                          onClick: () => void chooseIntensity(option.value),
                          style: {
                            ...SG.option,
                            ...(intensity === option.value ? SG.optionActive : null),
                          },
                        },
                        option.label,
                      ),
                    ),
                  ),
                ),
                h(
                  'div',
                  { style: SG.rows },
                  ...STATE_ROWS.map((row) =>
                    h(
                      'div',
                      { key: row.kind, style: SG.row },
                      h('div', { style: SG.rowLabel }, row.label),
                      h('div', { style: SG.rowHint }, row.hint),
                      h(
                        'div',
                        { style: SG.group },
                        ...EFFECT_OPTIONS.map((option) =>
                          h(
                            'button',
                            {
                              key: option.value,
                              type: 'button',
                              title: `${row.label} → ${option.label}`,
                              'aria-pressed': effects[row.kind] === option.value,
                              onClick: () => void choose(row.kind, option.value),
                              style: {
                                ...SG.option,
                                ...(effects[row.kind] === option.value ? SG.optionActive : null),
                              },
                            },
                            option.label,
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
                h(
                  'div',
                  { style: SG.row },
                  h('div', { style: SG.rowLabel }, '子智能体小宠物'),
                  h('div', { style: SG.rowHint }, '后台运行子任务时，在屏幕角落显示可爱小宠物'),
                  h(
                    'div',
                    { style: SG.group },
                    ...[
                      { value: true, label: '开' },
                      { value: false, label: '关' },
                    ].map((option) =>
                      h(
                        'button',
                        {
                          key: option.label,
                          type: 'button',
                          title: `小宠物：${option.label}`,
                          'aria-pressed': pets === option.value,
                          onClick: () => void togglePets(option.value),
                          style: {
                            ...SG.option,
                            ...(pets === option.value ? SG.optionActive : null),
                          },
                        },
                        option.label,
                      ),
                    ),
                  ),
                ),
                h(
                  'div',
                  { style: SG.footer },
                  h('span', { style: { opacity: 0.65, fontSize: '12px' } }, '预览：'),
                  ...EFFECT_OPTIONS.filter((option) => option.value !== 'none').map((option) =>
                    h(
                      'button',
                      {
                        key: option.value,
                        type: 'button',
                        style: SG.previewBtn,
                        title: `播放一次${option.label}`,
                        onClick: () => preview(option.value),
                      },
                      option.label,
                    ),
                  ),
                  h('div', { style: { flex: 1 } }),
                  error !== null ? h('span', { style: SG.error }, error) : null,
                  notice !== null ? h('span', { style: SG.ok }, notice) : null,
                ),
                h('div', { style: SG.previewHead }, '效果预览区（点击上方预览按钮试看）'),
                h(
                  'div',
                  { style: SG.previewBox },
                  h('canvas', { ref: previewRef, 'aria-hidden': true, style: SG.previewCanvas }),
                ),
              )
            }

            // ==================== 设置页签图标 ====================
            //
            // DSH 0.2.x 起设置外壳提供了官方 slot `settings.section.icon`：按 section id
            // 匹配（id 对不上不渲染），注册了图标就替换掉外壳的默认齿轮 fallback。
            // 旧做法（按按钮文字打标记 + CSS mask 盖住齿轮）已废弃：外壳现在把导航图标
            // 包在 span 里，原先的 `> svg:first-child` 隐藏规则不再命中，页签会同时画出
            // 插件图标和齿轮。
            /** 大小双星：动效/特效的通用符号，涵盖烟花、星尘、彩纸这批默认效果（24 格 / stroke 2 / currentColor）。 */
            function StatusEffectsNavIcon({ size = 16 }) {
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
                h('path', { d: 'M10.5 4 12.9 7.6 16.5 10 12.9 12.4 10.5 16 8.1 12.4 4.5 10 8.1 7.6z' }),
                h('path', { d: 'M18.5 14.5 19.7 16.3 21.5 17.5 19.7 18.7 18.5 20.5 17.3 18.7 15.5 17.5 17.3 16.3z' }),
              )
            }

            // ==================== 注册 ====================

            function apply(ctx) {
              // activate 阶段抛异常会被判定成「entry 未激活」→ 整个 web boot 失败、界面起不来。
                const register = (slotName, descriptor, Component, label) => {
                  try {
                    ctx?.slots?.inject(slotName, () => {
                      try {
                        return ctx.slots.register({ name: slotName, ...descriptor }, Component)
                      } catch (error) {
                        try {
                          ctx?.logger?.warn?.(`[status-effects] ${label}注册失败：${error?.message ?? error}`)
                        } catch {
                          /* ignore */
                        }
                        return undefined
                      }
                    })
                  } catch (error) {
                    try {
                      ctx?.logger?.warn?.(`[status-effects] ${label}注入失败：${error?.message ?? error}`)
                    } catch {
                      /* ignore */
                    }
                  }
                }

              try {
                if (ctx?.slots === undefined || typeof ctx.slots.inject !== 'function') return
                register('shell.overlay', { id: 'dsh-status-effects' }, Effects, '动效层')
                register(
                  'settings.section',
                  { id: 'status-effects', order: 95, label: () => '状态动效', inject: () => ({}) },
                  SettingsSection,
                  '设置页签',
                )
                // 官方图标 slot：id 与上面的 section 一致，外壳据此替换掉自己的默认齿轮图标。
                register(
                  'settings.section.icon',
                  { id: 'status-effects', order: 95, label: () => '状态动效' },
                  StatusEffectsNavIcon,
                  '设置页签图标',
                )
              } catch (error) {
                try {
                  ctx?.logger?.warn?.(`[status-effects] apply 失败：${error?.message ?? error}`)
                } catch {
                  /* ignore */
                }
              }
            }

            // 自测入口（tools/selftest.mjs 直接跑这些纯逻辑 / 引擎，运行时不用）。
            const api = {
              name: 'dsh-status-effects',
              inject: ['slots'],
              apply,
              __test__: {
                createEffectsEngine,
                PALETTES,
                INTENSITY,
                store,
                normalizeEffects,
                EFFECT_NAMES,
                DEFAULT_EFFECTS,
                previewBus,
                /** 设置页签的样式表：自测用来断言「选中态不与 border 简写混用」。 */
                SG,
                /** 鼠标点击 → 播什么（含节流）的纯逻辑。 */
                clickPlayback,
                CLICK_GAP_MS,
                /** 小宠物层（子智能体在跑时爬来爬去）。 */
                createPetLayer,
                PET_COLORS,
              },
            }

            return api
      }

      // ---------------------------------------------------------------- deepseek-usage
      function createDeepseekUsage(require) {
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
      }

      // ---------------------------------------------------------------- multi-workspace
      function createMultiWorkspace(require) {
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
      }

      // ---------------------------------------------------------------- tool-gate
      function createToolGate(require) {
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
      }

      // ---------------------------------------------------------------- 合成外壳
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

      return buildPlugin(require, CATALOG, {
        'active-sessions': createActiveSessions,
        'ui-scale': createUiScale,
        'status-effects': createStatusEffects,
        'deepseek-usage': createDeepseekUsage,
        'multi-workspace': createMultiWorkspace,
        'tool-gate': createToolGate,
      })
    },
  })
  } catch (error) {
    try {
      console.error("[feature-extensions] 客户端模块注册失败：", error)
    } catch {
      /* ignore */
    }
  }
})()
