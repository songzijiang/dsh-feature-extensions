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

**方式一：从 npm 安装（推荐，支持自动更新）**

- **桌面版（desktop profile）**：桌面版 profile 由 Electron 独占管理，在 DSH 插件页直接安装 `dsh-feature-extensions`，或在 DSH 中执行（会自动写入 `dependencies` 与 `dsh.profile.bundles`）：

  ```text
  plugin_manager(action="install_bundle", target="dsh-feature-extensions")
  ```

- **非桌面 profile（命令行）**：

  ```bash
  dsh plugin --profile <name> add dsh-feature-extensions
  ```

如需指定版本，写成 `dsh-feature-extensions@<版本>` 即可。安装完成后重启 DSH。只有 npm registry 安装才会启用下方「自动更新」。

**方式二：本地源码安装（开发调试）**

```bash
git clone https://github.com/songzijiang/dsh-feature-extensions.git
```

- 桌面版在 DSH 中执行：`plugin_manager(action="install_bundle", target="link:<克隆目录的绝对路径>")`
- 非桌面 profile 可用：`dsh plugin --profile <name> add link:<克隆目录的绝对路径>`

装完重启 DSH（`link:` 安装不参与自动更新）。

## 自动更新

以 npm registry 方式装进 profile 后，插件默认自动保持最新：

- 启动约 45 秒后首次检查，之后每 6 小时通过 DSH 官方插件管理器检查一次。只处理 registry 安装；`link:`、本地路径、Git 安装只记录跳过。
- 只安装声明 bundle、稳定、未弃用且兼容当前 DSH 的最新版；升级走 DSH 官方 `pluginManager.updateBundle`，失败时自动恢复旧版本。总开关 `enabled: false` 时整个插件不启动，也不会自动更新。
- 配置（`cordis.patch.yml` 的 `dsh-feature-extensions` 行）：`autoUpdate` 默认 `true`（改 `false` 只检查提示、不自动安装）；`updateCheckIntervalMs` 默认 6 小时（最小 1 分钟）；`updateFirstDelayMs` 默认 45 秒（最小 1 秒）。
- 状态文件：`$DSH_HOME/dsh-feature-extensions-update.json`；检查与升级信息写入 DSH 主日志（`[feature-extensions]` 前缀）。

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
  - 多文件夹工作区：输入框左侧文件夹图标
  - 界面缩放：输入框左侧缩放图标

## 安全与隐私说明

- 所有本地管理接口均限定本机回环（loopback）并校验同源请求，防止跨站请求伪造（CSRF）。
- 多文件夹工作区禁止将系统目录、磁盘根目录及常见凭据目录（如 `~/.ssh`、`~/.dsh` 等）添加为可写根。
- 平台用量令牌仅读取用户主动保存的配置、环境变量或 DSH 凭据服务，不读取任何第三方工具配置。
- 手动保存的平台用量令牌（`$DSH_HOME/dsh-deepseek-usage-token`）以明文存放在 `$DSH_HOME` 中；Windows 上 Node 的 `mode: 0o600` 不生效，访问控制依赖当前用户目录的默认 NTFS ACL。请勿将 `$DSH_HOME` 纳入云盘同步或压缩分享。

## 开发与测试

```bash
node tools/build-client.mjs          # 构建 lib/client.js
node tools/build-client.mjs --check  # 校验源码与构建产物一致性
node tools/selftest.mjs              # 运行完整自测
```

## 许可证

[MIT](LICENSE) © 2026 SongZijiang
