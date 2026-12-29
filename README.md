# dsh-feature-extensions（DSH 功能拓展）

集成了七项常用效率与视觉增强能力的 DSH 扩展套件。在 **设置 → 功能拓展** 中可按需独立开关任意模块，关闭后对应的后台服务、路由、工具与界面元素同步退出，开启后立即恢复。

## 包含模块

| 模块 ID | 名称 | 核心能力 |
| --- | --- | --- |
| `active-sessions` | 运行中会话 | 侧边栏顶部聚合正在运行与未读会话，并将全局面板整理为轻巧切换栏 |
| `ui-scale` | 界面缩放 | 输入框左侧提供一键缩放按钮，可在 100% / 150% / 200% 间循环切换 |
| `status-effects` | 状态动效 | 任务完成、工具调用、等待回复、失败及点击轻动效与子智能体小宠物，支持深浅色自适应 |
| `deepseek-usage` | 用量与花费 | 单轮与本会话花费估算，以及侧边栏多 API Key 用量趋势与账户余额看板 |
| `ai-approval` | AI 审批 | 权限提升请求先由模型自动审查并记录审计日志，判定拒绝时直接拒绝本次请求，由 Agent 换方案继续，不再弹人工审批 |
| `multi-workspace` | 多文件夹工作区 | 为当前会话挂载多个授权项目目录，内置系统目录与凭据目录安全防护 |
| `tool-gate` | 工具披露 | 按 `rules.md` 规则控制工具始终启用、按关键词渐进披露或隐藏，减少上下文占用 |

## 安装

需要 DSH 与 Node.js 20+。

**方式一：从 npm 安装（推荐）**

- **桌面版（desktop profile）**：桌面版 profile 由 Electron 独占管理，在 DSH 插件页直接安装 `dsh-feature-extensions`，或在 DSH 中执行（会自动写入 `dependencies` 与 `dsh.profile.bundles`）：

  ```text
  plugin_manager(action="install_bundle", target="dsh-feature-extensions")
  ```

- **非桌面 profile（命令行）**：

  ```bash
  dsh plugin --profile <name> add dsh-feature-extensions
  ```

如需指定版本，写成 `dsh-feature-extensions@<版本>` 即可。安装完成后重启 DSH。

**方式二：本地源码安装（开发调试）**

```bash
git clone https://github.com/songzijiang/dsh-feature-extensions.git
```

- 桌面版在 DSH 中执行：`plugin_manager(action="install_bundle", target="link:<克隆目录的绝对路径>")`
- 非桌面 profile 可用：`dsh plugin --profile <name> add link:<克隆目录的绝对路径>`

装完重启 DSH。

## 目录结构

```text
dsh-feature-extensions/
├── index.js                 # 宿主入口：注册功能目录、按开关装配
├── lib/
│   ├── catalog.mjs          # 七项功能的元数据与默认配置
│   ├── host-features.mjs    # 宿主侧功能装配
│   └── client.js            # 客户端半边（构建产物，由 tools/build-client.mjs 生成）
├── features/<模块>/         # 各功能独立实现（宿主 lib/ 与 client.body.js）
└── tools/                   # 构建与自测脚本
```

## 使用方式

- **模块总控**：打开 **设置 → 功能拓展**，随时开启或关闭单个模块，无需重启。
- **细项配置**：
  - 状态动效：设置 → **状态动效**（动效强度、各状态效果、小宠物开关与实时预览）
  - 工具披露：设置 → **工具披露**（分组规则、关键词与逐工具三态管理）
  - 用量与花费：侧边栏 **DeepSeek 用量** 面板（时间区间、Key 筛选、账户余额与平台令牌）
  - 多文件夹工作区：输入框左侧文件夹图标；每个根文件夹行提供「复制」按钮，可复制目录路径到剪贴板
  - 界面缩放：输入框左侧缩放图标

## 安全与隐私说明

- 所有本地管理接口均限定本机回环（loopback）并校验同源请求，防止跨站请求伪造（CSRF）。
- 多文件夹工作区禁止将系统目录、磁盘根目录及常见凭据目录（如 `~/.ssh`、`~/.dsh` 等）添加为可写根。
- 平台用量令牌仅读取用户主动保存的配置、环境变量或 DSH 凭据服务，不读取任何第三方工具配置。
- 手动保存的平台用量令牌（`$DSH_HOME/dsh-deepseek-usage-token`）以明文存放在 `$DSH_HOME` 中；Windows 上 Node 的 `mode: 0o600` 不生效，访问控制依赖当前用户目录的默认 NTFS ACL。请勿将 `$DSH_HOME` 纳入云盘同步或压缩分享。

### 1.1.7 修复

- AI 审批：适配 Cordis 4.x 的 `ctx.on` 签名，`approval/request` 监听器改用 `{ prepend: true }` 注册，重新排在 Web / 远程审批应答者之前。旧写法传布尔 `true` 不生效，监听器排到队尾，模型判定与审计均不触发（DSH 0.4.0-rc.1 / Cordis 4.3.0）。

### 1.1.6 兼容

- 适配 DSH 0.4.0-rc.1：多工作区主目录改读 Workspace 默认环境（`environments.mainDirectory`），会话归属优先按会话 id 查询；运行中会话的 `uiSession` 子服务注入键改为 `uiSession:sessionStatus`。
- 声明 `engines.dsh: ^0.4.0-rc.1`。

### 1.1.5 修复

- 工具披露：`rules.md` 启动读取失败后拒绝任何分组 / 归组 / 整份改写，不再用空内容覆盖原规则；`restrict` 应用失败会释放旧限制并按实际放行更新快照；冷启动 / 新工具注册时先刷新目录快照再放行 guard；同一 tick 连续保存不再吞掉第二次重载；控制工具按 `allow` 子集统计并列出真正会放行的工具；`## rule:` 标题有无空格都可编辑。
- 用量与花费：后端拒绝 `2026-02-31` / `2026-00-01` 这类非法日历日；工具与命令注册绑定生命周期；多工作区敏感目录拦截自定义 `DSH_HOME`，缺失时间戳的工作区不再抢占默认工作区。
- 宿主：`readJsonBody` 兼容字符串 chunk 且 Buffer 拼接异常可控；关闭挂载失败的功能会清掉失败标记；批量开关全非法返回 400；无实际变化时不重复落盘状态文件。
- 发布：CI 在 `npm publish` 前运行 `npm run check`，源码与 `lib/client.js` 不一致时阻断发布。

## 开发与测试

```bash
node tools/build-client.mjs          # 构建 lib/client.js
node tools/build-client.mjs --check  # 校验源码与构建产物一致性
node tools/selftest.mjs              # 运行完整自测
node tools/tool-gate-selftest.mjs    # tool-gate 新旧 registry 兼容自测
```

## 许可证

[MIT](LICENSE) © 2026 SongZijiang
